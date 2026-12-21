import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDraftSet,
  addSessionSlot,
  discardIfUntouched,
  ensureGymProfiles,
  finishActiveSession,
  getActiveGymProfile,
  getActiveSession,
  isUntouchedSession,
  logDraftSet,
  removeDraftSet,
  removeSessionSlot,
  restoreDraftSet,
  saveRoutine,
  seedBuiltInLifts,
  setActiveSlot,
  setDraftSetEffort,
  startActiveSession,
  startEmptySession,
  unlogDraftSet,
  updateDraftSet,
  updateRestTimer,
} from './index'
import { db } from './schema'
import { createMutationQueue } from '../screens/live/mutationQueue'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedBuiltInLifts()
  await ensureGymProfiles()
})

async function startPushDay() {
  const gym = await getActiveGymProfile()
  const routine = await saveRoutine({
    name: 'Push A',
    scheduleDays: [0],
    slots: [
      { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120 },
      { exerciseId: 'dumbbell_lateral_raise', order: 1, targetSets: 2, repMin: 10, repMax: 15, restSeconds: 75 },
    ],
  })
  const session = await startActiveSession({ routine, gym, unit: 'lb' })
  const bench = session.draftSets.filter((s) => s.slotIndex === 0)
  const raise = session.draftSets.filter((s) => s.slotIndex === 1)
  return { gym, session, bench, raise }
}

describe('unlogDraftSet (Undo after logging a set)', () => {
  it('reopens the set, drops its effort rating, refocuses its lift and stops the rest it started', async () => {
    const { bench } = await startPushDay()
    await logDraftSet(bench[0].id)
    await logDraftSet(bench[1].id)
    await logDraftSet(bench[2].id) // lift done: auto-advances to the raises
    await setDraftSetEffort(bench[2].id, 2)
    const before = await getActiveSession()
    expect(before?.activeSlotIndex).toBe(1)
    expect(before?.restTimerEndAt).not.toBeNull()

    const after = await unlogDraftSet(bench[2].id)
    const reopened = after.draftSets.find((s) => s.id === bench[2].id)!
    expect(reopened.completed).toBe(false)
    expect(reopened.completedAt).toBeNull()
    expect('repsLeft' in reopened).toBe(false)
    expect(after.activeSlotIndex).toBe(0)
    expect(after.restTimerEndAt).toBeNull()
    expect(after.restDurationSeconds).toBe(0)
    // Other logged sets are untouched.
    expect(after.draftSets.filter((s) => s.completed).map((s) => s.id)).toEqual([bench[0].id, bench[1].id])
  })

  it('is a no-op on an open set and throws for a missing set', async () => {
    const { bench } = await startPushDay()
    const before = await getActiveSession()
    const after = await unlogDraftSet(bench[0].id)
    expect(after).toEqual(before)
    await expect(unlogDraftSet('set_missing')).rejects.toThrow('That set no longer exists.')
  })

  it('an undone set is not saved when the workout finishes', async () => {
    const { bench } = await startPushDay()
    await logDraftSet(bench[0].id)
    await logDraftSet(bench[1].id)
    await unlogDraftSet(bench[1].id)
    const result = await finishActiveSession('')
    expect(result.loggedCount).toBe(1)
  })
})

describe('removeDraftSet / restoreDraftSet (delete a set, Undo the delete)', () => {
  it('removes an added set and renumbers the lift', async () => {
    await startPushDay()
    const added = await addDraftSet(0)
    const newSet = added.draftSets.filter((s) => s.slotIndex === 0).at(-1)!
    expect(newSet.setOrder).toBe(4)
    const { session, removed, position } = await removeDraftSet(newSet.id)
    expect(removed.id).toBe(newSet.id)
    expect(position).toBe(3)
    expect(session.draftSets.filter((s) => s.slotIndex === 0).map((s) => s.setOrder)).toEqual([1, 2, 3])
    expect(session.edited).toBe(true)
  })

  it('deletes a logged set from the middle, then puts it back in its old place', async () => {
    const { bench } = await startPushDay()
    await logDraftSet(bench[0].id)
    await logDraftSet(bench[1].id)
    const { session, removed, position } = await removeDraftSet(bench[0].id)
    const slot0 = session.draftSets.filter((s) => s.slotIndex === 0)
    expect(slot0.map((s) => [s.id, s.setOrder])).toEqual([
      [bench[1].id, 1],
      [bench[2].id, 2],
    ])

    const restored = await restoreDraftSet(removed, position)
    const back = restored.draftSets.filter((s) => s.slotIndex === 0)
    expect(back.map((s) => [s.id, s.setOrder, s.completed])).toEqual([
      [bench[0].id, 1, true],
      [bench[1].id, 2, true],
      [bench[2].id, 3, false],
    ])
    // Restoring twice never duplicates.
    const again = await restoreDraftSet(removed, position)
    expect(again.draftSets.filter((s) => s.id === bench[0].id)).toHaveLength(1)
  })

  it('keeps at least one set per lift and leaves other lifts alone', async () => {
    const { raise } = await startPushDay()
    await removeDraftSet(raise[0].id)
    await expect(removeDraftSet(raise[1].id)).rejects.toThrow('A lift needs at least one set')
    const cur = await getActiveSession()
    expect(cur?.draftSets.filter((s) => s.slotIndex === 0)).toHaveLength(3)
    await expect(removeDraftSet('set_missing')).rejects.toThrow('That set no longer exists.')
  })

  it('clears the rest timer when the delete leaves nothing to rest for', async () => {
    const { bench, raise } = await startPushDay()
    for (const s of bench) await logDraftSet(s.id)
    await logDraftSet(raise[0].id)
    await updateRestTimer(new Date(Date.now() + 60_000).toISOString(), 60)
    const { session } = await removeDraftSet(raise[1].id)
    expect(session.draftSets.every((s) => s.completed)).toBe(true)
    expect(session.restTimerEndAt).toBeNull()
  })
})

describe('isUntouchedSession (close discards only an unchanged 0-set session)', () => {
  it('a fresh session is untouched; editing a weight, adding a set or a lift marks it edited', async () => {
    const { gym, bench } = await startPushDay()
    expect(isUntouchedSession((await getActiveSession())!)).toBe(true)
    // Switching lifts or starting a rest is not a change to the plan.
    await setActiveSlot(1)
    await updateRestTimer(new Date(Date.now() + 60_000).toISOString(), 60)
    expect(isUntouchedSession((await getActiveSession())!)).toBe(true)

    await updateDraftSet(bench[0].id, { weight: 95 })
    expect(isUntouchedSession((await getActiveSession())!)).toBe(false)

    await db.activeSession.delete('current')
    await startPushDay()
    await addDraftSet(0)
    expect(isUntouchedSession((await getActiveSession())!)).toBe(false)

    await db.activeSession.delete('current')
    await startPushDay()
    await addSessionSlot('barbell_back_squat', gym, 'lb')
    expect(isUntouchedSession((await getActiveSession())!)).toBe(false)
  })

  it('a logged set always keeps the session; an empty quick workout with no lifts is still cleaned up', async () => {
    const { bench } = await startPushDay()
    await logDraftSet(bench[0].id)
    expect(isUntouchedSession((await getActiveSession())!)).toBe(false)

    await db.activeSession.delete('current')
    const gym = await getActiveGymProfile()
    const empty = await startEmptySession({ gym, unit: 'lb' })
    expect(isUntouchedSession(empty)).toBe(true)
    expect(isUntouchedSession({ ...empty, edited: true })).toBe(true)
  })

  it('logging a prefilled set then undoing it still keeps the session on close', async () => {
    const { bench } = await startPushDay()
    expect(bench[0].weight).not.toBeNull()
    await logDraftSet(bench[0].id)
    await unlogDraftSet(bench[0].id)
    const cur = (await getActiveSession())!
    expect(cur.draftSets.some((s) => s.completed)).toBe(false)
    expect(cur.edited).toBe(true)
    expect(isUntouchedSession(cur)).toBe(false)
    expect(await discardIfUntouched()).toBe(false)
    expect(await getActiveSession()).toBeDefined()
  })
})

describe('discardIfUntouched (close cleanup runs after queued writes, from the stored session)', () => {
  it('cleans up a quick workout whose last lift is removed by a write still queued at close', async () => {
    const gym = await getActiveGymProfile()
    await startEmptySession({ gym, unit: 'lb' })
    const withLift = await addSessionSlot('barbell_back_squat', gym, 'lb')
    const squat = withLift.draftSets[0]
    await updateDraftSet(squat.id, { weight: 135 })
    await logDraftSet(squat.id)
    // On screen 1 set is logged when Close is tapped, but the lift's removal is still queued ahead of the check.
    const q = createMutationQueue({ onError: () => {} })
    const gate = new Promise<void>((r) => setTimeout(r, 5))
    void q.run(async () => {
      await gate
      await removeSessionSlot(withLift.slots![0].slotIndex)
    })
    const closed = q.run(() => discardIfUntouched())
    await expect(closed).resolves.toBe(true)
    expect(await getActiveSession()).toBeUndefined()
  })

  it('keeps a session with a logged set, and a fresh untouched one is discarded', async () => {
    const { bench } = await startPushDay()
    await logDraftSet(bench[0].id)
    expect(await discardIfUntouched()).toBe(false)
    await db.activeSession.delete('current')
    await startPushDay()
    expect(await discardIfUntouched()).toBe(true)
    expect(await getActiveSession()).toBeUndefined()
    expect(await discardIfUntouched()).toBe(false)
  })
})
