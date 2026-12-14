import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/schema'
import { addPhoto } from '../db/photos'
import { updateSettings } from '../db/settings'
import {
  buildBackupFile,
  DEFAULT_SYNC_PREF,
  deliverBackupFile,
  getLinkedSyncFile,
  inspectLinkedSyncFile,
  isSyncReminderDue,
  linkSyncFile,
  readBackupSyncPref,
  supportsFileSystemSync,
  syncNowToLinkedFile,
  unlinkSyncFile,
  writeBackupSyncPref,
  type SyncFileHandleLike,
  type SyncPermissionState,
} from './backupSync'

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  }
}

function makeFakeHandle(name = 'clifts-backup.zip', initialPerm: SyncPermissionState = 'granted') {
  let storedBlob: Blob = new Blob([])
  let perm: SyncPermissionState = initialPerm
  const handle: SyncFileHandleLike = {
    name,
    getFile: async () => new File([storedBlob], name, { type: name.endsWith('.zip') ? 'application/zip' : 'application/json' }),
    createWritable: async () => ({
      write: async (data: Blob) => {
        storedBlob = data
      },
      close: async () => {},
    }),
    queryPermission: async () => perm,
    requestPermission: async () => {
      perm = 'granted'
      return perm
    },
  }
  return {
    handle,
    getBlob: () => storedBlob,
    setPerm: (p: SyncPermissionState) => {
      perm = p
    },
  }
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', makeMemoryStorage())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  await unlinkSyncFile()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('backupSync preferences & feature detection', () => {
  it('detects File System Access support accurately', () => {
    expect(supportsFileSystemSync({})).toBe(false)
    expect(supportsFileSystemSync({ showSaveFilePicker: () => {} })).toBe(true)
  })

  it('reads defaults and persists updates cleanly', () => {
    expect(readBackupSyncPref()).toEqual(DEFAULT_SYNC_PREF)
    const next = writeBackupSyncPref({ autoSync: true, reminder: 'weekly', includePhotos: false })
    expect(next).toMatchObject({ autoSync: true, reminder: 'weekly', includePhotos: false })
    expect(readBackupSyncPref()).toEqual(next)
  })

  it('evaluates reminder cadence for after_workout, every_4, weekly, and off', () => {
    const now = Date.parse('2026-12-13T12:00:00Z')
    const twoDaysAgo = '2026-12-11T12:00:00Z'
    const eightDaysAgo = '2026-12-05T12:00:00Z'
    const fifteenDaysAgo = '2026-11-28T12:00:00Z'

    expect(isSyncReminderDue({ reminder: 'off', completedWorkoutsCount: 4, lastBackupAt: null, firstWorkoutAt: fifteenDaysAgo, now })).toBe(false)
    expect(isSyncReminderDue({ reminder: 'after_workout', completedWorkoutsCount: 1, lastBackupAt: twoDaysAgo, firstWorkoutAt: twoDaysAgo, now })).toBe(true)
    expect(isSyncReminderDue({ reminder: 'weekly', completedWorkoutsCount: 2, lastBackupAt: twoDaysAgo, firstWorkoutAt: twoDaysAgo, now })).toBe(false)
    expect(isSyncReminderDue({ reminder: 'weekly', completedWorkoutsCount: 2, lastBackupAt: eightDaysAgo, firstWorkoutAt: eightDaysAgo, now })).toBe(true)
    expect(isSyncReminderDue({ reminder: 'every_4', completedWorkoutsCount: 4, lastBackupAt: twoDaysAgo, firstWorkoutAt: twoDaysAgo, now })).toBe(true)
    expect(isSyncReminderDue({ reminder: 'every_4', completedWorkoutsCount: 2, lastBackupAt: fifteenDaysAgo, firstWorkoutAt: fifteenDaysAgo, now })).toBe(true)
    expect(isSyncReminderDue({ reminder: 'every_4', completedWorkoutsCount: 2, lastBackupAt: twoDaysAgo, firstWorkoutAt: twoDaysAgo, now })).toBe(false)
  })
})

describe('File System Access sync lifecycle', () => {
  it('links a synced file, writes a photo-inclusive ZIP, checks permission on background sync, and inspects for pull', async () => {
    await updateSettings({ theme: 'light' })
    await addPhoto({
      date: '2026-12-12',
      image: new Blob(['jpeg-full'], { type: 'image/jpeg' }),
      thumb: new Blob(['jpeg-thumb'], { type: 'image/jpeg' }),
      width: 800,
      height: 1000,
    })

    const fake = makeFakeHandle('clifts-icloud-backup.zip', 'granted')
    const linkRes = await linkSyncFile({
      includePhotos: true,
      win: { showSaveFilePicker: async () => fake.handle },
    })
    expect(linkRes.ok).toBe(true)
    if (linkRes.ok) {
      expect(linkRes.photoCount).toBe(1)
      expect(linkRes.fileName).toBe('clifts-icloud-backup.zip')
      expect(linkRes.bytes).toBeGreaterThan(0)
    }
    expect((await getLinkedSyncFile())?.fileName).toBe('clifts-icloud-backup.zip')
    expect(readBackupSyncPref().autoSync).toBe(true)

    // Simulate browser restart dropping permission to 'prompt'.
    fake.setPerm('prompt')
    const bg = await syncNowToLinkedFile({ requestPermission: false })
    expect(bg).toMatchObject({ ok: false, needsPermission: true, fileName: 'clifts-icloud-backup.zip' })

    // User tap re-grants permission and writes cleanly.
    const fg = await syncNowToLinkedFile({ requestPermission: true })
    expect(fg.ok).toBe(true)

    const inspected = await inspectLinkedSyncFile()
    expect(inspected.fileName).toBe('clifts-icloud-backup.zip')
    expect(inspected.meta).toMatchObject({ format: 'zip', photoCount: 1 })

    await unlinkSyncFile()
    expect(await getLinkedSyncFile()).toBeNull()
    expect(readBackupSyncPref().autoSync).toBe(false)
  })

  it('handles user cancelling the file picker cleanly', async () => {
    const res = await linkSyncFile({
      win: {
        showSaveFilePicker: async () => {
          throw new DOMException('Cancelled', 'AbortError')
        },
      },
    })
    expect(res).toMatchObject({ ok: false, cancelled: true })
  })

  it('builds ZIP or JSON backup files and delivers via Share Sheet or download fallback', async () => {
    const zip = await buildBackupFile(true)
    expect(zip.file.name).toMatch(/^clifts-backup-\d{4}-\d{2}-\d{2}\.zip$/)
    expect(zip.file.type).toBe('application/zip')

    const json = await buildBackupFile(false)
    expect(json.file.name).toMatch(/^clifts-backup-\d{4}-\d{2}-\d{2}\.json$/)
    expect(json.file.type).toBe('application/json')

    const share = vi.fn(async () => {})
    vi.stubGlobal('navigator', { canShare: () => true, share })
    expect(await deliverBackupFile(zip.file)).toBe('shared')
    expect(share).toHaveBeenCalledTimes(1)

    share.mockRejectedValueOnce(new DOMException('Dismissed', 'AbortError'))
    expect(await deliverBackupFile(zip.file)).toBe('cancelled')
  })
})
