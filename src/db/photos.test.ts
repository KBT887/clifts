import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDate, saveBodyEntry } from './bodyLog'
import { countProgressPhotos, exportBackupJson, importBackupJson, wipeAllData } from './index'
import { addPhoto, deletePhoto, getPhotoImage, listPhotos, longPhotoDate, photoStorageMessage } from './photos'
import { db, TABLE_NAMES } from './schema'

const jpeg = (label: string) => new Blob([`jpeg:${label}`], { type: 'image/jpeg' })
const photo = (date: string, label = date) => ({ date, image: jpeg(`${label}-full`), thumb: jpeg(`${label}-thumb`), width: 1200, height: 1600 })

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})
afterEach(() => vi.restoreAllMocks())

describe('photo store', () => {
  it('adds, lists newest first without the full image, reads the image and deletes', async () => {
    const a = await addPhoto(photo('2026-11-01', 'a'))
    const b = await addPhoto(photo('2026-12-05', 'b'))
    const list = await listPhotos()
    expect(list.map((p) => p.id)).toEqual([b.id, a.id])
    expect(list[0]).not.toHaveProperty('image')
    expect(list[0]).toMatchObject({ date: '2026-12-05', width: 1200, height: 1600, bytes: 'jpeg:b-full'.length })
    expect(await list[0].thumb.text()).toBe('jpeg:b-thumb')
    expect(await (await getPhotoImage(a.id))?.text()).toBe('jpeg:a-full')
    expect(await countProgressPhotos()).toBe(2)
    await deletePhoto(a.id)
    expect((await listPhotos()).map((p) => p.id)).toEqual([b.id])
  })
  it('refuses a future or malformed date', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    await expect(addPhoto(photo(localDate(tomorrow)))).rejects.toThrow('Pick today or an earlier day.')
    await expect(addPhoto(photo('2026-02-30'))).rejects.toThrow('Pick today or an earlier day.')
    await addPhoto(photo(localDate()))
    expect(await db.progressPhotos.count()).toBe(1)
  })
  it('turns a full disk into a plain message and keeps what is stored', async () => {
    await addPhoto(photo('2026-12-01'))
    vi.spyOn(db.progressPhotos, 'add').mockRejectedValueOnce(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))
    await expect(addPhoto(photo('2026-12-02'))).rejects.toThrow('This phone has no room left for the photo. Your other photos and entries are safe.')
    expect((await listPhotos()).map((p) => p.date)).toEqual(['2026-12-01'])
    expect(photoStorageMessage({ name: 'AbortError', inner: { name: 'QuotaExceededError' } })).toMatch(/no room left/)
    expect(photoStorageMessage(new Error('x'))).toMatch(/could not be saved/)
  })
  it('names dates in full using user locale by default and explicit locales when passed', () => {
    const defaultLong = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(2026, 11, 5))
    expect(longPhotoDate('2026-12-05')).toBe(defaultLong)
    expect(longPhotoDate('2026-12-05', 'en-GB')).toBe('5 December 2026')
    expect(longPhotoDate('2026-12-05', 'en-US')).toBe('December 5, 2026')
    expect(longPhotoDate('2026-12-05', 'fr-CA')).toMatch(/5 décembre 2026/i)
  })
})

describe('photos and the backup file', () => {
  it('keeps every other table in the backup and only the photo table out of it', () => {
    // A new table must be added to PRIMARY_KEYS (backed up) or here (deliberately local only).
    const localOnly = ['progressPhotoMeta', 'progressPhotos']
    expect(db.tables.map((t) => t.name).sort()).toEqual([...TABLE_NAMES, ...localOnly].sort())
  })
  it('exports no photo data', async () => {
    await addPhoto(photo('2026-12-01', 'secret'))
    const text = await (await exportBackupJson()).text()
    const parsed = JSON.parse(text)
    expect(Object.keys(parsed.tables).sort()).toEqual([...TABLE_NAMES].sort())
    expect(text).not.toMatch(/progressPhotos|secret|image\/jpeg/)
  })
  it('leaves photos in place on import, even when the file carries a photo table', async () => {
    const blob = await exportBackupJson()
    const kept = await addPhoto(photo('2026-12-01'))
    await importBackupJson(blob)
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])

    const forged = JSON.parse(await blob.text())
    forged.tables.progressPhotos = [{ id: 'x', date: '2026-12-01' }]
    await importBackupJson(new Blob([JSON.stringify(forged)]))
    expect((await listPhotos()).map((p) => p.id)).toEqual([kept.id])
  })
  it('is removed by Delete all data', async () => {
    await addPhoto(photo('2026-12-01'))
    await wipeAllData()
    await db.open()
    expect(await db.progressPhotos.count()).toBe(0)
  })
})

describe('upgrade from version 2', () => {
  it('opens a version 2 database with body log rows on version 3 intact', async () => {
    db.close()
    await Dexie.delete('CLiftsDB')
    const v2 = new Dexie('CLiftsDB')
    v2.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    v2.version(2).stores({ bodyLog: 'id' })
    await v2.open()
    const body = { id: 'b1', kind: 'weight', date: '2026-12-01', value: 80, typedValue: 80, typedUnit: 'kg', createdAt: '2026-12-01T08:00:00.000Z' }
    await v2.table('bodyLog').put(body)
    await v2.table('settings').put({ key: 'unitSystem', value: 'kg' })
    v2.close()

    await db.open()
    expect(db.verno).toBe(5)
    expect(await db.bodyLog.toArray()).toEqual([body])
    expect(await db.settings.get('unitSystem')).toEqual({ key: 'unitSystem', value: 'kg' })
    expect(await db.progressPhotos.count()).toBe(0)
    await addPhoto(photo('2026-12-01'))
    await saveBodyEntry({ kind: 'waist', date: '2026-12-01', typedValue: 80, typedUnit: 'cm' })
    expect(await db.progressPhotos.count()).toBe(1)
    expect(await db.bodyLog.count()).toBe(2)
  })
})
