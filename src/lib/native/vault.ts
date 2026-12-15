// iOS WKWebView / Android native storage durability mirror.
// Mirrors all Dexie tables + progress photos atomically into Library/Application Support/clifts-vault
// (which iOS never purges under low-disk cache eviction) with SHA-256 integrity checks and automatic
// cold-boot recovery if WKWebView IndexedDB is ever evicted. The privacy lock config (scope, PIN hash +
// salt, biometric credential id) is mirrored as `appLock` so an eviction can never silently drop the lock.

import { db, TABLE_NAMES, type PhotoMetaRow, type ProgressPhoto, type TableName } from '../../db/schema'
import type { AppLockConfig } from '../appLock'
import { newUndoEpoch, UNDO_EPOCH_KEY } from '../../db/undoEpoch'

export const VAULT_DIR = 'Application Support/clifts-vault'
export const VAULT_PHOTOS_DIR = `${VAULT_DIR}/photos`
export const VAULT_FILE = `${VAULT_DIR}/vault.json`
export const VAULT_PREV_FILE = `${VAULT_DIR}/vault.json.prev`
export const VAULT_TMP_FILE = `${VAULT_DIR}/vault.json.tmp`
const LIFT_CATALOG_STAMP_KEY = 'clifts.liftCatalog'
const APP_LOCK_SETTINGS_KEY = 'appLockConfig'

export interface VaultPhotoEntry {
  id: string
  date: string
  createdAt: string
  width: number
  height: number
  bytes: number
  file: string
  thumbFile: string
}

export interface VaultEnvelope {
  app: 'clifts'
  vaultVersion: 1
  schemaVersion: 1
  mirroredAt: string
  reason: string
  sha256: string
  tables: Record<TableName, unknown[]>
  photos: VaultPhotoEntry[]
  /** Absent in envelopes written before the lock was mirrored; null when no lock is set. */
  appLock?: AppLockConfig | null
}

export interface VaultFileDriver {
  mkdir: (path: string) => Promise<void>
  readText: (path: string) => Promise<string | null>
  writeText: (path: string, content: string) => Promise<void>
  readBase64: (path: string) => Promise<string | null>
  writeBase64: (path: string, base64: string) => Promise<void>
  rename: (from: string, to: string) => Promise<void>
  deleteFile: (path: string) => Promise<void>
  listFiles: (dir: string) => Promise<string[]>
  exists: (path: string) => Promise<boolean>
}

export interface VaultMirrorResult {
  mirrored: boolean
  reason: string
  tableRows: number
  photoCount: number
  mirroredAt?: string
}

export interface VaultRecoveryResult {
  recovered: boolean
  source?: 'primary' | 'backup'
  tableRows: number
  photoCount: number
  appLockRestored?: boolean
}

let activeDriver: VaultFileDriver | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let activeWrite: Promise<VaultMirrorResult> | null = null
let pendingReason: string | null = null

export function setVaultDriver(driver: VaultFileDriver | null): void {
  activeDriver = driver
  if (!driver && debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

export function getVaultDriver(): VaultFileDriver | null {
  return activeDriver
}

function safePhotoStem(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'photo'
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * SHA-256 over tables + photos, plus appLock only when the envelope carries it, so v1 envelopes written
 * before the lock was mirrored still verify unchanged.
 */
export async function envelopeDigest(envelope: Pick<VaultEnvelope, 'tables' | 'photos' | 'appLock'>): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      tables: envelope.tables,
      photos: envelope.photos,
      ...(envelope.appLock !== undefined ? { appLock: envelope.appLock } : {}),
    }),
  )
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)))
  }
  return btoa(chunks.join(''))
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  return bytesToBase64(new Uint8Array(buf))
}

function base64ToBlob(b64: string, type = 'image/jpeg'): Blob {
  return new Blob([base64ToBytes(b64)], { type })
}

async function writeTextAtomically(driver: VaultFileDriver, target: string, tmp: string, prev: string, text: string): Promise<void> {
  await driver.mkdir(VAULT_DIR)
  await driver.writeText(tmp, text)
  if (await driver.exists(target)) {
    try {
      await driver.deleteFile(prev)
    } catch {
      // Previous backup may not exist yet.
    }
    try {
      await driver.rename(target, prev)
    } catch {
      // Non-fatal; direct promote below still replaces target.
    }
  }
  await driver.rename(tmp, target)
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

async function parseAndVerifyEnvelope(raw: string): Promise<VaultEnvelope | null> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObject(parsed)) return null
  if (parsed.app !== 'clifts' || parsed.vaultVersion !== 1 || parsed.schemaVersion !== 1) return null
  if (typeof parsed.sha256 !== 'string' || !isObject(parsed.tables) || !Array.isArray(parsed.photos)) return null
  for (const name of TABLE_NAMES) {
    if (!Array.isArray(parsed.tables[name])) return null
  }
  if (parsed.appLock !== undefined && parsed.appLock !== null && !isObject(parsed.appLock)) return null
  const expected = await envelopeDigest({
    tables: parsed.tables as Record<TableName, unknown[]>,
    photos: parsed.photos as VaultPhotoEntry[],
    appLock: parsed.appLock as AppLockConfig | null | undefined,
  })
  if (expected !== parsed.sha256) return null
  return parsed as unknown as VaultEnvelope
}

function isActiveLock(value: unknown): boolean {
  if (!isObject(value)) return false
  const hasFactor = (typeof value.credentialId === 'string' && value.credentialId.length > 0) || (typeof value.pinHash === 'string' && value.pinHash.length > 0 && typeof value.pinSalt === 'string' && value.pinSalt.length > 0)
  return hasFactor && (value.scope === 'body' || value.scope === 'app')
}

function envelopeHasUserData(env: VaultEnvelope): boolean {
  if (isActiveLock(env.appLock)) return true
  if ((env.tables.sessions?.length ?? 0) > 0) return true
  if ((env.tables.loggedSets?.length ?? 0) > 0) return true
  if ((env.tables.routines?.length ?? 0) > 0) return true
  if ((env.tables.bodyLog?.length ?? 0) > 0) return true
  if ((env.tables.liftNotes?.length ?? 0) > 0) return true
  if ((env.tables.activeSession?.length ?? 0) > 0) return true
  if (env.photos.length > 0) return true
  const settings = env.tables.settings as { key?: string; value?: unknown }[]
  return settings.some((row) => (row.key === 'legalAcceptedAt' || row.key === 'firstBuilderDoneAt') && Boolean(row.value))
}

async function isDexieEvicted(): Promise<boolean> {
  const [sessions, loggedSets, routines, bodyLog, photos, active, legalRow, builderRow, lockRow] = await Promise.all([
    db.sessions.count(),
    db.loggedSets.count(),
    db.routines.count(),
    db.bodyLog.count(),
    db.progressPhotos.count(),
    db.activeSession.count(),
    db.settings.get('legalAcceptedAt'),
    db.settings.get('firstBuilderDoneAt'),
    db.settings.get(APP_LOCK_SETTINGS_KEY),
  ])
  return (
    sessions === 0 &&
    loggedSets === 0 &&
    routines === 0 &&
    bodyLog === 0 &&
    photos === 0 &&
    active === 0 &&
    !legalRow?.value &&
    !builderRow?.value &&
    !isActiveLock(lockRow?.value)
  )
}

async function runMirrorOnce(driver: VaultFileDriver, reason: string): Promise<VaultMirrorResult> {
  const tables = {} as Record<TableName, unknown[]>
  let tableRows = 0
  const txTables = TABLE_NAMES.map((name) => db.table(name))
  await db.transaction('r', txTables, async () => {
    for (const name of TABLE_NAMES) {
      const rows = await db.table(name).toArray()
      tables[name] = rows
      tableRows += rows.length
    }
  })

  await driver.mkdir(VAULT_DIR)
  await driver.mkdir(VAULT_PHOTOS_DIR)

  const existingFiles = new Set(await driver.listFiles(VAULT_PHOTOS_DIR).catch(() => []))
  const keptFiles = new Set<string>()
  const photoManifest: VaultPhotoEntry[] = []

  const photoIds = (await db.progressPhotos.toCollection().primaryKeys()) as string[]
  for (const id of photoIds) {
    const row = await db.progressPhotos.get(id)
    if (!row?.image) continue
    const stem = safePhotoStem(row.id)
    const file = `${stem}.jpg`
    const thumbFile = `${stem}.thumb.jpg`
    keptFiles.add(file)
    keptFiles.add(thumbFile)

    if (!existingFiles.has(file)) {
      const b64 = await blobToBase64(row.image)
      await driver.writeBase64(`${VAULT_PHOTOS_DIR}/${file}`, b64)
    }
    if (!existingFiles.has(thumbFile)) {
      const thumbB64 = await blobToBase64(row.thumb ?? row.image)
      await driver.writeBase64(`${VAULT_PHOTOS_DIR}/${thumbFile}`, thumbB64)
    }

    photoManifest.push({
      id: row.id,
      date: row.date,
      createdAt: row.createdAt,
      width: row.width,
      height: row.height,
      bytes: row.bytes ?? row.image.size,
      file,
      thumbFile,
    })
  }

  for (const oldFile of existingFiles) {
    if (!keptFiles.has(oldFile)) {
      await driver.deleteFile(`${VAULT_PHOTOS_DIR}/${oldFile}`).catch(() => {})
    }
  }

  const lockRow = (tables.settings as { key?: unknown; value?: unknown }[]).find((row) => row.key === APP_LOCK_SETTINGS_KEY)
  const appLock = isActiveLock(lockRow?.value) ? (lockRow!.value as AppLockConfig) : null

  const mirroredAt = new Date().toISOString()
  const sha256 = await envelopeDigest({ tables, photos: photoManifest, appLock })
  const envelope: VaultEnvelope = {
    app: 'clifts',
    vaultVersion: 1,
    schemaVersion: 1,
    mirroredAt,
    reason,
    sha256,
    tables,
    photos: photoManifest,
    appLock,
  }

  await writeTextAtomically(driver, VAULT_FILE, VAULT_TMP_FILE, VAULT_PREV_FILE, JSON.stringify(envelope))
  return { mirrored: true, reason, tableRows, photoCount: photoManifest.length, mirroredAt }
}

/** Immediately flushes Dexie tables + new/changed progress photos to the native durability vault. */
export async function mirrorVaultNow(reason = 'manual'): Promise<VaultMirrorResult> {
  const driver = activeDriver
  if (!driver) return { mirrored: false, reason, tableRows: 0, photoCount: 0 }

  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }

  if (activeWrite) {
    pendingReason = reason
    return activeWrite
  }

  const exec = (async (): Promise<VaultMirrorResult> => {
    let result = await runMirrorOnce(driver, reason)
    while (pendingReason !== null) {
      const nextReason = pendingReason
      pendingReason = null
      if (!activeDriver) break
      result = await runMirrorOnce(activeDriver, nextReason)
    }
    return result
  })().finally(() => {
    activeWrite = null
  })

  activeWrite = exec
  return exec
}

/** Debounced non-blocking vault mirror safe to call after workout commits, photo edits, or restores. */
export function scheduleVaultMirror(reason: string, delayMs = 600): void {
  if (!activeDriver) return
  if (debounceTimer !== null) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void mirrorVaultNow(reason).catch(() => {})
  }, delayMs)
}

/**
 * Checks on native cold launch whether WKWebView IndexedDB was evicted while the native vault still
 * holds verified user data; if so, atomically restores all tables + progress photos into Dexie.
 */
export async function recoverVaultIfEvicted(): Promise<VaultRecoveryResult> {
  const driver = activeDriver
  if (!driver) return { recovered: false, tableRows: 0, photoCount: 0 }
  if (!(await isDexieEvicted())) return { recovered: false, tableRows: 0, photoCount: 0 }

  let source: 'primary' | 'backup' = 'primary'
  let envelope: VaultEnvelope | null = null

  const primaryRaw = await driver.readText(VAULT_FILE).catch(() => null)
  if (primaryRaw) envelope = await parseAndVerifyEnvelope(primaryRaw)

  if (!envelope) {
    const prevRaw = await driver.readText(VAULT_PREV_FILE).catch(() => null)
    if (prevRaw) {
      envelope = await parseAndVerifyEnvelope(prevRaw)
      if (envelope) source = 'backup'
    }
  }

  if (!envelope || !envelopeHasUserData(envelope)) {
    return { recovered: false, tableRows: 0, photoCount: 0 }
  }

  const restoredPhotos: ProgressPhoto[] = []
  for (const entry of envelope.photos) {
    const imgB64 = await driver.readBase64(`${VAULT_PHOTOS_DIR}/${entry.file}`).catch(() => null)
    if (!imgB64) continue
    const thumbB64 = await driver.readBase64(`${VAULT_PHOTOS_DIR}/${entry.thumbFile}`).catch(() => null)
    const image = base64ToBlob(imgB64, 'image/jpeg')
    const thumb = thumbB64 ? base64ToBlob(thumbB64, 'image/jpeg') : image
    restoredPhotos.push({
      id: entry.id,
      date: entry.date,
      createdAt: entry.createdAt,
      width: entry.width,
      height: entry.height,
      bytes: image.size,
      image,
      thumb,
    })
  }

  const allTables = [...TABLE_NAMES.map((name) => db.table(name)), db.progressPhotos, db.progressPhotoMeta]
  let tableRows = 0
  await db.transaction('rw', allTables, async () => {
    for (const name of TABLE_NAMES) {
      const table = db.table(name)
      const rows = envelope.tables[name]
      await table.clear()
      if (rows.length > 0) {
        await table.bulkPut(rows)
        tableRows += rows.length
      }
    }
    await db.progressPhotos.clear()
    await db.progressPhotoMeta.clear()
    for (const p of restoredPhotos) {
      const { image: _image, ...meta } = p
      await db.progressPhotos.put(p)
      await db.progressPhotoMeta.put(meta as PhotoMetaRow)
    }
    // New database generation: a stale Undo from before the eviction cannot re-insert into the recovered log.
    await db.settings.put({ key: UNDO_EPOCH_KEY, value: newUndoEpoch() })
  })

  try {
    globalThis.localStorage?.removeItem(LIFT_CATALOG_STAMP_KEY)
  } catch {
    // Non-fatal.
  }

  // Put the privacy lock back into db.settings + localStorage and notify open gates, so recovery can
  // never hand back an unlocked app.
  let appLockRestored = false
  if (isActiveLock(envelope.appLock)) {
    try {
      const { restoreAppLockConfigFromVault } = await import('../appLock')
      appLockRestored = (await restoreAppLockConfigFromVault(envelope.appLock)) !== null
    } catch {
      appLockRestored = false
    }
  }

  return { recovered: true, source, tableRows, photoCount: restoredPhotos.length, appLockRestored }
}

/** Erases every file in the native durability vault (called by wipeAllData so Delete All leaves zero traces). */
export async function clearNativeVault(): Promise<void> {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  pendingReason = null
  const driver = activeDriver
  if (!driver) return

  const photoFiles = await driver.listFiles(VAULT_PHOTOS_DIR).catch(() => [])
  for (const file of photoFiles) {
    await driver.deleteFile(`${VAULT_PHOTOS_DIR}/${file}`).catch(() => {})
  }
  await Promise.all([
    driver.deleteFile(VAULT_FILE).catch(() => {}),
    driver.deleteFile(VAULT_PREV_FILE).catch(() => {}),
    driver.deleteFile(VAULT_TMP_FILE).catch(() => {}),
  ])
}

/** Builds a VaultFileDriver backed by @capacitor/filesystem in Library/Application Support (never cache-evicted). */
export async function createCapacitorVaultDriver(): Promise<VaultFileDriver> {
  const { Directory, Encoding, Filesystem } = await import('@capacitor/filesystem')
  const directory = Directory.Library

  return {
    async mkdir(path) {
      try {
        await Filesystem.mkdir({ path, directory, recursive: true })
      } catch {
        // Directory already exists.
      }
    },
    async readText(path) {
      try {
        const res = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 })
        return typeof res.data === 'string' ? res.data : await res.data.text()
      } catch {
        return null
      }
    },
    async writeText(path, content) {
      await Filesystem.writeFile({ path, directory, encoding: Encoding.UTF8, data: content, recursive: true })
    },
    async readBase64(path) {
      try {
        const res = await Filesystem.readFile({ path, directory })
        return typeof res.data === 'string' ? res.data : await blobToBase64(res.data)
      } catch {
        return null
      }
    },
    async writeBase64(path, base64) {
      await Filesystem.writeFile({ path, directory, data: base64, recursive: true })
    },
    async rename(from, to) {
      await Filesystem.rename({ from, to, directory, toDirectory: directory })
    },
    async deleteFile(path) {
      await Filesystem.deleteFile({ path, directory })
    },
    async listFiles(dir) {
      try {
        const res = await Filesystem.readdir({ path: dir, directory })
        return res.files.filter((f) => f.type === 'file').map((f) => f.name)
      } catch {
        return []
      }
    },
    async exists(path) {
      try {
        await Filesystem.stat({ path, directory })
        return true
      } catch {
        return false
      }
    },
  }
}

/** Creates a deterministic in-memory VaultFileDriver for unit tests and eviction simulations. */
export function createMemoryVaultDriver(): VaultFileDriver & { readonly files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    async mkdir() {},
    async readText(path) {
      return files.get(path) ?? null
    },
    async writeText(path, content) {
      files.set(path, content)
    },
    async readBase64(path) {
      return files.get(path) ?? null
    },
    async writeBase64(path, base64) {
      files.set(path, base64)
    },
    async rename(from, to) {
      const v = files.get(from)
      if (v === undefined) throw new Error(`File not found: ${from}`)
      files.set(to, v)
      files.delete(from)
    },
    async deleteFile(path) {
      files.delete(path)
    },
    async listFiles(dir) {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`
      const out: string[] = []
      for (const k of files.keys()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) {
          out.push(k.slice(prefix.length))
        }
      }
      return out
    },
    async exists(path) {
      return files.has(path)
    },
  }
}
