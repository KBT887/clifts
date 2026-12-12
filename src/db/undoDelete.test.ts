import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSettings, updateSettings } from './index'
import { createCustomLift, seedBuiltInLifts, type CustomLiftInput } from './lifts'
import { saveLiftNote } from './liftNotes'
import { db, type LoggedSet, type Session } from './schema'
import { deleteCustomLiftUndoable, deleteLoggedSetUndoable, deleteSessionUndoable } from './undoDelete'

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
})
