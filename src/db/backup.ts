import { createZipWriter, isZipHeader, openZip } from '../lib/zip'
import { db, PRIMARY_KEYS, TABLE_NAMES, type LoggedSet, type PhotoMetaRow, type ProgressPhoto, type TableName } from './schema'

const MAX_IMPORT_BYTES = 50 * 1024 * 1024
const MAX_ZIP_IMPORT_BYTES = 250 * 1024 * 1024
const EXPORT_PAGE_SIZE = 2000
const IMPORT_BATCH_SIZE = 5000

export const LIFT_CATALOG_STAMP_KEY = 'clifts.liftCatalog'
export const SYNC_HANDLE_DB_NAME = 'clifts-sync-handle'

export interface BackupPhotoManifestEntry {
  id: string
  date: string
  createdAt: string
  width: number
  height: number
  bytes: number
  file: string
  thumbFile: string
}

export interface BackupZipResult {
  blob: Blob
  photoCount: number
  exportedAt: string
}

export interface BackupImportResult {
  format: 'zip' | 'json'
  photoCount: number
}

export interface BackupMeta {
  format: 'zip' | 'json'
  exportedAt: string | null
  sessionsCount: number
  photoCount: number
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAMAGED = 'This backup is damaged:'
const TOO_LARGE_50 = 'This backup file is too large (the limit is 50 MB).'
const enc = new TextEncoder()

async function exportBackupJsonInternal(): Promise<{ blob: Blob; exportedAt: string }> {
  const exportedAt = new Date().toISOString()
  const parts: string[] = [`{"app":"clifts","schemaVersion":1,"exportedAt":${JSON.stringify(exportedAt)},"tables":{`]
  const backupTables = TABLE_NAMES.map((name) => db.table(name))
  await db.transaction('r', backupTables, async () => {
    for (const [i, name] of TABLE_NAMES.entries()) {
      parts.push(`${i ? ',' : ''}${JSON.stringify(name)}:[`)
      const table = db.table(name)
      const pk = PRIMARY_KEYS[name]
      let after: string | undefined
      let first = true
      for (;;) {
        const rows = await (after === undefined ? table.orderBy(':id') : table.where(':id').above(after)).limit(EXPORT_PAGE_SIZE).toArray()
        if (rows.length === 0) break
        parts.push((first ? '' : ',') + JSON.stringify(rows).slice(1, -1))
        first = false
        after = (rows[rows.length - 1] as Record<string, unknown>)[pk] as string
        if (rows.length < EXPORT_PAGE_SIZE) break
      }
      parts.push(']')
    }
  })
  parts.push('}}')
  return { blob: new Blob(parts, { type: 'application/json' }), exportedAt }
}

/** Full backup of every table as a JSON file (application/json). */
export async function exportBackupJson(): Promise<Blob> {
  return (await exportBackupJsonInternal()).blob
}

async function parseBackupText(rawText: string): Promise<{ exportedAt: string | null; tables: Record<TableName, unknown[]> }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error("This file is not a valid C' Lifts backup (it is not readable JSON).")
  }
  if (!isObj(parsed) || parsed.app !== 'clifts') throw new Error("This file is not a C' Lifts backup.")
  if (parsed.schemaVersion !== 1) throw new Error('This backup was made by a different version of the app and cannot be restored.')
  const tables = parsed.tables
  if (!isObj(tables)) throw new Error(`${DAMAGED} its data tables are missing.`)
  tables.bodyLog ??= []
  tables.liftNotes ??= []
  const [{ badBodyField }, { badNoteField }] = await Promise.all([import('./bodyLog'), import('./liftNotes')])
  for (const name of TABLE_NAMES) {
    const rows = tables[name]
    if (!Array.isArray(rows)) throw new Error(`${DAMAGED} the "${name}" table is missing.`)
    const pk = PRIMARY_KEYS[name]
    for (const row of rows) {
      if (!isObj(row) || typeof row[pk] !== 'string' || !row[pk]) throw new Error(`${DAMAGED} a row in "${name}" has no valid ${pk}.`)
      const bad = name === 'bodyLog' ? badBodyField(row, 1) : name === 'liftNotes' ? badNoteField(row) : null
      if (bad) throw new Error(`${DAMAGED} a row in "${name}" has no valid ${bad}.`)
    }
  }
  return { exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null, tables: tables as Record<TableName, unknown[]> }
}

async function writeRestoredData(tables: Record<TableName, unknown[]>, photos?: ProgressPhoto[]): Promise<void> {
  const backupTables = TABLE_NAMES.map((name) => db.table(name))
  const txTables = photos ? [...backupTables, db.progressPhotos, db.progressPhotoMeta] : backupTables
  try {
    await db.transaction('rw', txTables, async () => {
      for (const name of TABLE_NAMES) {
        const table = db.table(name)
        const rows = tables[name]
        await table.clear()
        for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
          await table.bulkAdd(rows.slice(i, i + IMPORT_BATCH_SIZE))
        }
      }
      if (photos) {
        await db.progressPhotos.clear()
        await db.progressPhotoMeta.clear()
        for (const p of photos) {
          const { image: _image, ...meta } = p
          await db.progressPhotos.add(p)
          await db.progressPhotoMeta.add(meta as PhotoMetaRow)
        }
      }
    })
  } catch {
    throw new Error('The backup could not be restored. Your existing data was not changed.')
  }
  try {
    globalThis.localStorage?.removeItem(LIFT_CATALOG_STAMP_KEY)
  } catch {
    // Blocked storage cannot hold a stale stamp anyway.
  }
  if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
    void import('../lib/native/vault').then((m) => m.scheduleVaultMirror('backup-restored')).catch(() => {})
  }
}

/** Full ZIP archive: compressed backup.json + optional EXIF-stripped compressed progress photos streamed one at a time. */
export async function exportBackupZip(options: { includePhotos?: boolean } = {}): Promise<BackupZipResult> {
  const includePhotos = options.includePhotos ?? true
  const { blob: jsonBlob, exportedAt } = await exportBackupJsonInternal()
  const w = createZipWriter()
  await w.add({ name: 'backup.json', data: jsonBlob, compress: true })
  const manifest: BackupPhotoManifestEntry[] = []

  if (includePhotos) {
    const photoIds = (await db.progressPhotos.toCollection().primaryKeys()) as string[]
    let idx = 0
    for (const id of photoIds) {
      const row = await db.progressPhotos.get(id)
      if (!row?.image) continue
      idx += 1
      const safeId = row.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || String(idx)
      const stem = `${DATE_RE.test(row.date) ? row.date : 'undated'}_${String(idx).padStart(3, '0')}_${safeId}`
      const file = `photos/${stem}.jpg`
      const thumbFile = `photos/thumbs/${stem}.jpg`
      await w.add({ name: file, data: row.image })
      await w.add({ name: thumbFile, data: row.thumb ?? row.image })
      manifest.push({ id: row.id, date: row.date, createdAt: row.createdAt, width: row.width, height: row.height, bytes: row.bytes ?? row.image.size, file, thumbFile })
    }
    await w.add({ name: 'photos/manifest.json', data: enc.encode(JSON.stringify({ version: 1, photos: manifest })), compress: true })
  }

  return { blob: w.finish(), photoCount: manifest.length, exportedAt }
}

async function readBackupSource(file: Blob, expectZip = false): Promise<{
  format: 'zip' | 'json'
  exportedAt: string | null
  tables: Record<TableName, unknown[]>
  manifestText: string | null
  archive: Awaited<ReturnType<typeof openZip>> | null
}> {
  const isZip = isZipHeader(new Uint8Array(await file.slice(0, 4).arrayBuffer()))
  if (expectZip && !isZip) throw new Error("This file is not a valid C' Lifts ZIP backup.")
  if (isZip) {
    if (file.size > MAX_ZIP_IMPORT_BYTES) throw new Error('This backup archive is too large (the limit is 250 MB).')
    const archive = await openZip(file)
    const jsonText = await archive.getText('backup.json')
    if (jsonText === null) throw new Error("This ZIP archive is not a valid C' Lifts backup (backup.json is missing).")
    return { format: 'zip', ...(await parseBackupText(jsonText)), manifestText: await archive.getText('photos/manifest.json'), archive }
  }
  if (file.size > MAX_IMPORT_BYTES) throw new Error(TOO_LARGE_50)
  return { format: 'json', ...(await parseBackupText(await file.text())), manifestText: null, archive: null }
}

/** Replace all data with a JSON backup file, atomically (leaves progress photos untouched). */
export async function importBackupJson(file: Blob): Promise<void> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(TOO_LARGE_50)
  await writeRestoredData((await parseBackupText(await file.text())).tables)
}

const BAD_ARCHIVE = 'This backup archive is damaged.'

async function restoreSource(src: Awaited<ReturnType<typeof readBackupSource>>): Promise<BackupImportResult> {
  let photos: ProgressPhoto[] | undefined
  if (src.archive && src.manifestText !== null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(src.manifestText)
    } catch {
      throw new Error(BAD_ARCHIVE)
    }
    if (!isObj(parsed) || parsed.version !== 1 || !Array.isArray(parsed.photos)) throw new Error(BAD_ARCHIVE)
    photos = []
    const seen = new Set<string>()
    for (const m of parsed.photos) {
      if (!isObj(m) || typeof m.id !== 'string' || !m.id || seen.has(m.id) || typeof m.date !== 'string' || !DATE_RE.test(m.date) || typeof m.createdAt !== 'string' || typeof m.width !== 'number' || !(m.width > 0) || typeof m.height !== 'number' || !(m.height > 0) || typeof m.file !== 'string') {
        throw new Error(BAD_ARCHIVE)
      }
      seen.add(m.id)
      const image = await src.archive.getBlob(m.file, 'image/jpeg')
      if (!image || !image.size) throw new Error(`${BAD_ARCHIVE} A progress photo image is missing.`)
      const thumb = (typeof m.thumbFile === 'string' ? await src.archive.getBlob(m.thumbFile, 'image/jpeg') : null) ?? image
      photos.push({ id: m.id, date: m.date, createdAt: m.createdAt, image, thumb, width: Math.round(m.width), height: Math.round(m.height), bytes: image.size })
    }
  }
  await writeRestoredData(src.tables, photos)
  return { format: src.format, photoCount: photos?.length ?? 0 }
}

/** Replace all data (and progress photos when present in archive) from a C' Lifts ZIP backup, atomically. */
export async function importBackupZip(file: Blob): Promise<{ photoCount: number }> {
  return { photoCount: (await restoreSource(await readBackupSource(file, true))).photoCount }
}

/** Auto-detects ZIP or JSON backup by magic bytes and restores atomically. */
export async function importBackupFile(file: Blob): Promise<BackupImportResult> {
  return restoreSource(await readBackupSource(file))
}

/** Reads backup summary metadata without modifying local IndexedDB. */
export async function peekBackupMeta(file: Blob): Promise<BackupMeta> {
  const { format, exportedAt, tables, manifestText } = await readBackupSource(file)
  const photos = manifestText ? (JSON.parse(manifestText) as { photos?: unknown[] }).photos : null
  return { format, exportedAt, sessionsCount: tables.sessions.length, photoCount: Array.isArray(photos) ? photos.length : 0 }
}

const FORMULA_START = /^[=+\-@\t\r]/
function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v)
  const s = FORMULA_START.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Every logged set as CSV (text/csv). */
export async function exportCsv(): Promise<Blob> {
  const exercises = await db.exercises.toArray()
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  const parts: string[] = ['date,exercise,set,type,weight,unit,reps\r\n']
  const formatRow = (s: LoggedSet): string =>
    [s.completedAt.slice(0, 10), names.get(s.exerciseId) ?? s.exerciseId, s.setOrder, s.setType, s.displayWeight, s.loggedUnit, s.reps].map(csvCell).join(',') + '\r\n'

  let runAt: string | null = null
  let run: LoggedSet[] = []
  let buf: string[] = []
  const flushBuf = () => {
    if (!buf.length) return
    parts.push(buf.join(''))
    buf = []
  }
  const flushRun = () => {
    if (!run.length) return
    if (run.length > 1) run.sort((a, b) => a.setOrder - b.setOrder)
    for (const s of run) buf.push(formatRow(s))
    run = []
    if (buf.length >= EXPORT_PAGE_SIZE) flushBuf()
  }

  await db.loggedSets.orderBy('completedAt').each((s) => {
    if (runAt !== null && s.completedAt !== runAt) flushRun()
    runAt = s.completedAt
    run.push(s)
  })
  flushRun()
  flushBuf()
  return new Blob(parts, { type: 'text/csv' })
}

/** Delete IndexedDB (including device sync handles), localStorage, Cache Storage and unregister service workers. */
export async function wipeAllData(): Promise<void> {
  const steps: (() => Promise<unknown> | unknown)[] = [
    async () => {
      db.close()
      await db.delete({ disableAutoOpen: false })
    },
    () =>
      typeof indexedDB === 'undefined'
        ? undefined
        : Promise.all(
            [SYNC_HANDLE_DB_NAME, 'webllm/model', 'webllm/wasm', 'webllm/config'].map(
              (name) =>
                new Promise<void>((r) => {
                  const req = indexedDB.deleteDatabase(name)
                  req.onsuccess = req.onerror = req.onblocked = () => r()
                }),
            ),
          ),
    () => globalThis.localStorage?.clear(),
    () => globalThis.sessionStorage?.clear(),
    async () => {
      const keys = (await globalThis.caches?.keys()) ?? []
      await Promise.all(keys.map((k) => caches.delete(k)))
    },
    async () => {
      const regs = (await navigator.serviceWorker?.getRegistrations()) ?? []
      await Promise.all(regs.map((r) => r.unregister()))
    },
    async () => {
      if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
        const [{ clearNativeVault }, { clearHealthSyncPref }, { clearVoiceLoggingPref }] = await Promise.all([
          import('../lib/native/vault'),
          import('../lib/native/health'),
          import('../lib/native/voice'),
        ])
        clearHealthSyncPref()
        clearVoiceLoggingPref()
        await clearNativeVault()
      }
    },
  ]
  let failure: unknown
  for (const step of steps) {
    try {
      await step()
    } catch (e) {
      failure ??= e
    }
  }
  if (failure) throw failure
}
