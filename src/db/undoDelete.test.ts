import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportBackupJson, getSettings, importBackupJson, updateSettings, wipeAllData } from './index'
import { createCustomLift, seedBuiltInLifts, type CustomLiftInput } from './lifts'
import { saveLiftNote } from './liftNotes'
import { assignDay, saveRoutine } from './routines'
import { db, type LoggedSet, type Routine, type Session } from './schema'
import { deleteCustomLiftUndoable, deleteLoggedSetUndoable, deleteRoutineUndoable, deleteSessionUndoable, invalidatePendingUndo } from './undoDelete'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const session = (id: string, startedAt: string): Session => ({
  id, startedAt, completedAt: startedAt, routineId: null, routineSnapshotName: id, isOffDayFrozen: false, notes: 'felt good', source: 'live',
})
const lset = (id: string, sessionId: string, exerciseId: string, order: number): LoggedSet => ({
  id, sessionId, exerciseId, repRangeKey: '8-12', setOrder: order, setType: 'working', weightKg: 100, displayWeight: 220, loggedUnit: 'lb', reps: 8, isOffDayFrozen: false, completedAt: '2026-01-01T10:05:00Z',
})
const customInput = (over: Partial<CustomLiftInput> = {}): CustomLiftInput => ({
  name: 'Landmine press',
  equipment: 'barbell',
  requiredEquipment: ['barbell'],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles: ['shoulders'],
  ...over,
})

async function seed() {
  await db.sessions.bulkPut([session('a', '2026-01-01T10:00:00Z'), session('b', '2026-01-08T10:00:00Z')])
  await db.loggedSets.bulkPut([lset('a1', 'a', 'squat', 1), lset('a2', 'a', 'bench', 2), lset('a3', 'a', 'row', 3), lset('b1', 'b', 'squat', 1)])
}

/** Every row of every table, so "identical" means the whole database. */
async function dump() {
  const out: Record<string, unknown[]> = {}
  for (const t of db.tables) out[t.name] = (await t.toArray()).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
  return out
}

describe('undo after a delete', () => {
  it('restores a deleted set exactly', async () => {
    await seed()
    const before = await dump()
    const u = await deleteLoggedSetUndoable('a2')
    expect(await db.loggedSets.get('a2')).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('restores the last set of a workout together with its emptied session', async () => {
    await seed()
    const before = await dump()
    const u = await deleteLoggedSetUndoable('b1')
    expect(await db.sessions.get('b')).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('keeps an existing session row intact when restoring one of its sets', async () => {
    await seed()
    const u = await deleteLoggedSetUndoable('a2')
    await db.sessions.update('a', { notes: 'updated while set was gone' })
    expect(await u?.undo()).toBe(true)
    expect((await db.sessions.get('a'))?.notes).toBe('updated while set was gone')
    expect(await db.loggedSets.get('a2')).toBeDefined()
  })

  it('restores a workout with sets across several lifts', async () => {
    await seed()
    const before = await dump()
    const u = await deleteSessionUndoable('a')
    expect(await db.loggedSets.where('sessionId').equals('a').count()).toBe(0)
    expect(await db.sessions.get('a')).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('restores a deleted custom lift without a note', async () => {
    const lift = await createCustomLift(customInput())
    const before = await dump()
    const u = await deleteCustomLiftUndoable(lift.id)
    expect(await db.exercises.get(lift.id)).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('restores a deleted custom lift together with its note atomically', async () => {
    const lift = await createCustomLift(customInput({ name: 'Meadows row' }))
    await saveLiftNote(lift.id, 'Use 25 lb plates for extra stretch.')
    const before = await dump()
    const u = await deleteCustomLiftUndoable(lift.id)
    expect(await db.exercises.get(lift.id)).toBeUndefined()
    expect(await db.liftNotes.get(lift.id)).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('cleans and restores a custom lift progression rule atomically on undo', async () => {
    const lift = await createCustomLift(customInput({ name: 'Pendlay row' }))
    await updateSettings({ progressionRules: { [lift.id]: 'hold', barbell_bench_press: 'linear' } })
    const before = await dump()
    const u = await deleteCustomLiftUndoable(lift.id)
    expect(await db.exercises.get(lift.id)).toBeUndefined()
    expect((await getSettings()).progressionRules).toEqual({ barbell_bench_press: 'linear' })
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('does nothing the second time for session or custom lift', async () => {
    await seed()
    const uSession = await deleteSessionUndoable('a')
    expect(await uSession?.undo()).toBe(true)
    const afterSession = await dump()
    expect(await uSession?.undo()).toBe(false)
    expect(await dump()).toEqual(afterSession)

    const lift = await createCustomLift(customInput())
    const uLift = await deleteCustomLiftUndoable(lift.id)
    expect(await uLift?.undo()).toBe(true)
    const afterLift = await dump()
    expect(await uLift?.undo()).toBe(false)
    expect(await dump()).toEqual(afterLift)
  })

  it('refuses once another delete has happened across sets, sessions, and lifts', async () => {
    await seed()
    const lift = await createCustomLift(customInput())
    const first = await deleteLoggedSetUndoable('a1')
    const second = await deleteSessionUndoable('b')
    const third = await deleteCustomLiftUndoable(lift.id)
    const gone = await dump()
    expect(await first?.undo()).toBe(false)
    expect(await second?.undo()).toBe(false)
    expect(await dump()).toEqual(gone)
    expect(await third?.undo()).toBe(true)
    expect(await db.exercises.get(lift.id)).toBeDefined()
  })

  it('returns null and preserves an active undo token when the id is missing', async () => {
    await seed()
    const active = await deleteLoggedSetUndoable('a1')
    const afterDelete = await dump()
    expect(await deleteLoggedSetUndoable('nope')).toBeNull()
    expect(await deleteSessionUndoable('nope')).toBeNull()
    expect(await deleteCustomLiftUndoable('nope')).toBeNull()
    expect(await dump()).toEqual(afterDelete)
    expect(await active?.undo()).toBe(true)
    expect(await db.loggedSets.get('a1')).toBeDefined()
  })

  it('preserves an active undo token when deleting a built-in lift fails', async () => {
    await seed()
    await seedBuiltInLifts()
    const active = await deleteLoggedSetUndoable('a1')
    await expect(deleteCustomLiftUndoable('push_up')).rejects.toThrow(/Built-in/)
    expect(await db.exercises.get('push_up')).toBeDefined()
    expect(await active?.undo()).toBe(true)
    expect(await db.loggedSets.get('a1')).toBeDefined()
  })

  it('preserves an active undo token when deleting a custom lift used in a routine fails', async () => {
    await seed()
    const lift = await createCustomLift(customInput())
    await db.routines.add({
      id: 'r1',
      name: 'Upper A',
      isTemplate: false,
      scheduleDays: [0],
      slots: [{ exerciseId: lift.id, order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 150 }],
    })
    const active = await deleteSessionUndoable('b')
    await expect(deleteCustomLiftUndoable(lift.id)).rejects.toThrow(/Upper A/)
    expect(await db.exercises.get(lift.id)).toBeDefined()
    expect(await active?.undo()).toBe(true)
    expect(await db.sessions.get('b')).toBeDefined()
  })

  it('preserves an active undo token when deleting a custom lift with logged sets fails', async () => {
    await seed()
    const lift = await createCustomLift(customInput())
    await db.loggedSets.add(lset('c1', 'a', lift.id, 4))
    const active = await deleteSessionUndoable('b')
    await expect(deleteCustomLiftUndoable(lift.id)).rejects.toThrow(/Rename it instead/)
    expect(await db.exercises.get(lift.id)).toBeDefined()
    expect(await active?.undo()).toBe(true)
    expect(await db.sessions.get('b')).toBeDefined()
  })

  it('leaves the data as it is when session restore fails', async () => {
    await seed()
    const u = await deleteSessionUndoable('a')
    const gone = await dump()
    const spy = vi.spyOn(db.loggedSets, 'bulkPut').mockRejectedValueOnce(new Error('QuotaExceededError'))
    await expect(u?.undo()).rejects.toThrow()
    spy.mockRestore()
    expect(await dump()).toEqual(gone)
    expect(await u?.undo()).toBe(true) // still undoable after the failure
  })

  it('rolls back lift and note atomically when custom lift restore fails', async () => {
    const lift = await createCustomLift(customInput())
    await saveLiftNote(lift.id, 'Pin 5')
    const before = await dump()
    const u = await deleteCustomLiftUndoable(lift.id)
    const gone = await dump()
    const spy = vi.spyOn(db.liftNotes, 'put').mockRejectedValueOnce(new Error('QuotaExceededError'))
    await expect(u?.undo()).rejects.toThrow()
    spy.mockRestore()
    expect(await dump()).toEqual(gone)
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
  })

  it('guards concurrent undo calls so only one runs', async () => {
    await seed()
    const before = await dump()
    const u = await deleteSessionUndoable('a')
    const results = await Promise.all([u!.undo(), u!.undo()])
    expect(results.sort()).toEqual([false, true])
    expect(await dump()).toEqual(before)
  })

  it('restores a deleted routine including its scheduleDays and slots atomically', async () => {
    await seedBuiltInLifts()
    const saved = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0, 3],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 5, repMax: 8, restSeconds: 180, supersetGroup: 'ss_1' },
        { exerciseId: 'barbell_bent_over_row', order: 1, targetSets: 4, repMin: 6, repMax: 10, restSeconds: 150, supersetGroup: 'ss_1' },
      ],
    })
    const before = await dump()
    const u = await deleteRoutineUndoable(saved.id)
    expect(await db.routines.get(saved.id)).toBeUndefined()
    expect(await u?.undo()).toBe(true)
    expect(await dump()).toEqual(before)
    expect(await u?.undo()).toBe(false)
  })

  it('safely resolves conflicting scheduleDays when restoring a deleted routine', async () => {
    await seedBuiltInLifts()
    const upper = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0, 3],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 120 }],
    })
    const lower = await saveRoutine({
      name: 'Lower A',
      scheduleDays: [1, 4],
      slots: [{ exerciseId: 'barbell_back_squat', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 180 }],
    })

    const u = await deleteRoutineUndoable(upper.id)
    // While Upper A is deleted, user reassigns Monday (0) to Lower A.
    await assignDay(0, lower.id)
    expect((await db.routines.get(lower.id))?.scheduleDays).toEqual([0, 1, 4])

    // Undoing Upper A restores its [0, 3] and cleanly strips 0 from Lower A (one routine per day invariant).
    expect(await u?.undo()).toBe(true)
    expect((await db.routines.get(upper.id))?.scheduleDays).toEqual([0, 3])
    expect((await db.routines.get(lower.id))?.scheduleDays).toEqual([1, 4])
  })

  it('returns null without retiring an active undo token when routine is missing or a template', async () => {
    await seed()
    const tpl: Routine = { id: 'tpl_1', name: 'Template', isTemplate: true, scheduleDays: [0], slots: [] }
    await db.routines.put(tpl)
    const active = await deleteSessionUndoable('b')
    expect(await deleteRoutineUndoable('missing')).toBeNull()
    expect(await deleteRoutineUndoable('tpl_1')).toBeNull()
    expect(await db.routines.get('tpl_1')).toEqual(tpl)
    expect(await active?.undo()).toBe(true)
    expect(await db.sessions.get('b')).toBeDefined()
  })

  it('retires a pending undo after a backup restore so the deleted row cannot come back', async () => {
    await seed()
    const u = await deleteLoggedSetUndoable('a2')
    const backup = await exportBackupJson() // taken after the delete: a2 is not in it
    await importBackupJson(backup)
    const restored = await dump()
    expect(await u?.undo()).toBe(false)
    expect(await db.loggedSets.get('a2')).toBeUndefined()
    expect(await dump()).toEqual(restored)
  })

  it('keeps the pending undo when a damaged backup is rejected', async () => {
    await seed()
    const u = await deleteLoggedSetUndoable('a2')
    const bad = JSON.parse(await (await exportBackupJson()).text())
    bad.tables.loggedSets[0].weightKg = 'abc'
    await expect(importBackupJson(new Blob([JSON.stringify(bad)]))).rejects.toThrow(/damaged/)
    expect(await u?.undo()).toBe(true)
    expect(await db.loggedSets.get('a2')).toBeDefined()
  })

  it('retires a pending undo after wiping all data', async () => {
    await seed()
    const uSet = await deleteLoggedSetUndoable('a2')
    const uSession = await deleteSessionUndoable('b')
    await wipeAllData()
    expect(await uSet?.undo()).toBe(false)
    expect(await uSession?.undo()).toBe(false)
    expect(await db.loggedSets.count()).toBe(0)
    expect(await db.sessions.count()).toBe(0)
  })

  it('retires a pending undo in another tab after a backup restore bumps the undo epoch', async () => {
    await seed()
    // Tab A takes a backup that contains a2, then tab B deletes a2 and holds its Undo.
    const backup = await exportBackupJson()
    const u = await deleteLoggedSetUndoable('a2')
    // Tab A restores the backup: a2 is back and the epoch changes, so tab B's stale Undo must not fire.
    await importBackupJson(backup)
    expect(await db.loggedSets.get('a2')).toBeDefined()
    expect(await u?.undo()).toBe(false)
    expect(await db.loggedSets.get('a2')).toBeDefined()
  })

  it('invalidatePendingUndo retires the latest token directly', async () => {
    await seed()
    const u = await deleteLoggedSetUndoable('a1')
    invalidatePendingUndo()
    expect(await u?.undo()).toBe(false)
    expect(await db.loggedSets.get('a1')).toBeUndefined()
  })

  it('rolls back conflicting day changes atomically when routine restore fails', async () => {
    await seedBuiltInLifts()
    const upper = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 120 }],
    })
    const lower = await saveRoutine({
      name: 'Lower A',
      scheduleDays: [1],
      slots: [{ exerciseId: 'barbell_back_squat', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 180 }],
    })
    const u = await deleteRoutineUndoable(upper.id)
    await assignDay(0, lower.id)
    const gone = await dump()

    const spy = vi.spyOn(db.routines, 'put').mockRejectedValueOnce(new Error('QuotaExceededError'))
    await expect(u?.undo()).rejects.toThrow()
    spy.mockRestore()
    expect(await dump()).toEqual(gone)
    expect(await u?.undo()).toBe(true)
    expect((await db.routines.get(upper.id))?.scheduleDays).toEqual([0])
    expect((await db.routines.get(lower.id))?.scheduleDays).toEqual([1])
  })
})
