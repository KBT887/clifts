import { db, PRIMARY_KEYS, TABLE_NAMES, type LoggedSet, type TableName } from './schema'

const MAX_IMPORT_BYTES = 50 * 1024 * 1024
const EXPORT_PAGE_SIZE = 2000
const IMPORT_BATCH_SIZE = 5000

export const LIFT_CATALOG_STAMP_KEY = 'clifts.liftCatalog'

/**
 * Full backup of every table as a JSON file (application/json).
 * Pages 2,000 rows per table inside one read transaction and builds Blob parts directly so
 * 35,000+ logged sets never spike peak JS heap memory.
 */
export async function exportBackupJson(): Promise<Blob> {
  const parts: string[] = [`{"app":"clifts","schemaVersion":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"tables":{`]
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
  return new Blob(parts, { type: 'application/json' })
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Replace all data with a backup file, atomically. Rejects with a readable Error on a bad file. */
export async function importBackupJson(file: Blob): Promise<void> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('This backup file is too large (the limit is 50 MB).')
  let parsed: unknown
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    throw new Error("This file is not a valid C' Lifts backup (it is not readable JSON).")
  }
  if (!isObj(parsed) || parsed.app !== 'clifts') {
    throw new Error("This file is not a C' Lifts backup.")
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error('This backup was made by a different version of the app and cannot be restored.')
  }
  const tables = parsed.tables
  if (!isObj(tables)) throw new Error('This backup is damaged: its data tables are missing.')
  tables.bodyLog ??= [] // backups made before the body log have no such table
  tables.liftNotes ??= [] // ...or before lift notes
  const { badBodyField } = await import('./bodyLog')
  const { badNoteField } = await import('./liftNotes')
  for (const name of TABLE_NAMES) {
    const rows = tables[name]
    if (!Array.isArray(rows)) throw new Error(`This backup is damaged: the "${name}" table is missing.`)
    const pk = PRIMARY_KEYS[name]
    for (const row of rows) {
      if (!isObj(row) || typeof row[pk] !== 'string' || row[pk] === '') {
        throw new Error(`This backup is damaged: a row in "${name}" has no valid ${pk}.`)
      }
      const bad = name === 'bodyLog' ? badBodyField(row, 1) : name === 'liftNotes' ? badNoteField(row) : null
      if (bad) throw new Error(`This backup is damaged: a row in "${name}" has no valid ${bad}.`)
    }
  }
  const backupTables = TABLE_NAMES.map((name) => db.table(name))
  try {
    await db.transaction('rw', [...backupTables, db.syncOutbox, db.syncState], async () => {
      for (const name of TABLE_NAMES) {
        const table = db.table(name)
        const rows = (tables as Record<TableName, unknown[]>)[name]
        await table.clear()
        for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
          await table.bulkAdd(rows.slice(i, i + IMPORT_BATCH_SIZE))
        }
      }
      // P0 Fix #4: Restoring a local backup NEVER silently enables cloud sync or replays stale outbox rows.
      await db.settings.where('key').equals('cloudSyncEnabled').modify({ value: false })
      await db.syncOutbox.clear()
      await db.syncState.clear()
    })
  } catch {
    throw new Error('The backup could not be restored. Your existing data was not changed.')
  }
  // Restored exercises may come from an older catalog version; force re-seed check on next boot.
  try {
    globalThis.localStorage?.removeItem(LIFT_CATALOG_STAMP_KEY)
  } catch {
    // Blocked storage cannot hold a stale stamp anyway.
  }
}

// Strings starting with these can run as formulas in Excel/Sheets.
const FORMULA_START = /^[=+\-@\t\r]/

function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v)
  const s = FORMULA_START.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Every logged set as CSV (text/csv).
 * Streams pages in `completedAt` index order and tie-breaks equal timestamps by `setOrder`,
 * keeping output byte-identical without holding 35,000+ rows in RAM at once.
 */
export async function exportCsv(): Promise<Blob> {
  const exercises = await db.exercises.toArray()
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  const parts: string[] = ['date,exercise,set,type,weight,unit,reps\r\n']

  const formatRow = (s: LoggedSet): string =>
    [s.completedAt.slice(0, 10), names.get(s.exerciseId) ?? s.exerciseId, s.setOrder, s.setType, s.displayWeight, s.loggedUnit, s.reps]
      .map(csvCell)
      .join(',') + '\r\n'

  let runAt: string | null = null
  let run: LoggedSet[] = []
  let buf: string[] = []
  const flushBuf = () => {
    if (buf.length === 0) return
    parts.push(buf.join(''))
    buf = []
  }
  const flushRun = () => {
    if (run.length === 0) return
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

/** Delete IndexedDB, localStorage, Cache Storage and unregister service workers. */
export async function wipeAllData(): Promise<void> {
  // Each step is independent so one failing API never blocks the rest.
  const steps: (() => Promise<unknown> | unknown)[] = [
    async () => {
      db.close()
      await db.delete({ disableAutoOpen: false })
    },
    () => globalThis.localStorage?.clear(),
    async () => {
      const keys = (await globalThis.caches?.keys()) ?? []
      await Promise.all(keys.map((k) => caches.delete(k)))
    },
    async () => {
      const regs = (await navigator.serviceWorker?.getRegistrations()) ?? []
      await Promise.all(regs.map((r) => r.unregister()))
    },
  ]
  let failure: unknown
  for (const step of steps) {
    try {
      await step()
    } catch (e) {
      failure ??= e // keep wiping the remaining stores, report afterwards
    }
  }
  if (failure) throw failure
}
