import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteLoggedSet, deleteSession, getSessionDetail, listLiftSets, listLiftsWithHistory, listSessions, listWorkoutDates, updateLoggedSet } from './history'
import { db, type LoggedSet, type ProgressionState, type Session } from './schema'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const session = (id: string, startedAt: string, source: Session['source'] = 'live'): Session => ({
  id, startedAt, completedAt: startedAt, routineId: null, routineSnapshotName: id, isOffDayFrozen: false, notes: '', source,
})
const lset = (id: string, sessionId: string, exerciseId: string, order: number, completedAt: string): LoggedSet => ({
  id, sessionId, exerciseId, repRangeKey: '8-12', setOrder: order, setType: 'working', weightKg: 100, displayWeight: 220, loggedUnit: 'lb', reps: 8, isOffDayFrozen: false, completedAt,
})

async function seed() {
  await db.sessions.bulkPut([session('a', '2026-01-01T10:00:00Z'), session('b', '2026-01-08T10:00:00Z', 'strong_csv'), session('c', '2026-01-15T10:00:00Z')])
  await db.loggedSets.bulkPut([
    lset('a1', 'a', 'squat', 1, '2026-01-01T10:05:00Z'),
    lset('a2', 'a', 'squat', 2, '2026-01-01T10:10:00Z'),
    lset('b1', 'b', 'bench', 1, '2026-01-08T10:05:00Z'),
    lset('c1', 'c', 'squat', 1, '2026-01-15T10:05:00Z'),
  ])
}

describe('history reads', () => {
  it('lists sessions newest first with set counts, windowed by limit', async () => {
    await seed()
    const { items, total } = await listSessions(2)
    expect(total).toBe(3)
    expect(items.map((i) => [i.session.id, i.setCount])).toEqual([['c', 1], ['b', 1]])
  })
  it('returns a session with its sets in order', async () => {
    await seed()
    expect((await getSessionDetail('a'))?.sets.map((s) => s.id)).toEqual(['a1', 'a2'])
    expect(await getSessionDetail('nope')).toBeUndefined()
  })
  it('lists lifts most recent first, workout dates and per-lift sets', async () => {
    await seed()
    expect(await listLiftsWithHistory()).toEqual(['squat', 'bench'])
    expect(await listWorkoutDates()).toHaveLength(3)
    expect((await listLiftSets('squat')).map((s) => s.id).sort()).toEqual(['a1', 'a2', 'c1'])
  })
  it('stays fast over thousands of sets', async () => {
    const sets: LoggedSet[] = []
    const sessions: Session[] = []
    for (let i = 0; i < 1000; i++) {
      const at = new Date(2022, 0, 1 + i).toISOString()
      sessions.push(session('s' + i, at, 'hevy_csv'))
      for (let j = 0; j < 5; j++) sets.push(lset(`s${i}_${j}`, 's' + i, 'squat', j, at))
    }
    await db.sessions.bulkPut(sessions)
    await db.loggedSets.bulkPut(sets)
    const t = Date.now()
    const { items, total } = await listSessions(30)
    expect(total).toBe(1000)
    expect(items).toHaveLength(30)
    expect(items[0].session.id).toBe('s999')
    expect(Date.now() - t).toBeLessThan(1500)
  })
})

describe('history writes', () => {
  it('edits weight (kg and display together), reps and type', async () => {
    await seed()
    await updateLoggedSet('a1', { weight: { value: 50, unit: 'kg' }, reps: 5, setType: 'failure' })
    expect(await db.loggedSets.get('a1')).toMatchObject({ weightKg: 50, displayWeight: 50, loggedUnit: 'kg', reps: 5, setType: 'failure' })
    await updateLoggedSet('a2', { reps: 9 })
    expect(await db.loggedSets.get('a2')).toMatchObject({ weightKg: 100, displayWeight: 220, reps: 9 })
    await updateLoggedSet('a2', { repsLeft: 0 })
    expect((await db.loggedSets.get('a2'))?.repsLeft).toBe(0)
    await updateLoggedSet('a2', { repsLeft: 2 })
    expect((await db.loggedSets.get('a2'))?.repsLeft).toBe(2)
    await updateLoggedSet('a2', { repsLeft: null })
    expect((await db.loggedSets.get('a2'))?.repsLeft).toBeNull()
    await updateLoggedSet('a2', { repsLeft: 1, setType: 'warmup' })
    expect((await db.loggedSets.get('a2'))?.repsLeft).toBeNull()
    await expect(updateLoggedSet('gone', { reps: 1 })).rejects.toThrow()
  })
  it('deleting the last set deletes the session', async () => {
    await seed()
    await deleteLoggedSet('a1')
    expect(await db.sessions.get('a')).toBeDefined()
    await deleteLoggedSet('a2')
    expect(await db.sessions.get('a')).toBeUndefined()
  })
  it('deletes a session with its sets and leaves progression state alone', async () => {
    await seed()
    const state: ProgressionState = {
      stateKey: 'squat::8-12', exerciseId: 'squat', repRangeKey: '8-12', currentTargetWeightKg: 100, currentTargetDisplayWeight: 220, currentUnit: 'lb',
      consecutiveMissCount: 0, pendingResetConfirm: false, tempRepMaxBonus: 0, lastEvaluatedSessionId: 'a', reasonSummary: '',
    }
    await db.progressionState.put(state)
    await deleteSession('a')
    expect(await db.sessions.get('a')).toBeUndefined()
    expect(await db.loggedSets.where('sessionId').equals('a').count()).toBe(0)
    expect(await db.loggedSets.count()).toBe(2)
    expect(await db.progressionState.get('squat::8-12')).toEqual(state)
  })
})
