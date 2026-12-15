import { beforeEach, describe, expect, it } from 'vitest'
import {
  exportBackupJson,
  exportBackupZip,
  getSettings,
  importBackupFile,
  importBackupZip,
  peekBackupMeta,
  updateSettings,
  wipeAllData,
} from './index'
import { SYNC_HANDLE_DB_NAME } from './backup'
import { addPhoto, getPhotoImage, listPhotos } from './photos'
import { db } from './schema'
import { buildZip, openZip } from '../lib/zip'

const jpeg = (label: string) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), `jpeg:${label}`, new Uint8Array([0xff, 0xd9])], { type: 'image/jpeg' })
const photo = (date: string, label = date) => ({ date, image: jpeg(`${label}-full`), thumb: jpeg(`${label}-thumb`), width: 1200, height: 1600 })

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('photo-inclusive ZIP backup', () => {
  it('exports all tables plus compressed photos & thumbs into a standard ZIP and restores them after a wipe', async () => {
    await updateSettings({ theme: 'light', firstName: 'Sam', completedWorkoutsCount: 5 })
    await db.sessions.add({
      id: 's1',
      startedAt: '2026-12-10T10:00:00.000Z',
      completedAt: '2026-12-10T10:45:00.000Z',
      routineId: null,
      routineSnapshotName: 'Upper A',
      isOffDayFrozen: false,
      notes: 'Solid session',
      source: 'live',
    })
    const p1 = await addPhoto(photo('2026-11-01', 'nov'))
    const p2 = await addPhoto(photo('2026-12-10', 'dec'))

    const { blob, photoCount } = await exportBackupZip({ includePhotos: true })
    expect(photoCount).toBe(2)
    expect(blob.type).toBe('application/zip')

    // Inspect ZIP entries directly: backup.json + manifest + 2 full JPEGs + 2 thumbnails.
    const archive = await openZip(blob)
    expect(archive.names).toContain('backup.json')
    expect(archive.names).toContain('photos/manifest.json')
    expect(archive.names.filter((n) => n.startsWith('photos/') && n.endsWith('.jpg'))).toHaveLength(4)

    // Peek summary without mutating DB.
    const meta = await peekBackupMeta(blob)
    expect(meta).toMatchObject({ format: 'zip', sessionsCount: 1, photoCount: 2 })
    expect(meta.exportedAt).toBeTruthy()

    // Clear every table including photos, then auto-detect & restore via importBackupFile.
    await Promise.all(db.tables.map((t) => t.clear()))
    expect(await listPhotos()).toHaveLength(0)

    const result = await importBackupFile(blob)
    expect(result).toEqual({ format: 'zip', photoCount: 2 })
    expect((await getSettings()).theme).toBe('light')
    expect((await getSettings()).firstName).toBe('Sam')
    expect(await db.sessions.count()).toBe(1)

    const restored = await listPhotos()
    expect(restored.map((p) => p.id)).toEqual([p2.id, p1.id])
    expect(restored[0]).toMatchObject({ date: '2026-12-10', width: 1200, height: 1600 })
    expect(await (await getPhotoImage(p1.id))?.text()).toContain('jpeg:nov-full')
    expect(await restored[1].thumb.text()).toContain('jpeg:nov-thumb')
  })

  it('auto-detects legacy JSON backups and preserves existing local photos', async () => {
    await updateSettings({ unitSystem: 'kg' })
    const jsonBlob = await exportBackupJson()
    const kept = await addPhoto(photo('2026-12-01', 'keep'))

    await updateSettings({ unitSystem: 'lb' })
    const meta = await peekBackupMeta(jsonBlob)
    expect(meta).toMatchObject({ format: 'json', photoCount: 0 })

    const res = await importBackupFile(jsonBlob)
    expect(res).toEqual({ format: 'json', photoCount: 0 })
    expect((await getSettings()).unitSystem).toBe('kg')
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])
  })

  it('keeps existing local photos untouched when restoring a data-only ZIP (includePhotos: false)', async () => {
    await updateSettings({ theme: 'light' })
    const { blob, photoCount } = await exportBackupZip({ includePhotos: false })
    expect(photoCount).toBe(0)

    const kept = await addPhoto(photo('2026-12-02', 'local-only'))
    await updateSettings({ theme: 'dark' })
    const res = await importBackupZip(blob)
    expect(res).toEqual({ photoCount: 0 })
    expect((await getSettings()).theme).toBe('light')
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])
  })

  it('rejects damaged ZIP archives cleanly without changing existing data or photos', async () => {
    await updateSettings({ theme: 'light' })
    const kept = await addPhoto(photo('2026-12-01', 'safe'))
    const jsonBytes = new Uint8Array(await (await exportBackupJson()).arrayBuffer())

    // Missing backup.json
    const noJson = await buildZip([{ name: 'other.txt', data: new TextEncoder().encode('hi') }])
    await expect(importBackupZip(noJson)).rejects.toThrow(/backup\.json is missing/)

    // Manifest references a missing JPEG file
    const missingImg = await buildZip([
      { name: 'backup.json', data: jsonBytes },
      {
        name: 'photos/manifest.json',
        data: new TextEncoder().encode(
          JSON.stringify({
            version: 1,
            photos: [{ id: 'p1', date: '2026-12-01', createdAt: '2026-12-01T00:00:00Z', width: 100, height: 100, bytes: 10, file: 'photos/missing.jpg', thumbFile: 'photos/missing.jpg' }],
          }),
        ),
      },
    ])
    await expect(importBackupZip(missingImg)).rejects.toThrow(/image is missing/)

    // Over 250 MB guard
    const huge = { size: 251 * 1024 * 1024, slice: () => new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])]) } as unknown as Blob
    await expect(importBackupZip(huge)).rejects.toThrow(/250 MB/)

    // Existing data and photo remain untouched.
    expect((await getSettings()).theme).toBe('light')
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])
  })

  it('leaves the device lock out of ZIP backups and keeps it across a ZIP restore', async () => {
    await updateSettings({ theme: 'light' })
    await db.settings.bulkPut([
      { key: 'appLockConfig', value: { pinHash: 'device-hash' } },
      { key: 'appLockAttempts', value: { count: 3 } },
    ])
    const { blob } = await exportBackupZip({ includePhotos: false })
    const json = JSON.parse((await (await openZip(blob)).getText('backup.json')) ?? '{}')
    const keys = json.tables.settings.map((r: { key: string }) => r.key)
    expect(keys).toContain('theme')
    expect(keys).not.toContain('appLockConfig')
    expect(keys).not.toContain('appLockAttempts')

    await updateSettings({ theme: 'dark' })
    await db.settings.put({ key: 'appLockAttempts', value: { count: 4 } })
    await importBackupZip(blob)
    expect((await getSettings()).theme).toBe('light')
    expect((await db.settings.get('appLockConfig'))?.value).toEqual({ pinHash: 'device-hash' })
    expect((await db.settings.get('appLockAttempts'))?.value).toEqual({ count: 4 })
  })

  it('rejects a ZIP whose backup.json has invalid rows, leaving data and photos untouched', async () => {
    await updateSettings({ theme: 'light' })
    const kept = await addPhoto(photo('2026-12-01', 'safe'))
    const good = JSON.parse(await (await exportBackupJson()).text())
    good.tables.sessions = [{ id: 's1', startedAt: 'not a date', completedAt: null, routineId: null, routineSnapshotName: '', isOffDayFrozen: false, notes: '', source: 'live' }]
    const zip = await buildZip([{ name: 'backup.json', data: new TextEncoder().encode(JSON.stringify(good)) }])
    await expect(importBackupFile(zip)).rejects.toThrow(/damaged: a row in "sessions" has no valid startedAt/)
    expect((await getSettings()).theme).toBe('light')
    expect(await db.sessions.count()).toBe(0)
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])
  })

  it('wipes auxiliary device sync-handle IndexedDB on wipeAllData', async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(SYNC_HANDLE_DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore('handles', { keyPath: 'id' })
      req.onsuccess = () => {
        const tx = req.result.transaction('handles', 'readwrite')
        tx.objectStore('handles').put({ id: 'backupFile', fileName: 'clifts-backup.zip', linkedAt: '2026-12-13T00:00:00Z' })
        tx.oncomplete = () => {
          req.result.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })

    await wipeAllData()

    const count = await new Promise<number>((resolve) => {
      const req = indexedDB.open(SYNC_HANDLE_DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore('handles', { keyPath: 'id' })
      req.onsuccess = () => {
        const tx = req.result.transaction('handles', 'readonly')
        const c = tx.objectStore('handles').count()
        c.onsuccess = () => {
          req.result.close()
          resolve(c.result)
        }
      }
    })
    expect(count).toBe(0)
  })
})
