import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  ensureGymProfiles,
  finishActiveSession,
  getActiveGymProfile,
  logDraftSet,
  replaceSessionSlot,
  saveRoutine,
  seedBuiltInLifts,
  startActiveSession,
  updateDraftSet,
} from './index'
import { db, type ActiveSession, type Routine } from './schema'
import { progressionStateKey, STARTER_REASON } from '../lib/progression'
import { makeStoredWeight, type Unit } from '../lib/units'

const SQUAT = 'barbell_back_squat'
const BENCH = 'barbell_bench_press'
// Local times, so day counts are calendar days wherever the tests run.
const day = (m: number, d: number, h = 9) => new Date(2026, m - 1, d, h)
const NOW = day(6, 30, 18)

let routine: Routine
beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedBuiltInLifts()
  await ensureGymProfiles()
  routine = await saveRoutine({
    name: 'Legs and push',
    scheduleDays: [0],
    slots: [
      { exerciseId: SQUAT, order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
      { exerciseId: BENCH, order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
    ],
  })
})

async function seedTarget(exerciseId: string, weight: number, unit: Unit = 'lb', pendingResetConfirm = false) {
  const s = makeStoredWeight(weight, unit)
  await db.progressionState.put({
    stateKey: progressionStateKey(exerciseId, 5, 8), exerciseId, repRangeKey: '5-8',
    currentTargetWeightKg: s.weightKg, currentTargetDisplayWeight: s.displayWeight, currentUnit: unit,
    consecutiveMissCount: pendingResetConfirm ? 2 : 0, pendingResetConfirm, tempRepMaxBonus: 0, lastEvaluatedSessionId: null, reasonSummary: 'target',
  })
}

async function seedWorkout(exerciseId: string, at: Date, weight: number, offDay = false) {
  const id = 'sess_' + crypto.randomUUID()
  const iso = at.toISOString()
  await db.sessions.add({ id, startedAt: iso, completedAt: iso, routineId: null, routineSnapshotName: 'Seed', isOffDayFrozen: offDay, notes: '', source: 'live' })
  await db.loggedSets.add({
    id: 'set_' + crypto.randomUUID(), sessionId: id, exerciseId, repRangeKey: '5-8', setOrder: 1, setType: 'working',
    ...makeStoredWeight(weight, 'lb'), reps: 6, isOffDayFrozen: offDay, completedAt: iso,
  })
}

const start = (at: Date, unit: Unit = 'lb') =>
  getActiveGymProfile().then((gym) => startActiveSession({ routine, gym, unit, nowIso: at.toISOString() }))
const working = (s: ActiveSession, slotIndex: number) => s.draftSets.filter((d) => d.slotIndex === slotIndex && d.setType === 'working')
const firstWeight = (s: ActiveSession, slotIndex: number) => working(s, slotIndex)[0]?.weight

async function logSlot(s: ActiveSession, slotIndex: number, weight: number, reps: number) {
  for (const d of working(s, slotIndex)) {
    await updateDraftSet(d.id, { weight, reps })
    await logDraftSet(d.id)
  }
}

describe('lighter restart after a break, per lift', () => {
  it('lightens only the stale lift in a workout and says why', async () => {
    await seedTarget(SQUAT, 225)
    await seedTarget(BENCH, 135)
    await seedWorkout(SQUAT, day(6, 14), 225) // 16 days
    await seedWorkout(BENCH, day(6, 27), 135) // 3 days
    const s = await start(NOW)
    expect(working(s, 0).map((d) => d.weight)).toEqual([205, 205, 205])
    expect(s.slots?.[0].reasonSummary).toBe('16 days since you last did this lift. Starting 10% lighter today; change it if it feels easy.')
    expect(s.slots?.[0].breakFromWeight).toBe(225)
    // Warm-ups ramp to the lighter weight.
    expect(s.draftSets.filter((d) => d.slotIndex === 0 && d.setType === 'warmup').every((d) => (d.weight ?? 0) < 205)).toBe(true)
    expect(firstWeight(s, 1)).toBe(135)
    expect(s.slots?.[1].reasonSummary).toBe('target')
    expect(s.slots?.[1]).not.toHaveProperty('breakFromWeight')
  })

  it.each([
    [13, 225],
    [14, 205],
    [27, 205],
    [28, 180],
  ])('%i days away starts at %i lb', async (gap, expected) => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, new Date(2026, 5, 30 - gap, 20), 225)
    expect(firstWeight(await start(NOW), 0)).toBe(expected)
  })

  it('counts calendar days across a clock change', async () => {
    // 8 March 2026 springs forward in North America; 1 March 22:00 to 15 March 08:00 is under 14 x 24 hours but 14 days.
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(3, 1, 22), 225)
    expect(firstWeight(await start(day(3, 15, 8)), 0)).toBe(205)
  })

  it('works in kg', async () => {
    await seedTarget(SQUAT, 100, 'kg')
    await seedWorkout(SQUAT, day(5, 20), 100) // 41 days
    const s = await start(NOW, 'kg')
    expect(firstWeight(s, 0)).toBe(80)
    expect(s.slots?.[0].breakFromWeight).toBe(100)
  })

  it('does not count an off-day workout as the last time', async () => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(6, 10), 225) // 20 days
    await seedWorkout(SQUAT, day(6, 28), 185, true) // off day, 2 days ago
    expect(firstWeight(await start(NOW), 0)).toBe(205)
  })

  it('lightens a weight taken from logged history (an old import) the same way, then returns to it', async () => {
    await seedWorkout(SQUAT, day(6, 10), 225) // no saved target, 20 days
    const fresh = await start(day(6, 12, 18)) // 2 days later: the plain history weight
    const fromHistory = firstWeight(fresh, 0)!
    expect(fresh.slots?.[0]).not.toHaveProperty('breakFromWeight')
    await db.activeSession.clear()

    const s = await start(NOW)
    expect(firstWeight(s, 0)).toBe(190)
    expect(fromHistory).toBe(210)
    expect(s.slots?.[0].breakFromWeight).toBe(210)
    expect(s.slots?.[0].reasonSummary).toBe('20 days since you last did this lift. Starting 10% lighter today; change it if it feels easy.')
    await logSlot(s, 0, 190, 8)
    await finishActiveSession('', NOW.toISOString())
    const st = await db.progressionState.get(progressionStateKey(SQUAT, 5, 8))
    expect([st?.currentTargetDisplayWeight, st?.consecutiveMissCount]).toEqual([210, 0])
  })

  it('lets a pending reset win, with no reduction stacked on top', async () => {
    await seedTarget(SQUAT, 225, 'lb', true)
    await seedWorkout(SQUAT, day(6, 1), 225)
    const s = await start(NOW)
    expect(firstWeight(s, 0)).toBe(225)
    expect(s.slots?.[0].pendingResetWeight).toBe(205)
    expect(s.slots?.[0]).not.toHaveProperty('breakFromWeight')
  })

  it('leaves a first-time lift untouched', async () => {
    const s = await start(NOW)
    expect(firstWeight(s, 0)).toBe(45)
    expect(s.slots?.[0].reasonSummary).toBe(STARTER_REASON)
    expect(s.slots?.[0]).not.toHaveProperty('breakFromWeight')
  })

  it('goes back to the old weight after the light day, with no increase, and lightens again after another long gap', async () => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(6, 10), 225)
    const light = await start(NOW)
    await logSlot(light, 0, 205, 8)
    await finishActiveSession('', NOW.toISOString())
    const st = await db.progressionState.get(progressionStateKey(SQUAT, 5, 8))
    expect(st?.currentTargetDisplayWeight).toBe(225)
    expect(st?.consecutiveMissCount).toBe(0)

    const next = await start(day(7, 2, 18))
    expect(firstWeight(next, 0)).toBe(225)
    expect(next.slots?.[0]).not.toHaveProperty('breakFromWeight')
    await db.activeSession.clear()

    const again = await start(day(8, 15, 18)) // 46 days after the light day
    expect(firstWeight(again, 0)).toBe(180)
    expect(again.slots?.[0].breakFromWeight).toBe(225)
  })

  it('treats a workout at the old weight as a normal one', async () => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(6, 10), 225)
    const s = await start(NOW)
    await logSlot(s, 0, 225, 8)
    await finishActiveSession('', NOW.toISOString())
    expect((await db.progressionState.get(progressionStateKey(SQUAT, 5, 8)))?.currentTargetDisplayWeight).toBe(230)
  })

  it('finishes an active session saved without the new field the old way', async () => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(6, 10), 225)
    const s = await start(NOW)
    // As an older build saved it: no breakFromWeight on any slot.
    await db.activeSession.put({ ...s, slots: s.slots?.map(({ breakFromWeight: _drop, ...sl }) => sl) })
    await logSlot(s, 0, 205, 8)
    await finishActiveSession('', NOW.toISOString())
    // Normal rules: top of the range at 205 earns the next step from 205.
    expect((await db.progressionState.get(progressionStateKey(SQUAT, 5, 8)))?.currentTargetDisplayWeight).toBe(215)
  })

  it('lightens a lift swapped in mid-workout when that lift is stale, and drops the old slot\'s mark', async () => {
    await seedTarget(SQUAT, 225)
    await seedWorkout(SQUAT, day(6, 10), 225)
    const s = await start(NOW)
    expect(s.slots?.[0].breakFromWeight).toBe(225)
    const gym = await getActiveGymProfile()
    const swapped = await replaceSessionSlot(0, BENCH, false, gym, 'lb')
    expect(swapped.slots?.[0]).not.toHaveProperty('breakFromWeight') // a first-time lift here

    // Swapping uses today's date; June 2026 is long past by the time this runs.
    const FRONT = 'barbell_front_squat'
    await seedTarget(FRONT, 185)
    await seedWorkout(FRONT, day(6, 1), 185)
    const front = await replaceSessionSlot(0, FRONT, false, gym, 'lb')
    expect([firstWeight(front, 0), front.slots?.[0].breakFromWeight]).toEqual([150, 185])
    expect(front.slots?.[0].reasonSummary).toMatch(/^\d+ days since you last did this lift\. Starting 20% lighter today/)
  })
})
