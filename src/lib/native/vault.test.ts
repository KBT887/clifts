import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../db/schema'
import {
  VAULT_FILE,
  VAULT_PHOTOS_DIR,
  VAULT_PREV_FILE,
  clearNativeVault,
  createMemoryVaultDriver,
  mirrorVaultNow,
  recoverVaultIfEvicted,
  setVaultDriver,
} from './vault'

async function resetDb(): Promise<void> {
  db.close()
  await db.delete({ disableAutoOpen: false })
  await db.open()
}

describe('iOS WKWebView durability vault', () => {
  beforeEach(async () => {
    await resetDb()
    setVaultDriver(null)
  })

  afterEach(async () => {
    setVaultDriver(null)
    await resetDb()
  })

  it('mirrors all Dexie tables + progress photos atomically and recovers 100% after a simulated WKWebView IndexedDB wipe', async () => {
    const driver = createMemoryVaultDriver()
    setVaultDriver(driver)

    const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9])
    const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7, 0xff, 0xd9])

    await db.settings.bulkPut([
      { key: 'legalAcceptedAt', value: '2026-12-14T10:00:00.000Z' },
      { key: 'completedWorkoutsCount', value: 4 },
      { key: 'firstName', value: 'Kelvin' },
    ])
    await db.routines.put({
      id: 'rt_push',
      name: 'Push Day',
      isTemplate: false,
      scheduleDays: [0, 3],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 150 }],
    })
    await db.sessions.put({
      id: 'sess_1',
      startedAt: '2026-12-14T10:00:00.000Z',
      completedAt: '2026-12-14T10:42:00.000Z',
      routineId: 'rt_push',
      routineSnapshotName: 'Push Day',
      isOffDayFrozen: false,
      notes: 'Smooth bar speed',
      source: 'live',
    })
    await db.loggedSets.put({
      id: 'set_1',
      sessionId: 'sess_1',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      setOrder: 1,
      setType: 'working',
      weightKg: 83.91,
      displayWeight: 185,
      loggedUnit: 'lb',
      reps: 8,
      isOffDayFrozen: false,
      completedAt: '2026-12-14T10:15:00.000Z',
    })
    await db.bodyLog.put({
      id: 'body_1',
      kind: 'weight',
      date: '2026-12-14',
      value: 82.5,
      typedValue: 182,
      typedUnit: 'lb',
      createdAt: '2026-12-14T08:00:00.000Z',
    })
    await db.liftNotes.put({
      id: 'barbell_bench_press',
      note: 'Pinkies on rings',
    })
    await db.progressPhotos.put({
      id: 'photo-1',
      date: '2026-12-14',
      createdAt: '2026-12-14T10:50:00.000Z',
      image: new Blob([photoBytes], { type: 'image/jpeg' }),
      thumb: new Blob([thumbBytes], { type: 'image/jpeg' }),
      width: 1200,
      height: 1600,
      bytes: photoBytes.length,
    })
    await db.progressPhotoMeta.put({
      id: 'photo-1',
      date: '2026-12-14',
      createdAt: '2026-12-14T10:50:00.000Z',
      thumb: new Blob([thumbBytes], { type: 'image/jpeg' }),
      width: 1200,
      height: 1600,
      bytes: photoBytes.length,
    })

    const mirrored = await mirrorVaultNow('workout-finished')
    expect(mirrored.mirrored).toBe(true)
    expect(mirrored.photoCount).toBe(1)
    expect(driver.files.has(VAULT_FILE)).toBe(true)
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/photo-1.jpg`)).toBe(true)
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/photo-1.thumb.jpg`)).toBe(true)

    // When Dexie still holds data, recovery must NEVER overwrite it.
    expect((await recoverVaultIfEvicted()).recovered).toBe(false)

    // Simulate iOS WKWebView low-disk eviction wiping IndexedDB completely.
    await resetDb()
    expect(await db.sessions.count()).toBe(0)
    expect(await db.loggedSets.count()).toBe(0)
    expect(await db.progressPhotos.count()).toBe(0)

    const recovered = await recoverVaultIfEvicted()
    expect(recovered.recovered).toBe(true)
    expect(recovered.source).toBe('primary')
    expect(recovered.photoCount).toBe(1)

    expect((await db.sessions.get('sess_1'))?.notes).toBe('Smooth bar speed')
    expect((await db.loggedSets.get('set_1'))?.displayWeight).toBe(185)
    expect((await db.routines.get('rt_push'))?.name).toBe('Push Day')
    expect((await db.bodyLog.get('body_1'))?.typedValue).toBe(182)
    expect((await db.liftNotes.get('barbell_bench_press'))?.note).toBe('Pinkies on rings')

    const restoredPhoto = await db.progressPhotos.get('photo-1')
    expect(restoredPhoto).toBeDefined()
    expect(new Uint8Array(await restoredPhoto!.image.arrayBuffer())).toEqual(photoBytes)
    expect(await db.progressPhotoMeta.count()).toBe(1)
  })

  it('rejects a corrupted primary vault and falls back cleanly to vault.json.prev', async () => {
    const driver = createMemoryVaultDriver()
    setVaultDriver(driver)

    await db.settings.put({ key: 'legalAcceptedAt', value: '2026-12-14T10:00:00.000Z' })
    await db.sessions.put({
      id: 'sess_prev',
      startedAt: '2026-12-13T10:00:00.000Z',
      completedAt: '2026-12-13T10:30:00.000Z',
      routineId: null,
      routineSnapshotName: 'Upper A',
      isOffDayFrozen: false,
      notes: 'Good session',
      source: 'live',
    })
    await mirrorVaultNow('first')

    // Second mirror promotes first snapshot to vault.json.prev.
    await db.sessions.put({
      id: 'sess_second',
      startedAt: '2026-12-14T10:00:00.000Z',
      completedAt: '2026-12-14T10:30:00.000Z',
      routineId: null,
      routineSnapshotName: 'Lower A',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    await mirrorVaultNow('second')
    expect(driver.files.has(VAULT_PREV_FILE)).toBe(true)

    // Corrupt primary vault.json (tampered checksum / truncated write).
    driver.files.set(VAULT_FILE, driver.files.get(VAULT_FILE)!.replace('Lower A', 'Tampered'))

    await resetDb()
    const recovered = await recoverVaultIfEvicted()
    expect(recovered.recovered).toBe(true)
    expect(recovered.source).toBe('backup')
    expect((await db.sessions.get('sess_prev'))?.routineSnapshotName).toBe('Upper A')
    expect(await db.sessions.get('sess_second')).toBeUndefined()
  })

  it('prunes deleted photos on subsequent mirrors and erases all files on clearNativeVault', async () => {
    const driver = createMemoryVaultDriver()
    setVaultDriver(driver)

    await db.progressPhotos.put({
      id: 'p_keep',
      date: '2026-12-14',
      createdAt: '2026-12-14T09:00:00.000Z',
      image: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
      thumb: new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' }),
      width: 100,
      height: 100,
      bytes: 3,
    })
    await db.progressPhotos.put({
      id: 'p_drop',
      date: '2026-12-14',
      createdAt: '2026-12-14T09:05:00.000Z',
      image: new Blob([new Uint8Array([4, 5, 6])], { type: 'image/jpeg' }),
      thumb: new Blob([new Uint8Array([4, 5])], { type: 'image/jpeg' }),
      width: 100,
      height: 100,
      bytes: 3,
    })

    await mirrorVaultNow('two-photos')
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/p_drop.jpg`)).toBe(true)

    await db.progressPhotos.delete('p_drop')
    await mirrorVaultNow('pruned')
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/p_keep.jpg`)).toBe(true)
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/p_drop.jpg`)).toBe(false)
    expect(driver.files.has(`${VAULT_PHOTOS_DIR}/p_drop.thumb.jpg`)).toBe(false)

    await clearNativeVault()
    expect(driver.files.size).toBe(0)
  })
})
