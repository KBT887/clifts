import { createZipWriter, isZipHeader, MAX_PHOTOS, MAX_ZIP_FILE_BYTES, openZip, ZIP_ENTRY_LIMIT } from '../lib/zip'
import { cleanBodyFigure, cleanNudgePref, cleanUnitSystem } from '../lib/bodyFigure'
import { newUndoEpoch, UNDO_EPOCH_KEY } from './undoEpoch'
import { db, PRIMARY_KEYS, TABLE_NAMES, type LoggedSet, type PhotoMetaRow, type ProgressPhoto, type TableName } from './schema'

const MAX_JSON_BYTES = 100 * 1024 * 1024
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
const TOO_LARGE_JSON = 'This backup file is too large (the limit is 100 MB).'
const enc = new TextEncoder()

/** Device-only settings: the app lock never leaves this device in a backup, and a restore never replaces it. */
const DEVICE_ONLY_KEYS: ReadonlySet<unknown> = new Set(['appLockConfig', 'appLockAttempts', UNDO_EPOCH_KEY])
const isDeviceOnly = (row: unknown) => isObj(row) && DEVICE_ONLY_KEYS.has(row.key)

// ---- Per-table row validation (kept in this lazy module so it never reaches the entry chunk) ----
type Row = Record<string, unknown>
type Check = (r: Row) => string | null

const hasBadKey = (o: object) => Object.hasOwn(o, '__proto__') || Object.hasOwn(o, 'constructor') || Object.hasOwn(o, 'prototype')
/** Deep scan for free-form values (settings), bounded so a hostile nesting cannot blow the stack. */
function deepBadKey(v: unknown, depth = 0): boolean {
  if (typeof v !== 'object' || v === null) return false
  if (depth > 32) return true
  if (Array.isArray(v)) return v.some((x) => deepBadKey(x, depth + 1))
  if (hasBadKey(v)) return true
  for (const k of Object.keys(v)) if (deepBadKey((v as Row)[k], depth + 1)) return true
  return false
}
const isStr = (v: unknown): v is string => typeof v === 'string'
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== ''
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const finMin = (v: unknown, min: number): v is number => fin(v) && v >= min
const intMin = (v: unknown, min: number): v is number => Number.isInteger(v) && (v as number) >= min
const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
const optStr = (v: unknown) => v === undefined || typeof v === 'string'
const strOrNull = (v: unknown) => v === null || typeof v === 'string'
const isDateStr = (v: unknown) => typeof v === 'string' && v !== '' && Number.isFinite(Date.parse(v))
const strArr = (v: unknown) => Array.isArray(v) && v.every(isStr)
const posArr = (v: unknown) => Array.isArray(v) && v.every((x) => fin(x) && x > 0)
const cleanObj = (v: unknown): v is Row => isObj(v) && !hasBadKey(v)

const UNITS: ReadonlySet<unknown> = new Set(['lb', 'kg'])
const SET_TYPES: ReadonlySet<unknown> = new Set(['warmup', 'working', 'drop', 'failure'])
const EQUIPMENT_KINDS: ReadonlySet<unknown> = new Set(['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'])
const LOAD_MODES: ReadonlySet<unknown> = new Set(['external', 'bodyweight_plus_extra', 'assisted'])
const CATEGORIES: ReadonlySet<unknown> = new Set(['lower_compound', 'upper_compound', 'isolation'])
const TRACKING: ReadonlySet<unknown> = new Set(['reps', 'seconds'])
const SOURCES: ReadonlySet<unknown> = new Set(['live', 'strong_csv', 'hevy_csv'])
/** Rep-range ceiling. Timed (seconds) lifts allow up to 600 s in the lift editor, so the shared ceiling is 600. */
const MAX_RANGE = 600
const MAX_REPS = 10_000
const MAX_BAR = 5000

const badRange = (min: unknown, max: unknown, int: boolean) =>
  !(int ? Number.isInteger(min) && Number.isInteger(max) : fin(min) && fin(max)) || (min as number) < 1 || (min as number) > (max as number) || (max as number) > MAX_RANGE

function badSlot(s: unknown): string | null {
  if (!cleanObj(s)) return 'slot'
  if (!isStr(s.exerciseId)) return 'slot exerciseId'
  if (!finMin(s.order, 0)) return 'slot order'
  if (!fin(s.targetSets) || s.targetSets <= 0) return 'slot targetSets'
  if (badRange(s.repMin, s.repMax, false)) return 'slot rep range'
  if (!finMin(s.restSeconds, 0)) return 'slot restSeconds'
  if (s.incrementOverrideKg !== undefined && !(fin(s.incrementOverrideKg) && s.incrementOverrideKg > 0)) return 'slot incrementOverrideKg'
  if (!optStr(s.supersetGroup)) return 'slot supersetGroup'
  return null
}

function badDraft(d: unknown): string | null {
  if (!cleanObj(d)) return 'draft set'
  if (!SET_TYPES.has(d.setType)) return 'draft set setType'
  if (!UNITS.has(d.unit)) return 'draft set unit'
  if (d.weight != null && !finMin(d.weight, 0)) return 'draft set weight'
  if (d.reps !== undefined && !(finMin(d.reps, 0) && d.reps <= MAX_REPS)) return 'draft set reps'
  return null
}

function badSwap(s: unknown): string | null {
  if (!cleanObj(s)) return 'swapped slot'
  if (s.slotIndex !== undefined && !finMin(s.slotIndex, 0)) return 'swapped slot index'
  if (!optStr(s.fromExerciseId) || !optStr(s.toExerciseId)) return 'swapped slot lift'
  return null
}

const firstBad = (list: unknown, check: (v: unknown) => string | null, name: string): string | null => {
  if (!Array.isArray(list)) return name
  for (const v of list) {
    const bad = check(v)
    if (bad) return bad
  }
  return null
}

const CHECKS: Record<Exclude<TableName, 'bodyLog' | 'liftNotes'>, Check> = {
  settings: (r) => {
    if (deepBadKey(r.value)) return 'value'
    // Settings values are free-form from a backup; normalize the ones that are indexed into fixed tables.
    if (r.key === 'bodyFigure') r.value = cleanBodyFigure(r.value)
    else if (r.key === 'unitSystem') r.value = cleanUnitSystem(r.value)
    else if (r.key === 'nudgePref') r.value = cleanNudgePref(r.value)
    return null
  },
  gymProfiles: (r) => {
    if (!nonEmpty(r.name)) return 'name'
    if (!strArr(r.equipmentIds)) return 'equipmentIds'
    for (const k of ['barWeightLb', 'barWeightKg'] as const) {
      const v = r[k]
      if (!fin(v) || v <= 0 || v >= MAX_BAR) return k
    }
    for (const k of ['platesLb', 'platesKg', 'dumbbellWeightsLb', 'dumbbellWeightsKg'] as const) if (!posArr(r[k])) return k
    if (!isBool(r.autoWarmupSets)) return 'autoWarmupSets'
    return null
  },
  exercises: (r) => {
    if (!nonEmpty(r.name)) return 'name'
    if (!strArr(r.aliases)) return 'aliases'
    if (!EQUIPMENT_KINDS.has(r.equipment)) return 'equipment'
    if (!strArr(r.requiredEquipment)) return 'requiredEquipment'
    if (!LOAD_MODES.has(r.loadMode)) return 'loadMode'
    if (!CATEGORIES.has(r.progressionCategory)) return 'progressionCategory'
    if (!strArr(r.primaryMuscles)) return 'primaryMuscles'
    if (!strArr(r.secondaryMuscles)) return 'secondaryMuscles'
    const range = r.defaultRepRange
    if (!cleanObj(range) || badRange(range.min, range.max, true)) return 'defaultRepRange'
    if (!finMin(r.defaultRestSeconds, 0)) return 'defaultRestSeconds'
    if (r.trackingMode !== undefined && !TRACKING.has(r.trackingMode)) return 'trackingMode'
    const cues = r.cues
    if (cues !== null && !(cleanObj(cues) && isStr(cues.setup) && isStr(cues.execution) && isStr(cues.mistake))) return 'cues'
    if (!isBool(r.isCustom)) return 'isCustom'
    return null
  },
  routines: (r) => {
    if (!isStr(r.name)) return 'name'
    if (!isBool(r.isTemplate)) return 'isTemplate'
    if (!Array.isArray(r.scheduleDays) || !r.scheduleDays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return 'scheduleDays'
    return firstBad(r.slots, badSlot, 'slots')
  },
  activeSession: (r) => {
    if (r.routineId !== undefined && !strOrNull(r.routineId)) return 'routineId'
    if (!isStr(r.routineSnapshotName)) return 'routineSnapshotName'
    if (!isDateStr(r.startedAt)) return 'startedAt'
    if (!isBool(r.isOffDayFrozen)) return 'isOffDayFrozen'
    if (r.restTimerEndAt !== undefined && !strOrNull(r.restTimerEndAt)) return 'restTimerEndAt'
    if (r.slots !== undefined && firstBad(r.slots, (s) => (cleanObj(s) ? null : 'slots'), 'slots')) return 'slots'
    return firstBad(r.draftSets, badDraft, 'draftSets') ?? firstBad(r.swappedSlots, badSwap, 'swappedSlots')
  },
  sessions: (r) => {
    if (!isDateStr(r.startedAt)) return 'startedAt'
    if (r.completedAt !== null && !isDateStr(r.completedAt)) return 'completedAt'
    if (!strOrNull(r.routineId)) return 'routineId'
    if (!isStr(r.routineSnapshotName)) return 'routineSnapshotName'
    if (!isBool(r.isOffDayFrozen)) return 'isOffDayFrozen'
    if (r.isEasyWeek !== undefined && !isBool(r.isEasyWeek)) return 'isEasyWeek'
    if (!isStr(r.notes)) return 'notes'
    if (!SOURCES.has(r.source)) return 'source'
    return null
  },
  loggedSets: (r) => {
    if (!nonEmpty(r.sessionId)) return 'sessionId'
    if (!nonEmpty(r.exerciseId)) return 'exerciseId'
    if (!nonEmpty(r.repRangeKey)) return 'repRangeKey'
    if (!intMin(r.setOrder, 1)) return 'setOrder'
    if (!SET_TYPES.has(r.setType)) return 'setType'
    if (!finMin(r.weightKg, 0)) return 'weightKg'
    if (!finMin(r.displayWeight, 0)) return 'displayWeight'
    if (!UNITS.has(r.loggedUnit)) return 'loggedUnit'
    if (!finMin(r.reps, 0) || r.reps > MAX_REPS) return 'reps'
    const left = r.repsLeft
    if (left != null && !(Number.isInteger(left) && (left as number) >= 0 && (left as number) <= 3)) return 'repsLeft'
    if (!isBool(r.isOffDayFrozen)) return 'isOffDayFrozen'
    if (!isDateStr(r.completedAt)) return 'completedAt'
    if (!optStr(r.supersetGroup)) return 'supersetGroup'
    return null
  },
  progressionState: (r) => {
    if (!nonEmpty(r.exerciseId)) return 'exerciseId'
    if (!nonEmpty(r.repRangeKey)) return 'repRangeKey'
    if (!finMin(r.currentTargetWeightKg, 0)) return 'currentTargetWeightKg'
    if (!finMin(r.currentTargetDisplayWeight, 0)) return 'currentTargetDisplayWeight'
    if (!UNITS.has(r.currentUnit)) return 'currentUnit'
    if (!intMin(r.consecutiveMissCount, 0)) return 'consecutiveMissCount'
    if (!isBool(r.pendingResetConfirm)) return 'pendingResetConfirm'
    if (!intMin(r.tempRepMaxBonus, 0)) return 'tempRepMaxBonus'
    if (!strOrNull(r.lastEvaluatedSessionId)) return 'lastEvaluatedSessionId'
    if (!isStr(r.reasonSummary)) return 'reasonSummary'
    return null
  },
}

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
        // Filter after paging: the cursor below still advances from the last row the page read.
        const kept = name === 'settings' ? rows.filter((r) => !isDeviceOnly(r)) : rows
        if (kept.length > 0) {
          parts.push((first ? '' : ',') + JSON.stringify(kept).slice(1, -1))
          first = false
        }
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
  const { blob } = await exportBackupJsonInternal()
  if (blob.size > MAX_JSON_BYTES) {
    throw new Error(`This backup is ${(blob.size / (1024 * 1024)).toFixed(0)} MB; a JSON backup holds up to 100 MB. Export a ZIP backup instead.`)
  }
  return blob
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
    const check: Check = name === 'bodyLog' ? (r) => badBodyField(r, 1) : name === 'liftNotes' ? badNoteField : CHECKS[name]
    const seen = new Set<string>()
    for (const row of rows) {
      if (!isObj(row) || typeof row[pk] !== 'string' || !row[pk]) throw new Error(`${DAMAGED} a row in "${name}" has no valid ${pk}.`)
      if (hasBadKey(row)) throw new Error(`${DAMAGED} a row in "${name}" has a forbidden field name.`)
      const id = row[pk] as string
      if (seen.has(id)) throw new Error(`${DAMAGED} the "${name}" table lists the ${pk} "${id.slice(0, 64)}" twice.`)
      seen.add(id)
      const bad = check(row)
      if (bad) throw new Error(`${DAMAGED} a row in "${name}" has no valid ${bad}.`)
    }
  }
  return { exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null, tables: tables as Record<TableName, unknown[]> }
}

/**
 * Retires any pending "Undo" so a delete made before a restore or wipe cannot bring a row back afterwards.
 * Dynamic import: boot.ts imports this module statically, and undoDelete pulls in the lift write engines.
 * If the chunk cannot load, undoDelete was never loaded either, so no undo can be pending.
 */
async function invalidateUndo(): Promise<void> {
  try {
    ;(await import('./undoDelete')).invalidatePendingUndo()
  } catch {
    // Not loaded means nothing to retire.
  }
}

async function writeRestoredData(tables: Record<TableName, unknown[]>, photos?: ProgressPhoto[]): Promise<void> {
  const backupTables = TABLE_NAMES.map((name) => db.table(name))
  const txTables = photos ? [...backupTables, db.progressPhotos, db.progressPhotoMeta] : backupTables
  try {
    await db.transaction('rw', txTables, async () => {
      // The device lock and its attempt counter belong to this device: keep them, never take them from the file.
      const deviceRows = (await db.settings.bulkGet([...DEVICE_ONLY_KEYS] as string[])).filter((r) => r !== undefined)
      for (const name of TABLE_NAMES) {
        const table = db.table(name)
        const rows = name === 'settings' ? tables[name].filter((r) => !isDeviceOnly(r)) : tables[name]
        await table.clear()
        for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
          await table.bulkAdd(rows.slice(i, i + IMPORT_BATCH_SIZE))
        }
      }
      if (deviceRows.length) await db.settings.bulkPut(deviceRows)
      // New generation: any undo token that was stamped before this restore (in this tab or another) is now stale.
      await db.settings.put({ key: UNDO_EPOCH_KEY, value: newUndoEpoch() })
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
  await invalidateUndo()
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
  try {
    await w.add({ name: 'backup.json', data: jsonBlob, compress: true })
  } catch (e) {
    if (e instanceof Error && /entry is too large/i.test(e.message)) {
      throw new Error(
        `This backup's data file is ${(jsonBlob.size / (1024 * 1024)).toFixed(0)} MB; a ZIP backup holds a data file up to ${ZIP_ENTRY_LIMIT / (1024 * 1024)} MB. Export CSV or clear old logs before backing up.`,
      )
    }
    throw e
  }
  const manifest: BackupPhotoManifestEntry[] = []

  if (includePhotos) {
    const photoIds = (await db.progressPhotos.toCollection().primaryKeys()) as string[]
    if (photoIds.length > MAX_PHOTOS) {
      throw new Error(
        `This backup has ${photoIds.length.toLocaleString()} photos; a ZIP backup holds up to ${MAX_PHOTOS.toLocaleString()}. Turn off progress photos or export as JSON.`,
      )
    }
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

  const blob = w.finish()
  if (blob.size > MAX_ZIP_FILE_BYTES) {
    throw new Error(
      `This backup is ${(blob.size / (1024 * 1024)).toFixed(0)} MB; a ZIP backup holds up to ${MAX_ZIP_FILE_BYTES / (1024 * 1024)} MB. Turn off progress photos or export as JSON.`,
    )
  }
  return { blob, photoCount: manifest.length, exportedAt }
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
    if (file.size > MAX_ZIP_FILE_BYTES) throw new Error('This backup archive is too large (the limit is 250 MB).')
    const archive = await openZip(file)
    const jsonText = await archive.getText('backup.json')
    if (jsonText === null) throw new Error("This ZIP archive is not a valid C' Lifts backup (backup.json is missing).")
    return { format: 'zip', ...(await parseBackupText(jsonText)), manifestText: await archive.getText('photos/manifest.json'), archive }
  }
  if (file.size > MAX_JSON_BYTES) throw new Error(TOO_LARGE_JSON)
  return { format: 'json', ...(await parseBackupText(await file.text())), manifestText: null, archive: null }
}

/** Replace all data with a JSON backup file, atomically (leaves progress photos untouched). */
export async function importBackupJson(file: Blob): Promise<void> {
  if (file.size > MAX_JSON_BYTES) throw new Error(TOO_LARGE_JSON)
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

// Leading spaces/tabs/CRs are trimmed by spreadsheets before they evaluate a cell, so guard those too.
const FORMULA_START = /^[ \t\r]*[=+\-@]|^[\t\r]/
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

/** Delete the main database, failing with a readable message if another tab keeps it blocked past the timeout. */
const WIPE_BLOCKED_TIMEOUT_MS = 8000

async function deleteMainDb(): Promise<void> {
  let blocked = false
  const onBlocked = () => {
    blocked = true
  }
  db.on('blocked', onBlocked)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      db.delete({ disableAutoOpen: false }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                blocked
                  ? "Another C' Lifts tab is still open. Close the other tab and try again."
                  : "Could not erase data. Close other C' Lifts tabs and try again.",
              ),
            ),
          WIPE_BLOCKED_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
    db.on('blocked').unsubscribe(onBlocked)
  }
}

/** Delete IndexedDB (including device sync handles), localStorage, Cache Storage and unregister service workers. */
export async function wipeAllData(): Promise<void> {
  await invalidateUndo()
  const steps: (() => Promise<unknown> | unknown)[] = [
    async () => {
      db.close()
      await deleteMainDb()
      // Fresh generation so a stale Undo in another tab cannot re-insert into the wiped database.
      try {
        await db.open()
        await db.settings.put({ key: UNDO_EPOCH_KEY, value: newUndoEpoch() })
      } catch {
        // Best effort: a failed epoch write must not turn a completed wipe into an error.
      }
    },
    () =>
      typeof indexedDB === 'undefined'
        ? undefined
        : new Promise<void>((resolve, reject) => {
            const req = indexedDB.deleteDatabase(SYNC_HANDLE_DB_NAME)
            let timer: ReturnType<typeof setTimeout> | undefined
            req.onsuccess = () => {
              if (timer) clearTimeout(timer)
              resolve()
            }
            req.onerror = () => {
              if (timer) clearTimeout(timer)
              reject(req.error ?? new Error("Could not delete C' Lifts sync handles."))
            }
            // Never resolve on blocked: the delete only counts once it actually happened.
            req.onblocked = () => {
              timer ??= setTimeout(
                () => reject(new Error("Another C' Lifts tab is still open. Close the other tab and try again.")),
                WIPE_BLOCKED_TIMEOUT_MS,
              )
            }
          }),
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
