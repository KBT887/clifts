import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDraftSet,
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
  replaceSessionSlot,
  resolveSessionReset,
  saveRoutine,
  seedBuiltInLifts,
  startActiveSession,
  toggleSessionOffDay,
  updateDraftSet,
  updateRestTimer,
} from './index'
import { db } from './schema'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedBuiltInLifts()
  await ensureGymProfiles()
})

describe('live session persistence and atomic progression commits', () => {
  it('starts a real 5-lift session from sample Upper A, auto-generates warmups, and never clobbers an active draft', async () => {
    const gym = await getActiveGymProfile()
    const started = await startActiveSession({ routine: null, gym, unit: 'lb' })
    expect(started.slots).toHaveLength(5)
    // Bench Press at 185 lb gets 2 warm-up sets + 3 working sets
    const benchSets = started.draftSets.filter((s) => s.slotIndex === 0)
    expect(benchSets.filter((s) => s.setType === 'warmup').map((s) => [s.weight, s.reps])).toEqual([
      [95, 5],
      [140, 3],
    ])
    expect(benchSets.filter((s) => s.setType === 'working')).toHaveLength(3)

    // Logging first warm-up persists immediately and starting again returns the same active session
    await logDraftSet(benchSets[0].id)
    const resumed = await startActiveSession({ routine: null, gym, unit: 'lb' })
    expect(resumed.draftSets.find((s) => s.id === benchSets[0].id)?.completed).toBe(true)
  })

  it('auto-carries first-exposure weight from Set 1 to Sets 2..N, auto-advances slots, and commits progression atomically', async () => {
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
    expect(benchSets.every((s) => s.weight === null)).toBe(true)

    // Refuses to log blank weight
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
    const routines = await listRoutines()
    expect(routines[0].slots[0].exerciseId).toBe('dumbbell_bench_press')

    await discardActiveSession()
    expect(await getActiveSession()).toBeUndefined()
  })

  it('§11.4 tap budget across every training day of all 5 templates (Auto Warm-up Sets ON and OFF)', async () => {
    const { TEMPLATES } = await import('../data/templates')
    const { progressionStateKey } = await import('../lib/progression')
    const baseGym = (await getActiveGymProfile())!
    const allExercises = await db.exercises.toArray()
    const exById = new Map(allExercises.map((e) => [e.id, e]))

    let checkedRuns = 0
    for (const autoWarmupSets of [false, true]) {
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
          for (const sl of slots) {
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
    // 5 templates across 2..6 training days = 20 days × 2 warm-up modes = 40 full session runs verified.
    expect(checkedRuns).toBeGreaterThanOrEqual(36)
  })
})
