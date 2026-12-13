import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { addPhoto, deletePhoto, getPhotoImage, listPhotos, reconcilePhotoMeta } from './photos'
import { db, type LoggedSet, type ProgressPhoto } from './schema'

function makeBlob(label: string): Blob {
  return new Blob([label], { type: 'image/jpeg' })
}

async function resetRawDb(): Promise<void> {
  db.close()
  await Dexie.delete('CLiftsDB')
}

afterEach(async () => {
  await resetRawDb()
  await db.open()
})

describe('Dexie v6 migrations and rollback safety', () => {
  it('upgrades v1 (production v1.0.2) directly to v6 with all indexes, syncOutbox, and zero lost rows', async () => {
    await resetRawDb()
    const legacy = new Dexie('CLiftsDB')
    legacy.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    await legacy.open()
    await legacy.table('settings').put({ key: 'unitSystem', value: 'kg' })
    const setRow: LoggedSet = {
      id: 'set-v1',
      sessionId: 'sess-v1',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '5-8',
      setOrder: 1,
      setType: 'working',
      weightKg: 80,
      displayWeight: 80,
      loggedUnit: 'kg',
      reps: 6,
      isOffDayFrozen: false,
      completedAt: '2026-01-05T18:00:00.000Z',
    }
    await legacy.table('loggedSets').add(setRow)
    legacy.close()

    await db.open()
    expect(db.verno).toBe(6)
    expect(db.loggedSets.schema.idxByName.completedAt).toBeDefined()
    expect(db.bodyLog.schema.idxByName['[kind+date]']).toBeDefined()
    expect(db.progressPhotoMeta.schema.idxByName['[date+createdAt]']).toBeDefined()
    expect(db.syncOutbox.schema.idxByName['[status+nextAttemptAt]']).toBeDefined()
    expect(db.syncOutbox.schema.idxByName.entityId).toBeDefined()
    expect(await db.settings.get('unitSystem')).toEqual({ key: 'unitSystem', value: 'kg' })
    expect(await db.loggedSets.where('completedAt').aboveOrEqual('2026-01-01T00:00:00.000Z').toArray()).toEqual([setRow])
    expect(await db.progressPhotoMeta.count()).toBe(0)
    expect(await db.syncOutbox.count()).toBe(0)
  })

  it('upgrades v3 with 5 photos to v5, backfilling progressPhotoMeta without altering full image blobs', async () => {
    await resetRawDb()
    const legacy = new Dexie('CLiftsDB')
    legacy.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    legacy.version(2).stores({ bodyLog: 'id' })
    legacy.version(3).stores({ progressPhotos: 'id' })
    await legacy.open()

    const seeded: ProgressPhoto[] = Array.from({ length: 5 }, (_, i) => ({
      id: `photo-${i}`,
      date: `2026-0${i + 1}-15`,
      createdAt: `2026-0${i + 1}-15T12:00:00.000Z`,
      image: makeBlob(`full-image-${i}`),
      thumb: makeBlob(`thumb-${i}`),
      width: 1200,
      height: 1600,
      bytes: 12 + i,
    }))
    await legacy.table('progressPhotos').bulkAdd(seeded)
    legacy.close()

    await db.open()
    expect(db.verno).toBe(6)
    const metas = await listPhotos()
    expect(metas.map((m) => m.id)).toEqual(['photo-4', 'photo-3', 'photo-2', 'photo-1', 'photo-0'])
    for (let i = 0; i < 5; i++) {
      const full = await getPhotoImage(`photo-${i}`)
      expect(full).toBeDefined()
      expect(await full!.text()).toBe(`full-image-${i}`)
    }
  })

  it('upgrades v4 to v5 preserving liftNotes and supports rollback + reconcilePhotoMeta self-healing', async () => {
    await resetRawDb()
    const v4 = new Dexie('CLiftsDB')
    v4.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    v4.version(2).stores({ bodyLog: 'id' })
    v4.version(3).stores({ progressPhotos: 'id' })
    v4.version(4).stores({ liftNotes: 'id' })
    await v4.open()
    await v4.table('liftNotes').put({ id: 'barbell_bench_press', note: 'Pin height 4' })
    v4.close()

    await db.open()
    expect(db.verno).toBe(6)
    expect(await db.liftNotes.get('barbell_bench_press')).toEqual({ id: 'barbell_bench_press', note: 'Pin height 4' })
    const saved = await addPhoto({
      date: '2026-12-10',
      image: makeBlob('v5-full'),
      thumb: makeBlob('v5-thumb'),
      width: 800,
      height: 1000,
    })
    db.close()

    // Simulate a rolled-back v4 client opening the v5 database, adding one photo, and deleting the v5 one.
    const rollback = new Dexie('CLiftsDB')
    rollback.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    rollback.version(2).stores({ bodyLog: 'id' })
    rollback.version(3).stores({ progressPhotos: 'id' })
    rollback.version(4).stores({ liftNotes: 'id' })
    await rollback.open()
    const rolledPhoto: ProgressPhoto = {
      id: 'photo-from-rollback',
      date: '2026-12-11',
      createdAt: '2026-12-11T10:00:00.000Z',
      image: makeBlob('rollback-full'),
      thumb: makeBlob('rollback-thumb'),
      width: 800,
      height: 1000,
      bytes: 13,
    }
    await rollback.table('progressPhotos').add(rolledPhoto)
    await rollback.table('progressPhotos').delete(saved.id)
    rollback.close()

    // Reopen on v5: reconcilePhotoMeta restores parity automatically.
    await db.open()
    const stats = await reconcilePhotoMeta()
    expect(stats).toEqual({ added: 1, removed: 1 })
    const listed = await listPhotos()
    expect(listed.map((p) => p.id)).toEqual(['photo-from-rollback'])
    await deletePhoto('photo-from-rollback')
    expect(await listPhotos()).toEqual([])
  })

  it('upgrades v5 (production v2.0.0) cleanly to v6 preserving sessions, sets, photo meta, and initializing syncOutbox + syncState', async () => {
    await resetRawDb()
    const v5 = new Dexie('CLiftsDB')
    v5.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    v5.version(2).stores({ bodyLog: 'id' })
    v5.version(3).stores({ progressPhotos: 'id' })
    v5.version(4).stores({ liftNotes: 'id' })
    v5.version(5).stores({
      loggedSets: 'id, sessionId, completedAt, [exerciseId+completedAt]',
      bodyLog: 'id, date, [kind+date]',
      progressPhotoMeta: 'id, [date+createdAt]',
    })
    await v5.open()
    await v5.table('sessions').add({
      id: 'sess_11111111-1111-4111-8111-111111111111',
      startedAt: '2026-12-12T18:00:00.000Z',
      completedAt: '2026-12-12T18:45:00.000Z',
      routineId: null,
      routineSnapshotName: 'Push Day',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    await v5.table('progressPhotoMeta').add({
      id: 'meta-v5',
      date: '2026-12-12',
      createdAt: '2026-12-12T19:00:00.000Z',
      thumb: makeBlob('thumb'),
      width: 800,
      height: 1000,
      bytes: 123,
    })
    v5.close()

    await db.open()
    expect(db.verno).toBe(6)
    expect(await db.sessions.get('sess_11111111-1111-4111-8111-111111111111')).toMatchObject({
      routineSnapshotName: 'Push Day',
    })
    expect(await db.progressPhotoMeta.get('meta-v5')).toBeDefined()
    expect(await db.syncOutbox.count()).toBe(0)
    expect(await db.syncState.count()).toBe(0)
  })
})
