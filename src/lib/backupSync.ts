// Opt-in local File System sync (iCloud Drive / Google Drive / OneDrive folder via File System Access API)
// and 1-tap Share Sheet sync (iOS Files / iCloud Drive / Android Google Drive).

import { exportBackupJson, exportBackupZip, peekBackupMeta, SYNC_HANDLE_DB_NAME, type BackupMeta } from '../db/backup'

export type SyncPermissionState = 'granted' | 'prompt' | 'denied'
export type SyncReminder = 'every_4' | 'after_workout' | 'weekly' | 'off'

export interface SyncFileHandleLike {
  readonly name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<SyncPermissionState>
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<SyncPermissionState>
}

interface PickerWindow {
  showSaveFilePicker?: (options?: {
    id?: string
    suggestedName?: string
    types?: { description?: string; accept: Record<string, string[]> }[]
  }) => Promise<SyncFileHandleLike>
}

interface StoredHandleRecord {
  id: 'backupFile'
  handle: SyncFileHandleLike
  fileName: string
  linkedAt: string
}

export interface LinkedSyncFileInfo {
  fileName: string
  linkedAt: string
  permission: SyncPermissionState
}

export interface BackupSyncPref {
  includePhotos: boolean
  autoSync: boolean
  reminder: SyncReminder
  lastSyncAt: string | null
}

export type SyncWriteResult =
  | { ok: true; fileName: string; exportedAt: string; photoCount: number; bytes: number }
  | { ok: false; cancelled?: boolean; needsPermission?: boolean; fileName?: string; message: string }

export const SYNC_PREF_KEY = 'clifts.backupSyncPref'
const HANDLE_STORE = 'handles'
const HANDLE_KEY = 'backupFile'
const REMINDERS: readonly SyncReminder[] = ['every_4', 'after_workout', 'weekly', 'off']

export const DEFAULT_SYNC_PREF: BackupSyncPref = { includePhotos: true, autoSync: false, reminder: 'every_4', lastSyncAt: null }

export const supportsFileSystemSync = (win: unknown = typeof window !== 'undefined' ? window : undefined): boolean =>
  typeof (win as PickerWindow | undefined)?.showSaveFilePicker === 'function'

export function readBackupSyncPref(): BackupSyncPref {
  try {
    const p = JSON.parse(globalThis.localStorage?.getItem(SYNC_PREF_KEY) || '') as Partial<BackupSyncPref>
    return {
      includePhotos: typeof p.includePhotos === 'boolean' ? p.includePhotos : true,
      autoSync: p.autoSync === true,
      reminder: p.reminder && REMINDERS.includes(p.reminder) ? p.reminder : 'every_4',
      lastSyncAt: typeof p.lastSyncAt === 'string' ? p.lastSyncAt : null,
    }
  } catch {
    return { ...DEFAULT_SYNC_PREF }
  }
}

export function writeBackupSyncPref(patch: Partial<BackupSyncPref>): BackupSyncPref {
  const next = { ...readBackupSyncPref(), ...patch }
  try {
    globalThis.localStorage?.setItem(SYNC_PREF_KEY, JSON.stringify(next))
  } catch {
    // Non-fatal under blocked storage.
  }
  return next
}

let memHandle: StoredHandleRecord | null = null

function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore, done: (v: T) => void) => void, fallback: T): Promise<T> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(fallback)
  return new Promise((resolve) => {
    const req = indexedDB.open(SYNC_HANDLE_DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE)) req.result.createObjectStore(HANDLE_STORE, { keyPath: 'id' })
    }
    req.onerror = () => resolve(fallback)
    req.onsuccess = () => {
      const idb = req.result
      const finish = (v: T) => {
        idb.close()
        resolve(v)
      }
      try {
        const tx = idb.transaction(HANDLE_STORE, mode)
        tx.onerror = () => finish(fallback)
        run(tx.objectStore(HANDLE_STORE), finish)
      } catch {
        finish(fallback)
      }
    }
  })
}

async function readHandle(): Promise<StoredHandleRecord | null> {
  return (memHandle ??= await withStore<StoredHandleRecord | null>(
    'readonly',
    (s, done) => {
      const r = s.get(HANDLE_KEY)
      r.onsuccess = () => done((r.result as StoredHandleRecord | undefined) ?? null)
    },
    null,
  ))
}

async function checkPerm(handle: SyncFileHandleLike, mode: 'read' | 'readwrite', ask: boolean): Promise<SyncPermissionState> {
  try {
    const cur = (await handle.queryPermission?.({ mode })) ?? 'granted'
    return cur === 'granted' || !ask ? cur : ((await handle.requestPermission?.({ mode })) ?? 'denied')
  } catch {
    return 'denied'
  }
}

export async function unlinkSyncFile(): Promise<void> {
  memHandle = null
  writeBackupSyncPref({ autoSync: false })
  await withStore('readwrite', (s, done) => {
    s.delete(HANDLE_KEY)
    s.transaction.oncomplete = () => done(undefined)
  }, undefined)
}

export async function getLinkedSyncFile(): Promise<LinkedSyncFileInfo | null> {
  const rec = await readHandle()
  return rec?.handle ? { fileName: rec.fileName || rec.handle.name, linkedAt: rec.linkedAt, permission: await checkPerm(rec.handle, 'readwrite', false) } : null
}

async function buildPayload(includePhotos: boolean, forceJson = false): Promise<{ blob: Blob; photoCount: number; exportedAt: string; ext: 'zip' | 'json' }> {
  if (!forceJson) return { ...(await exportBackupZip({ includePhotos })), ext: 'zip' }
  return { blob: await exportBackupJson(), photoCount: 0, exportedAt: new Date().toISOString(), ext: 'json' }
}

async function writeToHandle(handle: SyncFileHandleLike, fileName: string, includePhotos: boolean, ask: boolean): Promise<SyncWriteResult> {
  if ((await checkPerm(handle, 'readwrite', ask)) !== 'granted') {
    return { ok: false, needsPermission: true, fileName, message: `Tap Sync now to save to ${fileName}.` }
  }
  try {
    const { blob, photoCount, exportedAt } = await buildPayload(includePhotos, fileName.toLowerCase().endsWith('.json'))
    const w = await handle.createWritable()
    await w.write(blob)
    await w.close()
    writeBackupSyncPref({ lastSyncAt: exportedAt })
    return { ok: true, fileName, exportedAt, photoCount, bytes: blob.size }
  } catch (e) {
    return { ok: false, fileName, message: e instanceof Error && e.message ? e.message : `Could not write to ${fileName}.` }
  }
}

export async function linkSyncFile(opts: { includePhotos?: boolean; win?: unknown } = {}): Promise<SyncWriteResult> {
  const win = (opts.win ?? (typeof window !== 'undefined' ? window : undefined)) as PickerWindow | undefined
  if (!win?.showSaveFilePicker) return { ok: false, message: 'Folder sync is not supported here.' }
  const includePhotos = opts.includePhotos ?? readBackupSyncPref().includePhotos
  let handle: SyncFileHandleLike
  try {
    handle = await win.showSaveFilePicker({
      id: 'clifts-backup',
      suggestedName: includePhotos ? 'clifts-backup.zip' : 'clifts-backup.json',
      types: [{ accept: includePhotos ? { 'application/zip': ['.zip'] } : { 'application/json': ['.json'] } }],
    })
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError'
      ? { ok: false, cancelled: true, message: 'Cancelled.' }
      : { ok: false, message: 'Could not open file picker.' }
  }
  const rec: StoredHandleRecord = { id: HANDLE_KEY, handle, fileName: handle.name || 'clifts-backup.zip', linkedAt: new Date().toISOString() }
  memHandle = rec
  await withStore('readwrite', (s, done) => {
    s.put(rec)
    s.transaction.oncomplete = () => done(undefined)
  }, undefined)
  writeBackupSyncPref({ autoSync: true, includePhotos })
  return writeToHandle(handle, rec.fileName, includePhotos, true)
}

const NO_FILE = 'No backup file linked.'

export async function syncNowToLinkedFile(opts: { includePhotos?: boolean; requestPermission?: boolean } = {}): Promise<SyncWriteResult> {
  const rec = await readHandle()
  if (!rec?.handle) return { ok: false, message: NO_FILE }
  return writeToHandle(rec.handle, rec.fileName || rec.handle.name, opts.includePhotos ?? readBackupSyncPref().includePhotos, opts.requestPermission ?? true)
}

export async function inspectLinkedSyncFile(): Promise<{ file: File; meta: BackupMeta; fileName: string }> {
  const rec = await readHandle()
  if (!rec?.handle) throw new Error(NO_FILE)
  if ((await checkPerm(rec.handle, 'read', true)) !== 'granted') throw new Error(`Permission needed to read ${rec.fileName}.`)
  const file = await rec.handle.getFile()
  return { file, meta: await peekBackupMeta(file), fileName: rec.fileName || rec.handle.name }
}

const todayIso = () => new Date().toISOString().slice(0, 10)

export async function buildBackupFile(includePhotos: boolean): Promise<{ file: File; photoCount: number; exportedAt: string }> {
  const { blob, photoCount, exportedAt, ext } = await buildPayload(includePhotos, !includePhotos)
  return { file: new File([blob], `clifts-backup-${todayIso()}.${ext}`, { type: blob.type }), photoCount, exportedAt }
}

export function triggerFileDownload(file: File | Blob, name?: string): void {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name ?? (file instanceof File ? file.name : `clifts-backup-${todayIso()}.zip`)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function deliverBackupFile(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  try {
    if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "C' Lifts backup" })
      return 'shared'
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
  }
  triggerFileDownload(file)
  return 'downloaded'
}

export function isSyncReminderDue(args: {
  reminder: SyncReminder
  completedWorkoutsCount: number
  lastBackupAt: string | null
  firstWorkoutAt: string | null
  now: number
}): boolean {
  if (args.completedWorkoutsCount <= 0 || args.reminder === 'off') return false
  if (args.reminder === 'after_workout') return true
  const since = args.lastBackupAt ?? args.firstWorkoutAt
  const days = args.reminder === 'weekly' ? 7 : 14
  const ageDue = since !== null && args.now - Date.parse(since) >= days * 86_400_000
  return args.reminder === 'weekly' ? since === null || ageDue : args.completedWorkoutsCount % 4 === 0 || ageDue
}
