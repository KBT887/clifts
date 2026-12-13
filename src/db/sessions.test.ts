import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDraftSet,
  addSessionSlot,
  createCustomLift,
  discardActiveSession,
  ensureGymProfiles,
  finishActiveSession,
  getActiveGymProfile,
  getActiveSession,
  getSettings,
  listExerciseHistory,
  listProgressionStates,
  listRoutines,
  logDraftSet,
  moveSessionSlot,
  removeSessionSlot,
  replaceSessionSlot,
  resolveSessionReset,
  saveRoutine,
  seedBuiltInLifts,
  setDraftSetEffort,
  startActiveSession,
  startEmptySession,
  toggleSessionOffDay,
  updateDraftSet,
  updateRestTimer,
  updateSettings,
} from './index'
import { db } from './schema'
import { STARTER_REASON } from '../lib/progression'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedBuiltInLifts()
  await ensureGymProfiles()
})

describe('live session persistence and atomic progression commits', () => {
  it('starts a real 5-lift session from sample Upper A at light first-time weights, and never clobbers an active draft', async () => {
    const gym = await getActiveGymProfile()
    const started = await startActiveSession({ routine: null, gym, unit: 'lb' })
    expect(started.slots).toHaveLength(5)
    // No history, no profile (= beginner): empty bar, lightest compound dumbbell, light stacks; no made-up history anywhere.
    const firstWeights = [0, 1, 2, 3, 4].map((i) => started.draftSets.find((s) => s.slotIndex === i)?.weight)
    expect(firstWeights).toEqual([45, 10, 20, 10, 10])
    expect(started.slots?.every((sl) => sl.reasonSummary === STARTER_REASON)).toBe(true)
    // Bench Press at the empty bar is under the 95 lb warm-up floor: 3 working sets, no warm-ups
    const benchSets = started.draftSets.filter((s) => s.slotIndex === 0)
    expect(benchSets.map((s) => [s.setType, s.weight])).toEqual([
      ['working', 45],
      ['working', 45],
      ['working', 45],
    ])

    // Logging first warm-up persists immediately and starting again returns the same active session
    await logDraftSet(benchSets[0].id)
    const resumed = await startActiveSession({ routine: null, gym, unit: 'lb' })
    expect(resumed.draftSets.find((s) => s.id === benchSets[0].id)?.completed).toBe(true)
  })

  it('auto-carries a Set 1 weight change to Sets 2..N, auto-advances slots, and commits progression atomically', async () => {
    const gym = await getActiveGymProfile()
    const routine = await saveRoutine({
      name: 'Push A',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120 },
        { exerciseId: 'dumbbell_lateral_raise', order: 1, targetSets: 2, repMin: 10, repMax: 15, restSeconds: 75 },
      ],
    })

    const started = await startActiveSession({ routine, gym, unit: 'lb' })
    const benchSets = started.draftSets.filter((s) => s.slotIndex === 0)
    // First exposure, no onboarding profile (= beginner): every set pre-filled with the empty bar, nothing logged yet.
    expect(benchSets.map((s) => s.weight)).toEqual([45, 45, 45])
    expect(started.draftSets.filter((s) => s.slotIndex === 1).map((s) => s.weight)).toEqual([5, 5])
    expect(started.draftSets.every((s) => !s.completed)).toBe(true)
    expect(started.slots?.[0].reasonSummary).toBe(STARTER_REASON)

    // Still refuses to log a weight the user cleared
    await updateDraftSet(benchSets[0].id, { weight: null })
    await expect(logDraftSet(benchSets[0].id)).rejects.toThrow(/Enter a weight/)

    // Enter 180 lb x 8 on Set 1 -> carries 180 lb to Sets 2 and 3 automatically
    await updateDraftSet(benchSets[0].id, { weight: 180, reps: 8 })
    const after1 = await logDraftSet(benchSets[0].id, 1_000_000)
    expect(after1.draftSets.filter((s) => s.slotIndex === 0).map((s) => s.weight)).toEqual([180, 180, 180])
    expect(after1.restTimerEndAt).toBe(new Date(1_000_000 + 120_000).toISOString())

    // Log Set 2 and Set 3 at 8 reps -> auto-advances to slot 1 (0 extra taps)
    await updateDraftSet(benchSets[1].id, { reps: 8 })
    await logDraftSet(benchSets[1].id, 1_120_000)
    await updateDraftSet(benchSets[2].id, { reps: 8 })
    const after3 = await logDraftSet(benchSets[2].id, 1_240_000)
    expect(after3.activeSlotIndex).toBe(1)

    // Log lateral raises at 15 lb x 15 -> triggers small dumbbell >12% rep bonus (+2)
    const latSets = after3.draftSets.filter((s) => s.slotIndex === 1)
    await updateDraftSet(latSets[0].id, { weight: 15, reps: 15 })
    await logDraftSet(latSets[0].id)
    await updateDraftSet(latSets[1].id, { reps: 15 })
    const afterAll = await logDraftSet(latSets[1].id)
    expect(afterAll.restTimerEndAt).toBeNull() // No timer needed after final set

    // Finish session atomically
    const finished = await finishActiveSession('Felt sharp.')
    expect(finished.loggedCount).toBe(5)
    expect(await getActiveSession()).toBeUndefined()
    expect((await getSettings()).completedWorkoutsCount).toBe(1)

    // Verify progression states saved for next session
    const states = await listProgressionStates()
    const benchState = states.find((s) => s.stateKey === 'barbell_bench_press::6-8')
    const latState = states.find((s) => s.stateKey === 'dumbbell_lateral_raise::10-15')
    expect(benchState?.currentTargetDisplayWeight).toBe(185) // 180 -> +5 lb
    expect(latState?.currentTargetDisplayWeight).toBe(15)
    expect(latState?.tempRepMaxBonus).toBe(2)

    // History returns the completed bench press session
    const history = await listExerciseHistory('barbell_bench_press')
    expect(history).toHaveLength(1)
    expect(history[0].sets).toHaveLength(3)
  })

  it('supports adding sets, toggling off-day freeze, rest timer updates, mid-session Replace (today vs permanent), and user-confirmed reset', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Upper',
      scheduleDays: [1],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 2, repMin: 6, repMax: 8, restSeconds: 120 }],
    })

    // Seed two consecutive misses so a reset confirmation is pending
    for (let i = 0; i < 2; i++) {
      const s = await startActiveSession({ routine, gym, unit: 'lb' })
      for (const ds of s.draftSets) {
        if (ds.setType === 'working') {
          await updateDraftSet(ds.id, { weight: 185, reps: 4 })
          await logDraftSet(ds.id)
        }
      }
      await finishActiveSession()
    }

    // Session 3 surfaces pending -10% reset (165 lb)
    const s3 = await startActiveSession({ routine, gym, unit: 'lb' })
    expect(s3.slots?.[0].pendingResetWeight).toBe(165)

    // Confirm reset -> updates target weight to 165 lb and rebuilds warmups
    const afterReset = await resolveSessionReset(0, true, gym, 'lb')
    expect(afterReset.slots?.[0].pendingResetWeight).toBeNull()
    expect(afterReset.draftSets.filter((d) => d.setType === 'working').every((d) => d.weight === 165)).toBe(true)

    // Add a set, toggle Off day, adjust rest timer
    const afterAdd = await addDraftSet(0)
    expect(afterAdd.draftSets.filter((d) => d.setType === 'working')).toHaveLength(3)
    const afterOff = await toggleSessionOffDay(0)
    expect(afterOff.slots?.[0].isOffDayFrozen).toBe(true)
    const afterTimer = await updateRestTimer(new Date(Date.now() + 90_000).toISOString(), 90)
    expect(afterTimer.restDurationSeconds).toBe(90)

    // Replace lift permanently in routine
    const afterReplace = await replaceSessionSlot(0, 'dumbbell_bench_press', true, gym, 'lb')
    expect(afterReplace.slots?.[0].exerciseId).toBe('dumbbell_bench_press')
    expect(afterReplace.swappedSlots).toEqual([{ slotIndex: 0, fromExerciseId: 'barbell_bench_press', toExerciseId: 'dumbbell_bench_press' }])
    // Replacement has no history: light starter weight (beginner, lightest compound dumbbell 10 lb)
    expect(afterReplace.slots?.[0].reasonSummary).toBe(STARTER_REASON)
    expect(afterReplace.draftSets.filter((d) => d.setType === 'working' && !d.completed).every((d) => d.weight === 10)).toBe(true)
    const routines = await listRoutines()
    expect(routines[0].slots[0].exerciseId).toBe('dumbbell_bench_press')

    await discardActiveSession()
    expect(await getActiveSession()).toBeUndefined()
  })

  it('first exposure follows the "New or coming back" chip; lifts with history keep their progression weight', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Mixed',
      scheduleDays: [2],
      slots: [
        { exerciseId: 'barbell_back_squat', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 180 },
        { exerciseId: 'dumbbell_lateral_raise', order: 1, targetSets: 2, repMin: 10, repMax: 15, restSeconds: 75 },
        { exerciseId: 'cable_triceps_pushdown', order: 2, targetSets: 2, repMin: 10, repMax: 12, restSeconds: 90 },
        { exerciseId: 'assisted_pull_up', order: 3, targetSets: 2, repMin: 6, repMax: 10, restSeconds: 120 },
        { exerciseId: 'push_up', order: 4, targetSets: 2, repMin: 8, repMax: 15, restSeconds: 90 },
      ],
    })
    const working = (sess: Awaited<ReturnType<typeof startActiveSession>>) =>
      [0, 1, 2, 3, 4].map((i) => sess.draftSets.find((d) => d.slotIndex === i && d.setType === 'working')?.weight)
    const profile = { daysPerWeek: 3, focus: 'general', equipment: [] as string[] }

    await updateSettings({ onboardingProfile: { ...profile, tuning: { beginner: true } } })
    const beg = await startActiveSession({ routine, gym, unit: 'lb' })
    expect(working(beg)).toEqual([45, 5, 10, 80, 0])
    await discardActiveSession()

    await updateSettings({ onboardingProfile: profile })
    const exp = await startActiveSession({ routine, gym, unit: 'kg' })
    expect(working(exp)).toEqual([40, 5, 10, 22.5, 0])
    // 40 kg squat is under the 45 kg warm-up floor: no warm-ups, only the prescribed working sets
    expect(exp.draftSets.filter((d) => d.slotIndex === 0).every((d) => d.setType === 'working')).toBe(true)
    await discardActiveSession()

    // History wins: a seeded 135 lb squat target is used as-is, not the starter weight
    await db.progressionState.put({
      stateKey: 'barbell_back_squat::5-8',
      exerciseId: 'barbell_back_squat',
      repRangeKey: '5-8',
      currentTargetWeightKg: 61.23,
      currentTargetDisplayWeight: 135,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Seeded prior exposure.',
    })
    const withHistory = await startActiveSession({ routine, gym, unit: 'lb' })
    expect(working(withHistory)[0]).toBe(135)
    expect(withHistory.slots?.[0].reasonSummary).toBe('Seeded prior exposure.')
    expect(working(withHistory).slice(1)).toEqual([10, 20, 50, 0])

    // A Set 1 weight edit carries to later sets still on the pre-fill (first exposure only); hand-edited sets stay put.
    const slotWeights = (sess: Awaited<ReturnType<typeof startActiveSession>>, i: number) =>
      sess.draftSets.filter((d) => d.slotIndex === i && d.setType === 'working').map((d) => d.weight)
    const lat = withHistory.draftSets.filter((d) => d.slotIndex === 1)
    expect(slotWeights(await updateDraftSet(lat[0].id, { weight: 15 }), 1)).toEqual([15, 15])
    await updateDraftSet(lat[1].id, { weight: 20 })
    expect(slotWeights(await updateDraftSet(lat[0].id, { weight: 10 }), 1)).toEqual([10, 20])
    const squat = withHistory.draftSets.filter((d) => d.slotIndex === 0 && d.setType === 'working')
    expect(slotWeights(await updateDraftSet(squat[0].id, { weight: 140 }), 0)).toEqual([140, 135, 135])
  })

  it('§11.4 tap budget across every training day of all 5 templates (Auto Warm-up Sets ON and OFF, with and without history)', async () => {
    const { TEMPLATES } = await import('../data/templates')
    const { progressionStateKey } = await import('../lib/progression')
    const baseGym = (await getActiveGymProfile())!
    const allExercises = await db.exercises.toArray()
    const exById = new Map(allExercises.map((e) => [e.id, e]))

    let checkedRuns = 0
    for (const [autoWarmupSets, firstExposure] of [[false, false], [true, false], [false, true], [true, true]]) {
      const gym = { ...baseGym, autoWarmupSets }
      for (const tmpl of TEMPLATES) {
        for (const day of tmpl.days) {
          await db.activeSession.clear()
          await db.progressionState.clear()

          // Seed realistic working weights (185 lb compounds / 40 lb accessories) so warm-up ramps activate when enabled.
          const slots = day.slots.map((s, order) => {
            const exerciseId = s.lifts[0]
            return {
              exerciseId,
              order,
              targetSets: s.targetSets,
              repMin: s.repMin,
              repMax: s.repMax,
              restSeconds: s.restSeconds,
            }
          })
          // First exposure seeds nothing: the light starter weight must pre-fill every set, so no weight entry taps.
          for (const sl of firstExposure ? [] : slots) {
            const ex = exById.get(sl.exerciseId)!
            const w = ex.loadMode === 'bodyweight_plus_extra' ? 0 : ex.progressionCategory.includes('compound') ? 185 : 40
            const kg = Math.round((w / 2.20462262) * 100) / 100
            await db.progressionState.put({
              stateKey: progressionStateKey(sl.exerciseId, sl.repMin, sl.repMax),
              exerciseId: sl.exerciseId,
              repRangeKey: `${sl.repMin}-${sl.repMax}`,
              currentTargetWeightKg: kg,
              currentTargetDisplayWeight: w,
              currentUnit: 'lb',
              consecutiveMissCount: 0,
              pendingResetConfirm: false,
              tempRepMaxBonus: 0,
              lastEvaluatedSessionId: null,
              reasonSummary: 'Seeded prior exposure.',
            })
          }

          const routine = {
            id: `tmpl_${tmpl.id}_${day.name}`,
            name: day.name,
            isTemplate: false,
            scheduleDays: [0],
            slots,
          }

          let taps = 0
          // Tap 1: Start workout
          let sess = await startActiveSession({ routine, gym, unit: 'lb' })
          taps += 1
          const setsShown = sess.draftSets.length
          expect(sess.draftSets.every((d) => d.weight !== null && !d.completed)).toBe(true)

          // 1 tap per set shown; verify activeSlotIndex advances with 0 extra taps and rest timer starts with 0 extra taps.
          for (let i = 0; i < setsShown; i++) {
            const nextSet = sess.draftSets.find((d) => !d.completed)
            expect(nextSet).toBeDefined()
            expect(sess.activeSlotIndex).toBe(nextSet!.slotIndex)
            sess = await logDraftSet(nextSet!.id, 1_000_000 + i * 60_000)
            taps += 1
            if (i < setsShown - 1) {
              expect(sess.restTimerEndAt).not.toBeNull()
            } else {
              expect(sess.restTimerEndAt).toBeNull()
            }
          }

          // Final tap: Finish workout
          const finished = await finishActiveSession()
          taps += 1
          expect(finished.loggedCount).toBe(setsShown)
          expect(taps).toBe(setsShown + 2)
          checkedRuns += 1
        }
      }
    }
    // 5 templates across 2..6 training days = 20 days × 2 warm-up modes × (history, first exposure) = 80 full session runs.
    expect(checkedRuns).toBeGreaterThanOrEqual(72)
  })

  it('copies supersetGroup, alternates A1->A2 (no rest) -> A2->A1 (rest) in logDraftSet, and preserves pairing across replaceSessionSlot', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Superset Day',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 2, repMin: 6, repMax: 8, restSeconds: 120, supersetGroup: 'ss_1' },
        { exerciseId: 'cable_seated_row', order: 1, targetSets: 2, repMin: 8, repMax: 12, restSeconds: 90, supersetGroup: 'ss_1' },
        { exerciseId: 'dumbbell_lateral_raise', order: 2, targetSets: 1, repMin: 10, repMax: 15, restSeconds: 60 },
      ],
    })

    let sess = await startActiveSession({ routine, gym, unit: 'lb' })
    expect(sess.slots?.map((s) => s.supersetGroup)).toEqual(['ss_1', 'ss_1', undefined])
    expect(sess.activeSlotIndex).toBe(0)

    // Round 1: log A1 Set 1 -> auto-advances straight to A2 with NO rest timer
    const a1s1 = sess.draftSets.find((s) => s.slotIndex === 0 && !s.completed)!
    sess = await logDraftSet(a1s1.id, 1_000_000)
    expect(sess.activeSlotIndex).toBe(1)
    expect(sess.restTimerEndAt).toBeNull()
    expect(sess.restDurationSeconds).toBe(0)

    // Mid-session swap of A2 preserves supersetGroup on both active session and saved routine
    sess = await replaceSessionSlot(1, 'dumbbell_one_arm_row', true, gym, 'lb')
    expect(sess.slots?.[1].supersetGroup).toBe('ss_1')
    const savedRoutine = (await listRoutines()).find((r) => r.id === routine.id)
    expect(savedRoutine?.slots[1].supersetGroup).toBe('ss_1')

    // Log swapped A2 Set 1 -> starts 90s rest timer and cues A1 as next
    const a2s1 = sess.draftSets.find((s) => s.slotIndex === 1 && !s.completed)!
    sess = await logDraftSet(a2s1.id, 1_060_000)
    expect(sess.activeSlotIndex).toBe(0)
    expect(sess.restTimerEndAt).toBe(new Date(1_060_000 + 90_000).toISOString())

    // Round 2: log A1 Set 2 early while rest timer is still ticking -> clears rest timer and jumps to A2
    const a1s2 = sess.draftSets.find((s) => s.slotIndex === 0 && !s.completed)!
    sess = await logDraftSet(a1s2.id, 1_080_000)
    expect(sess.activeSlotIndex).toBe(1)
    expect(sess.restTimerEndAt).toBeNull()

    // Log A2 Set 2 -> pair finished -> advances to solo slot 2 with rest timer
    const a2s2 = sess.draftSets.find((s) => s.slotIndex === 1 && !s.completed)!
    sess = await logDraftSet(a2s2.id, 1_120_000)
    expect(sess.activeSlotIndex).toBe(2)
    expect(sess.restTimerEndAt).toBe(new Date(1_120_000 + 90_000).toISOString())
  })

  it('starts an adhoc_today routine without touching saved routines and discards cleanly with 0 logged sets', async () => {
    const gym = (await getActiveGymProfile())!
    const saved = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 180 },
        { exerciseId: 'pull_up', order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 150 },
      ],
    })

    const adhoc = {
      id: 'adhoc_today',
      name: 'Upper body',
      isTemplate: false,
      scheduleDays: [],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 2, repMin: 5, repMax: 8, restSeconds: 120 },
        { exerciseId: 'barbell_bent_over_row', order: 1, targetSets: 2, repMin: 6, repMax: 10, restSeconds: 120 },
      ],
    }

    const started = await startActiveSession({ routine: adhoc, gym, unit: 'lb' })
    expect(started.routineId).toBeNull()
    expect(started.routineSnapshotName).toBe('Upper body')
    expect(started.slots?.map((s) => s.exerciseId)).toEqual(['barbell_bench_press', 'barbell_bent_over_row'])

    // Even a swap call with persistToRoutine=true never modifies saved routines.
    await replaceSessionSlot(0, 'dumbbell_bench_press', true, gym, 'lb')
    const afterSwap = await listRoutines()
    expect(afterSwap).toEqual([saved])

    await discardActiveSession()
    expect(await getActiveSession()).toBeUndefined()
  })

  it('applies per-lift progression rules (linear and hold) on finishActiveSession and suppresses reset prompts under hold', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Rule test',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
        { exerciseId: 'barbell_bent_over_row', order: 1, targetSets: 2, repMin: 6, repMax: 10, restSeconds: 120 },
      ],
    })
    await updateSettings({
      progressionRules: {
        barbell_bench_press: 'linear',
        barbell_bent_over_row: 'hold',
      },
    })
    // Seed a pending reset on row to verify Hold steady suppresses stall resets on start too.
    await db.progressionState.put({
      stateKey: 'barbell_bent_over_row::6-10',
      exerciseId: 'barbell_bent_over_row',
      repRangeKey: '6-10',
      currentTargetWeightKg: 61.23,
      currentTargetDisplayWeight: 135,
      currentUnit: 'lb',
      consecutiveMissCount: 2,
      pendingResetConfirm: true,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: 'prev',
      reasonSummary: 'Below 6 reps twice.',
    })

    const started = await startActiveSession({ routine, gym, unit: 'lb' })
    expect(started.slots?.[1].pendingResetWeight).toBeNull()

    // Log bench at repMin (5) across all 3 working sets at 185 lb -> linear increases to 190 lb
    for (const s of started.draftSets.filter((d) => d.slotIndex === 0 && d.setType === 'working')) {
      await updateDraftSet(s.id, { weight: 185, reps: 5 })
      await logDraftSet(s.id)
    }
    // Log row above repMax (12) at 135 lb -> hold keeps 135 lb and clears miss/reset state
    for (const s of started.draftSets.filter((d) => d.slotIndex === 1 && d.setType === 'working')) {
      await updateDraftSet(s.id, { weight: 135, reps: 12 })
      await logDraftSet(s.id)
    }

    await finishActiveSession()
    const states = await listProgressionStates()
    const bench = states.find((s) => s.stateKey === 'barbell_bench_press::5-8')
    const row = states.find((s) => s.stateKey === 'barbell_bent_over_row::6-10')
    expect(bench?.currentTargetDisplayWeight).toBe(190)
    expect(bench?.reasonSummary).toBe('Every-session rule: hit 3×5 @ 185 lb → +5 lb.')
    expect(row?.currentTargetDisplayWeight).toBe(135)
    expect(row?.consecutiveMissCount).toBe(0)
    expect(row?.pendingResetConfirm).toBe(false)
    expect(row?.reasonSummary).toBe('Hold steady: weight stays at 135 lb until you change it.')
  })
})

describe('quick workout and mid-session slot mutations', () => {
  it('starts an empty quick workout, adds a lift, logs sets, and finishes as Quick workout', async () => {
    const gym = (await getActiveGymProfile())!
    const started = await startEmptySession({ gym, unit: 'lb', nowIso: '2026-12-12T10:00:00.000Z' })
    expect(started.routineId).toBeNull()
    expect(started.routineSnapshotName).toBe('Quick workout')
    expect(started.slots).toEqual([])
    expect(started.draftSets).toEqual([])
    expect(started.activeSlotIndex).toBe(0)

    // Calling startEmptySession again resumes the same active empty shell without clobbering startedAt.
    const resumed = await startEmptySession({ gym, unit: 'lb', nowIso: '2026-12-12T10:05:00.000Z' })
    expect(resumed.startedAt).toBe('2026-12-12T10:00:00.000Z')

    const withBench = await addSessionSlot('barbell_bench_press', gym, 'lb')
    expect(withBench.slots).toHaveLength(1)
    expect(withBench.slots?.[0].exerciseId).toBe('barbell_bench_press')
    expect(withBench.slots?.[0].slotIndex).toBe(0)
    expect(withBench.activeSlotIndex).toBe(0)
    expect(withBench.draftSets.filter((s) => s.slotIndex === 0)).toHaveLength(3)

    const set1 = withBench.draftSets[0]
    await logDraftSet(set1.id, Date.parse('2026-12-12T10:06:00.000Z'))
    const finished = await finishActiveSession('Quick pump', '2026-12-12T10:20:00.000Z')
    expect(finished.loggedCount).toBe(1)
    expect(finished.session.routineId).toBeNull()
    expect(finished.session.routineSnapshotName).toBe('Quick workout')
    expect(await getActiveSession()).toBeUndefined()
    expect((await getSettings()).completedWorkoutsCount).toBe(1)
    const saved = await db.sessions.toArray()
    expect(saved).toHaveLength(1)
    expect(saved[0].routineSnapshotName).toBe('Quick workout')
  })

  it('adds a lift mid-workout using seeded progression weight and auto warm-ups', async () => {
    const gym = (await getActiveGymProfile())!
    await db.progressionState.put({
      stateKey: 'barbell_bench_press::5-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '5-8',
      currentTargetWeightKg: 83.91,
      currentTargetDisplayWeight: 185,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Seeded 185 lb bench target.',
    })

    await startEmptySession({ gym, unit: 'lb' })
    const afterFirst = await addSessionSlot('lat_pulldown', gym, 'lb')
    expect(afterFirst.activeSlotIndex).toBe(0)

    const afterBench = await addSessionSlot('barbell_bench_press', gym, 'lb')
    expect(afterBench.slots).toHaveLength(2)
    expect(afterBench.activeSlotIndex).toBe(1)
    expect(afterBench.slots?.[1].reasonSummary).toBe('Seeded 185 lb bench target.')
    const benchSets = afterBench.draftSets.filter((s) => s.slotIndex === 1)
    const warmups = benchSets.filter((s) => s.setType === 'warmup')
    const working = benchSets.filter((s) => s.setType === 'working')
    expect(warmups.length).toBeGreaterThan(0)
    expect(working.map((s) => s.weight)).toEqual([185, 185, 185])
  })

  it('applies break-restart lightening when adding a lift after a long training gap', async () => {
    const gym = (await getActiveGymProfile())!
    const oldDate = '2026-10-01T10:00:00.000Z'
    await db.sessions.add({
      id: 'sess_old',
      startedAt: oldDate,
      completedAt: oldDate,
      routineId: null,
      routineSnapshotName: 'Old',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    await db.loggedSets.add({
      id: 'old_1',
      sessionId: 'sess_old',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '5-8',
      setOrder: 1,
      setType: 'working',
      weightKg: 90.72,
      displayWeight: 200,
      loggedUnit: 'lb',
      reps: 6,
      isOffDayFrozen: false,
      completedAt: oldDate,
    })
    await db.progressionState.put({
      stateKey: 'barbell_bench_press::5-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '5-8',
      currentTargetWeightKg: 90.72,
      currentTargetDisplayWeight: 200,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: 'sess_old',
      reasonSummary: 'Held 200 lb.',
    })

    await startEmptySession({ gym, unit: 'lb', nowIso: '2026-12-12T10:00:00.000Z' })
    const added = await addSessionSlot('barbell_bench_press', gym, 'lb', '2026-12-12T10:00:00.000Z')
    expect(added.slots?.[0].breakFromWeight).toBe(200)
    const working = added.draftSets.filter((s) => s.slotIndex === 0 && s.setType === 'working')
    expect(working[0].weight).toBeLessThan(200)
  })

  it('adds a custom lift mid-workout with its default rep range and rest', async () => {
    const gym = (await getActiveGymProfile())!
    const custom = await createCustomLift({
      name: 'Landmine press',
      equipment: 'barbell',
      requiredEquipment: ['barbell'],
      loadMode: 'external',
      progressionCategory: 'upper_compound',
      primaryMuscles: ['shoulders'],
      secondaryMuscles: ['triceps'],
      defaultRepRange: { min: 8, max: 12 },
      defaultRestSeconds: 90,
    })

    await startEmptySession({ gym, unit: 'lb' })
    const next = await addSessionSlot(custom.id, gym, 'lb')
    expect(next.slots?.[0].exerciseId).toBe(custom.id)
    expect(next.slots?.[0].repMin).toBe(8)
    expect(next.slots?.[0].repMax).toBe(12)
    expect(next.slots?.[0].restSeconds).toBe(90)
    expect(next.draftSets).toHaveLength(3)
  })

  it('removes an unlogged lift mid-workout while re-indexing slots, sets, and swaps', async () => {
    const gym = (await getActiveGymProfile())!
    await startEmptySession({ gym, unit: 'lb' })
    await addSessionSlot('barbell_bench_press', gym, 'lb')
    await addSessionSlot('lat_pulldown', gym, 'lb')
    let sess = await addSessionSlot('dumbbell_lateral_raise', gym, 'lb')

    // Swap slot 2 and log Set 1 on slot 0 so both swappedSlots and logged sets must survive removal of slot 1.
    sess = await replaceSessionSlot(2, 'cable_lateral_raise', false, gym, 'lb')
    const benchSet1 = sess.draftSets.find((s) => s.slotIndex === 0)!
    sess = await logDraftSet(benchSet1.id, 1_000_000)
    expect(sess.restTimerEndAt).not.toBeNull()

    const afterRemove = await removeSessionSlot(1)
    expect(afterRemove.slots?.map((s) => [s.slotIndex, s.exerciseId])).toEqual([
      [0, 'barbell_bench_press'],
      [1, 'cable_lateral_raise'],
    ])
    expect(afterRemove.swappedSlots).toEqual([
      { slotIndex: 1, fromExerciseId: 'dumbbell_lateral_raise', toExerciseId: 'cable_lateral_raise' },
    ])
    expect(afterRemove.draftSets.every((s) => s.slotIndex === 0 || s.slotIndex === 1)).toBe(true)
    expect(afterRemove.draftSets.find((s) => s.id === benchSet1.id)?.completed).toBe(true)
    expect(afterRemove.activeSlotIndex).toBe(0)
    expect(afterRemove.restTimerEndAt).not.toBeNull()
  })

  it('removes a lift with logged sets and clears rest timer when no uncompleted sets remain', async () => {
    const gym = (await getActiveGymProfile())!
    await startEmptySession({ gym, unit: 'lb' })
    await addSessionSlot('barbell_bench_press', gym, 'lb')
    let sess = await addSessionSlot('lat_pulldown', gym, 'lb')

    // Log all 3 sets on slot 0 -> auto-advances to slot 1 with rest timer running.
    for (const s of sess.draftSets.filter((d) => d.slotIndex === 0)) {
      sess = await logDraftSet(s.id, 1_000_000)
    }
    expect(sess.activeSlotIndex).toBe(1)
    expect(sess.restTimerEndAt).not.toBeNull()

    // Remove unlogged slot 1 -> no uncompleted sets remain, so rest timer clears and focus clamps to slot 0.
    const afterRemoveUnlogged = await removeSessionSlot(1)
    expect(afterRemoveUnlogged.slots).toHaveLength(1)
    expect(afterRemoveUnlogged.activeSlotIndex).toBe(0)
    expect(afterRemoveUnlogged.restTimerEndAt).toBeNull()
    expect(afterRemoveUnlogged.restDurationSeconds).toBe(0)

    // Add a new lift, then remove slot 0 (which has 3 logged sets) -> logged sets are removed cleanly.
    await addSessionSlot('dumbbell_lateral_raise', gym, 'lb')
    const afterRemoveLogged = await removeSessionSlot(0)
    expect(afterRemoveLogged.slots?.map((s) => [s.slotIndex, s.exerciseId])).toEqual([
      [0, 'dumbbell_lateral_raise'],
    ])
    expect(afterRemoveLogged.draftSets.every((s) => s.slotIndex === 0 && !s.completed)).toBe(true)
    expect(afterRemoveLogged.activeSlotIndex).toBe(0)
  })

  it('removing the last lift empties slots/sets and clears the rest timer', async () => {
    const gym = (await getActiveGymProfile())!
    await startEmptySession({ gym, unit: 'lb' })
    let sess = await addSessionSlot('barbell_bench_press', gym, 'lb')
    sess = await logDraftSet(sess.draftSets[0].id, 1_000_000)
    expect(sess.restTimerEndAt).not.toBeNull()

    const emptied = await removeSessionSlot(0)
    expect(emptied.slots).toEqual([])
    expect(emptied.draftSets).toEqual([])
    expect(emptied.activeSlotIndex).toBe(0)
    expect(emptied.restTimerEndAt).toBeNull()
    expect(emptied.restDurationSeconds).toBe(0)
  })

  it('reorders lifts while preserving completed sets, re-indexing swaps, and keeping focus on the moved slot', async () => {
    const gym = (await getActiveGymProfile())!
    await startEmptySession({ gym, unit: 'lb' })
    await addSessionSlot('barbell_bench_press', gym, 'lb')
    await addSessionSlot('lat_pulldown', gym, 'lb')
    let sess = await addSessionSlot('dumbbell_lateral_raise', gym, 'lb')

    // Swap slot 2 and log Set 1 on slot 1 (Lat pulldown).
    sess = await replaceSessionSlot(2, 'cable_lateral_raise', false, gym, 'lb')
    const latSet1 = sess.draftSets.find((s) => s.slotIndex === 1)!
    await updateDraftSet(latSet1.id, { weight: 120, reps: 10 })
    sess = await logDraftSet(latSet1.id, 2_000_000)

    // Move slot 2 up to slot 1 -> [Bench (0), Cable lateral raise (1), Lat pulldown (2)].
    const moved = await moveSessionSlot(2, 1)
    expect(moved.slots?.map((s) => [s.slotIndex, s.exerciseId])).toEqual([
      [0, 'barbell_bench_press'],
      [1, 'cable_lateral_raise'],
      [2, 'lat_pulldown'],
    ])
    expect(moved.activeSlotIndex).toBe(1)
    expect(moved.swappedSlots).toEqual([
      { slotIndex: 1, fromExerciseId: 'dumbbell_lateral_raise', toExerciseId: 'cable_lateral_raise' },
    ])
    const keptLatSet = moved.draftSets.find((s) => s.id === latSet1.id)
    expect(keptLatSet?.slotIndex).toBe(2)
    expect(keptLatSet?.completed).toBe(true)
    expect(keptLatSet?.weight).toBe(120)
    expect(keptLatSet?.reps).toBe(10)
  })

  it('clears orphaned superset tags on remove and reorder while preserving intact pairs', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Two Pairs',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 2, repMin: 6, repMax: 8, restSeconds: 120, supersetGroup: 'ss_1' },
        { exerciseId: 'cable_seated_row', order: 1, targetSets: 2, repMin: 8, repMax: 12, restSeconds: 90, supersetGroup: 'ss_1' },
        { exerciseId: 'dumbbell_lateral_raise', order: 2, targetSets: 2, repMin: 10, repMax: 15, restSeconds: 60, supersetGroup: 'ss_2' },
        { exerciseId: 'cable_triceps_pushdown', order: 3, targetSets: 2, repMin: 10, repMax: 15, restSeconds: 60, supersetGroup: 'ss_2' },
      ],
    })

    // Removing A1 (slot 0) clears orphaned A2's tag while keeping pair B (ss_2) intact at slots 1 & 2.
    await startActiveSession({ routine, gym, unit: 'lb' })
    const afterRemove = await removeSessionSlot(0)
    expect(afterRemove.slots?.map((s) => [s.slotIndex, s.exerciseId, s.supersetGroup])).toEqual([
      [0, 'cable_seated_row', undefined],
      [1, 'dumbbell_lateral_raise', 'ss_2'],
      [2, 'cable_triceps_pushdown', 'ss_2'],
    ])
    await discardActiveSession()

    // Reordering A2 (slot 1) past B1 (slot 2) splits both pairs -> cleanSupersets clears all tags.
    await startActiveSession({ routine, gym, unit: 'lb' })
    const afterMove = await moveSessionSlot(1, 2)
    expect(afterMove.slots?.map((s) => [s.slotIndex, s.exerciseId, s.supersetGroup])).toEqual([
      [0, 'barbell_bench_press', undefined],
      [1, 'dumbbell_lateral_raise', undefined],
      [2, 'cable_seated_row', undefined],
      [3, 'cable_triceps_pushdown', undefined],
    ])
  })

  it('discards or finishes a 0-set quick workout cleanly with no saved history', async () => {
    const gym = (await getActiveGymProfile())!
    await startEmptySession({ gym, unit: 'lb' })
    await discardActiveSession()
    expect(await getActiveSession()).toBeUndefined()
    expect(await db.sessions.count()).toBe(0)
    expect((await getSettings()).completedWorkoutsCount).toBe(0)

    await startEmptySession({ gym, unit: 'lb' })
    const finished = await finishActiveSession()
    expect(finished.loggedCount).toBe(0)
    expect(await getActiveSession()).toBeUndefined()
    expect(await db.sessions.count()).toBe(0)
    expect((await getSettings()).completedWorkoutsCount).toBe(0)
  })

  it('persists optional repsLeft on completed working sets, ignores warm-ups, and feeds progression on finish', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Bench Day',
      scheduleDays: [0],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 2, repMin: 6, repMax: 8, restSeconds: 120 }],
    })
    // Seed 180 lb target so warm-ups are generated
    await db.progressionState.put({
      stateKey: 'barbell_bench_press::6-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      currentTargetWeightKg: 81.65,
      currentTargetDisplayWeight: 180,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Seeded.',
    })

    // No active session -> undefined
    expect(await setDraftSetEffort('missing', 1)).toBeUndefined()

    const started = await startActiveSession({ routine, gym, unit: 'lb' })
    const warmups = started.draftSets.filter((s) => s.setType === 'warmup')
    const working = started.draftSets.filter((s) => s.setType === 'working')
    expect(warmups.length).toBeGreaterThan(0)
    expect(working).toHaveLength(2)

    // Warm-up sets ignore effort ratings even after completion
    await logDraftSet(warmups[0].id)
    const afterWarmupRate = await setDraftSetEffort(warmups[0].id, 2)
    expect(afterWarmupRate?.draftSets.find((s) => s.id === warmups[0].id)?.repsLeft).toBeUndefined()

    // Uncompleted working set ignores effort ratings
    const beforeLog = await setDraftSetEffort(working[0].id, 1)
    expect(beforeLog?.draftSets.find((s) => s.id === working[0].id)?.repsLeft).toBeUndefined()

    // Log both working sets at 8 reps; rate Set 1 as 2 -> clear -> 2, and Set 2 as 0
    await updateDraftSet(working[0].id, { reps: 8 })
    await logDraftSet(working[0].id)
    const rated1 = await setDraftSetEffort(working[0].id, 2)
    expect(rated1?.draftSets.find((s) => s.id === working[0].id)?.repsLeft).toBe(2)
    const cleared1 = await setDraftSetEffort(working[0].id, null)
    expect(cleared1?.draftSets.find((s) => s.id === working[0].id)?.repsLeft).toBeNull()
    await setDraftSetEffort(working[0].id, 2)

    await updateDraftSet(working[1].id, { reps: 8 })
    await logDraftSet(working[1].id)
    await setDraftSetEffort(working[1].id, 0)

    const finished = await finishActiveSession()
    const history = await listExerciseHistory('barbell_bench_press')
    expect(history).toHaveLength(1)
    const savedWorking = history[0].sets.filter((s) => s.setType === 'working')
    expect(savedWorking.map((s) => s.repsLeft)).toEqual([2, 0])

    // Last working set had 0 reps left -> progression holds at 180 lb
    const benchState = finished.updatedStates.find((s) => s.stateKey === 'barbell_bench_press::6-8')
    expect(benchState?.currentTargetDisplayWeight).toBe(180)
    expect(benchState?.reasonSummary).toBe('You hit the reps with 0 reps left — staying at 180 lb until it feels steadier.')
  })

  it('easy week trims working sets, lightens external weights (~85% gym-rounded) and holds, skips break double-reduction, and freezes progression on finish', async () => {
    const gym = (await getActiveGymProfile())!
    const routine = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 120 },
        { exerciseId: 'dumbbell_incline_bench_press', order: 1, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 90 },
        { exerciseId: 'forearm_plank', order: 2, targetSets: 3, repMin: 45, repMax: 60, restSeconds: 60 },
      ],
    })

    // Seed saved ProgressionState for bench (200 lb, 1 consecutive miss) and incline DB (50 lb, 0 misses),
    // plus a 16-day-old session so breakRestart (10%) would also trigger if not skipped.
    const oldDate = '2026-04-10T10:00:00.000Z'
    await db.sessions.add({
      id: 'sess-prev',
      startedAt: oldDate,
      completedAt: oldDate,
      routineId: routine.id,
      routineSnapshotName: 'Upper A',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    await db.loggedSets.add({
      id: 'ls-prev-1',
      sessionId: 'sess-prev',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      setOrder: 1,
      setType: 'working',
      weightKg: 90.72,
      displayWeight: 200,
      loggedUnit: 'lb',
      reps: 5,
      isOffDayFrozen: false,
      completedAt: oldDate,
    })
    const benchStateBefore = {
      stateKey: 'barbell_bench_press::6-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      currentTargetWeightKg: 90.72,
      currentTargetDisplayWeight: 200,
      currentUnit: 'lb' as const,
      consecutiveMissCount: 1,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: 'sess-prev',
      reasonSummary: 'Got 5, 5, 5, 5 at 200 lb. Hold weight and aim for 6 reps across all sets.',
    }
    const dbStateBefore = {
      stateKey: 'dumbbell_incline_bench_press::8-12',
      exerciseId: 'dumbbell_incline_bench_press',
      repRangeKey: '8-12',
      currentTargetWeightKg: 22.68,
      currentTargetDisplayWeight: 50,
      currentUnit: 'lb' as const,
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: 'sess-prev',
      reasonSummary: 'Got 10, 10, 10 at 50 lb ea.',
    }
    await db.progressionState.bulkPut([benchStateBefore, dbStateBefore])

    // Activate 4-week block starting 2026-04-06 -> 2026-04-27 is Week 4 (planned easy week).
    await updateSettings({
      trainingBlock: { lengthWeeks: 4, startWeekIso: '2026-04-06' },
    })

    // Empty Quick workout ignores trainingBlock unless explicitly passed.
    const quick = await startEmptySession({ gym, unit: 'lb', nowIso: '2026-04-27T12:00:00.000Z' })
    expect(quick.isEasyWeek).toBeUndefined()
    await discardActiveSession()

    // Planned routine on Week 4 starts as an easy week.
    const started = await startActiveSession({ routine, gym, unit: 'lb', nowIso: '2026-04-27T12:00:00.000Z' })
    expect(started.isEasyWeek).toBe(true)
    expect(started.slots?.every((sl) => sl.isEasyWeek === true)).toBe(true)
    expect(started.slots?.every((sl) => sl.reasonSummary === 'Planned easy week — lighter load, targets stay saved.')).toBe(true)

    // Bench: 4 -> 3 working sets, 200 lb -> 170 lb (85%, NOT double-reduced from 180 lb break restart), warmups generated since 170 >= 95.
    const benchWorking = started.draftSets.filter((s) => s.slotIndex === 0 && s.setType === 'working')
    expect(benchWorking).toHaveLength(3)
    expect(benchWorking.every((s) => s.weight === 170)).toBe(true)
    expect(started.draftSets.filter((s) => s.slotIndex === 0 && s.setType === 'warmup').length).toBeGreaterThan(0)

    // Incline DB: 3 -> 2 working sets, 50 lb -> 40 lb (~85% rounded to rack).
    const dbWorking = started.draftSets.filter((s) => s.slotIndex === 1 && s.setType === 'working')
    expect(dbWorking).toHaveLength(2)
    expect(dbWorking.every((s) => s.weight === 40)).toBe(true)

    // Plank (timed): 3 -> 2 working sets, 45s -> 35s (~80% rounded to 5s), weight 0 (BW).
    const plankWorking = started.draftSets.filter((s) => s.slotIndex === 2 && s.setType === 'working')
    expect(plankWorking).toHaveLength(2)
    expect(plankWorking.every((s) => s.weight === 0 && s.reps === 35)).toBe(true)

    // Log low reps (which would normally trigger a 2nd consecutive miss + -10% reset prompt!) and finish.
    await updateDraftSet(benchWorking[0].id, { reps: 3 })
    await logDraftSet(benchWorking[0].id)
    await logDraftSet(dbWorking[0].id)
    await logDraftSet(plankWorking[0].id)

    const finished = await finishActiveSession('Felt fresh', '2026-04-27T12:40:00.000Z')
    expect(finished.session.isEasyWeek).toBe(true)
    expect(finished.updatedStates).toEqual([])
    const savedSession = await db.sessions.get(finished.session.id)
    expect(savedSession?.isEasyWeek).toBe(true)

    // CRITICAL: progressionState is completely untouched (weight, consecutiveMissCount, pendingResetConfirm, reasonSummary all intact!).
    expect(await db.progressionState.get('barbell_bench_press::6-8')).toEqual(benchStateBefore)
    expect(await db.progressionState.get('dumbbell_incline_bench_press::8-12')).toEqual(dbStateBefore)
    expect(await db.progressionState.get('forearm_plank::45-60')).toBeUndefined()

    // Next week (Block 2 Week 1, 2026-05-04) resumes at full 4 sets and full 200 lb saved target!
    const nextBlock = await startActiveSession({ routine, gym, unit: 'lb', nowIso: '2026-05-04T12:00:00.000Z' })
    expect(nextBlock.isEasyWeek).toBeUndefined()
    const nextBench = nextBlock.draftSets.filter((s) => s.slotIndex === 0 && s.setType === 'working')
    expect(nextBench).toHaveLength(4)
    expect(nextBench.every((s) => s.weight === 200)).toBe(true)
  })
})
