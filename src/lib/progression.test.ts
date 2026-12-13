import { describe, expect, it } from 'vitest'
import type { Exercise, GymProfile, LoggedSet, ProgressionState } from '../db/schema'
import {
  applyResetConfirm,
  computeResetWeight,
  dismissResetConfirm,
  evaluateProgression,
  generateWarmups,
  HISTORY_REASON,
  isStarterBeginner,
  nextDumbbellWeight,
  nextProgressionWeight,
  progressionStateKey,
  repRangeKey,
  roundToGymWeight,
  STARTER_REASON,
  starterWeight,
  stepWeight,
  weightFromHistory,
  weightStepHint,
} from './progression'
import { makeStoredWeight, type Unit } from './units'

const GYM: GymProfile = {
  id: 'gym_commercial',
  name: 'Commercial Gym',
  equipmentIds: ['barbell', 'dumbbells', 'squat_rack', 'flat_bench', 'cable_station', 'assisted_machine', 'pull_up_bar'],
  barWeightLb: 45,
  barWeightKg: 20,
  platesLb: [45, 35, 25, 10, 5, 2.5],
  platesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
  dumbbellWeightsLb: Array.from({ length: 20 }, (_, i) => (i + 1) * 5),
  dumbbellWeightsKg: Array.from({ length: 20 }, (_, i) => (i + 1) * 2.5),
  autoWarmupSets: true,
}

const BARBELL_SQUAT: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'barbell_back_squat',
  equipment: 'barbell',
  loadMode: 'external',
  progressionCategory: 'lower_compound',
}

const BARBELL_BENCH: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'barbell_bench_press',
  equipment: 'barbell',
  loadMode: 'external',
  progressionCategory: 'upper_compound',
}

const DB_LATERAL: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'dumbbell_lateral_raise',
  equipment: 'dumbbell',
  loadMode: 'external',
  progressionCategory: 'isolation',
}

const DB_PRESS: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'dumbbell_bench_press',
  equipment: 'dumbbell',
  loadMode: 'external',
  progressionCategory: 'upper_compound',
}

const PULL_UP: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'pull_up',
  equipment: 'bodyweight',
  loadMode: 'bodyweight_plus_extra',
  progressionCategory: 'upper_compound',
}

const ASSISTED_PULL_UP: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'assisted_pull_up',
  equipment: 'machine',
  loadMode: 'assisted',
  progressionCategory: 'upper_compound',
}

const CABLE_CURL: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory'> = {
  id: 'cable_curl',
  equipment: 'cable',
  loadMode: 'external',
  progressionCategory: 'isolation',
}

function makeSet(
  weight: number,
  reps: number,
  unit: Unit = 'lb',
  setType: LoggedSet['setType'] = 'working',
  isOffDayFrozen = false,
  repsLeft?: number | null,
): Pick<LoggedSet, 'setType' | 'weightKg' | 'displayWeight' | 'loggedUnit' | 'reps' | 'isOffDayFrozen' | 'repsLeft'> {
  return { ...makeStoredWeight(weight, unit), reps, setType, isOffDayFrozen, ...(repsLeft !== undefined ? { repsLeft } : {}) }
}

function seedState(
  exerciseId: string,
  repMin: number,
  repMax: number,
  weight: number,
  unit: Unit = 'lb',
  overrides: Partial<ProgressionState> = {},
): ProgressionState {
  const stored = makeStoredWeight(weight, unit)
  return {
    stateKey: progressionStateKey(exerciseId, repMin, repMax),
    exerciseId,
    repRangeKey: repRangeKey(repMin, repMax),
    currentTargetWeightKg: stored.weightKg,
    currentTargetDisplayWeight: stored.displayWeight,
    currentUnit: stored.loggedUnit,
    consecutiveMissCount: 0,
    pendingResetConfirm: false,
    tempRepMaxBonus: 0,
    lastEvaluatedSessionId: 'sess_prev',
    reasonSummary: 'Previous session.',
    ...overrides,
  }
}

describe('progression keys and rounding', () => {
  it('separates progression keys by exercise and rep range (heavy vs volume)', () => {
    expect(progressionStateKey('barbell_bench_press', 5, 8)).toBe('barbell_bench_press::5-8')
    expect(progressionStateKey('barbell_bench_press', 8, 12)).toBe('barbell_bench_press::8-12')
    expect(progressionStateKey('barbell_bench_press', 5, 8)).not.toBe(progressionStateKey('barbell_bench_press', 8, 12))
  })

  it('rounds barbell weights to loadable plate totals and never below the bar', () => {
    expect(roundToGymWeight(30, BARBELL_BENCH, GYM, 'lb')).toBe(45)
    expect(roundToGymWeight(182, BARBELL_BENCH, GYM, 'lb', 'nearest')).toBe(180)
    expect(roundToGymWeight(182, BARBELL_BENCH, GYM, 'lb', 'up')).toBe(185)
    expect(roundToGymWeight(182, BARBELL_BENCH, GYM, 'lb', 'down')).toBe(180)
  })

  it('adapts barbell steps when a gym lacks 2.5 lb plates (10 lb minimum jump)', () => {
    const noSmallPlates: GymProfile = { ...GYM, platesLb: [45, 35, 25, 10, 5] }
    expect(nextProgressionWeight(185, BARBELL_BENCH, noSmallPlates, 'lb')).toBe(195)
    expect(stepWeight(185, 1, BARBELL_BENCH, noSmallPlates, 'lb')).toBe(195)
    expect(stepWeight(185, -1, BARBELL_BENCH, noSmallPlates, 'lb')).toBe(175)
  })

  it('steps and rounds dumbbells strictly to the active gym rack', () => {
    const sparseRack: GymProfile = { ...GYM, dumbbellWeightsLb: [10, 15, 22.5, 30] }
    expect(roundToGymWeight(18, DB_PRESS, sparseRack, 'lb', 'nearest')).toBe(15)
    expect(roundToGymWeight(18, DB_PRESS, sparseRack, 'lb', 'up')).toBe(22.5)
    expect(nextDumbbellWeight(15, sparseRack, 'lb')).toBe(22.5)
    expect(stepWeight(15, 1, DB_PRESS, sparseRack, 'lb')).toBe(22.5)
    expect(stepWeight(22.5, -1, DB_PRESS, sparseRack, 'lb')).toBe(15)
  })

  it('handles stepper defaults when weight is blank on first exposure', () => {
    expect(stepWeight(null, 1, BARBELL_BENCH, GYM, 'lb')).toBe(45)
    expect(stepWeight(null, 1, DB_PRESS, GYM, 'lb')).toBe(5)
    expect(stepWeight(null, 1, PULL_UP, GYM, 'lb')).toBe(0)
    expect(stepWeight(null, 1, CABLE_CURL, GYM, 'lb')).toBe(2.5)
  })

  it('formats honest unit/step hints per equipment kind', () => {
    expect(weightStepHint(DB_PRESS, GYM, 'lb')).toContain('per hand')
    expect(weightStepHint(PULL_UP, GYM, 'lb')).toContain('0 = BW')
    expect(weightStepHint(ASSISTED_PULL_UP, GYM, 'lb')).toContain('assistance')
    expect(weightStepHint(BARBELL_BENCH, GYM, 'lb')).toBe('lb, 5 lb steps')
  })
})

describe('evaluateProgression — set filtering and hit-top increases', () => {
  it('returns prevState unchanged when only warm-up and drop sets were logged', () => {
    const prev = seedState(BARBELL_BENCH.id, 6, 8, 180)
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: prev,
      loggedSets: [makeSet(95, 5, 'lb', 'warmup'), makeSet(135, 3, 'lb', 'warmup'), makeSet(135, 12, 'lb', 'drop')],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('no_sets')
    expect(res.nextState).toBe(prev)
  })

  it('excludes warm-up and drop sets from miss detection while counting failure sets', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 180),
      loggedSets: [
        makeSet(95, 5, 'lb', 'warmup'),
        makeSet(135, 3, 'lb', 'warmup'), // < repMin, must be ignored!
        makeSet(180, 8, 'lb', 'working'),
        makeSet(180, 8, 'lb', 'working'),
        makeSet(180, 8, 'lb', 'failure'),
        makeSet(135, 4, 'lb', 'drop'), // < repMin, must be ignored!
      ],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
  })

  it('adds +10 lb on barbell lower compounds below 225 lb and +5 lb at/above 225 lb', () => {
    const light = evaluateProgression({
      exercise: BARBELL_SQUAT,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_SQUAT.id, 5, 8, 185),
      loggedSets: [makeSet(185, 8), makeSet(185, 8), makeSet(185, 8)],
      isOffDayFrozen: false,
    })
    expect(light.outcome).toBe('increase')
    expect(light.nextState?.currentTargetDisplayWeight).toBe(195)

    const heavy = evaluateProgression({
      exercise: BARBELL_SQUAT,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: seedState(BARBELL_SQUAT.id, 5, 8, 225),
      loggedSets: [makeSet(225, 8), makeSet(225, 8), makeSet(225, 8)],
      isOffDayFrozen: false,
    })
    expect(heavy.outcome).toBe('increase')
    expect(heavy.nextState?.currentTargetDisplayWeight).toBe(230)
  })

  it('adds +5 kg below 100 kg and +2.5 kg at/above 100 kg on barbell lower compounds in kg', () => {
    const light = evaluateProgression({
      exercise: BARBELL_SQUAT,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's1',
      prevState: null,
      loggedSets: [makeSet(80, 8, 'kg'), makeSet(80, 8, 'kg'), makeSet(80, 8, 'kg')],
      isOffDayFrozen: false,
    })
    expect(light.nextState?.currentTargetDisplayWeight).toBe(85)

    const heavy = evaluateProgression({
      exercise: BARBELL_SQUAT,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's2',
      prevState: null,
      loggedSets: [makeSet(100, 8, 'kg'), makeSet(100, 8, 'kg'), makeSet(100, 8, 'kg')],
      isOffDayFrozen: false,
    })
    expect(heavy.nextState?.currentTargetDisplayWeight).toBe(102.5)
  })

  it('adds +5 lb / +2.5 kg on upper compound barbell lifts and respects incrementOverrideKg', () => {
    const standard = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: null,
      loggedSets: [makeSet(180, 8), makeSet(180, 8), makeSet(180, 8)],
      isOffDayFrozen: false,
    })
    expect(standard.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(standard.nextState?.reasonSummary).toContain('+5 lb')

    const overridden = evaluateProgression({
      exercise: BARBELL_SQUAT,
      slot: { targetSets: 3, repMin: 5, repMax: 8, incrementOverrideKg: 2.268 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: null,
      loggedSets: [makeSet(185, 8), makeSet(185, 8), makeSet(185, 8)],
      isOffDayFrozen: false,
    })
    expect(overridden.nextState?.currentTargetDisplayWeight).toBe(190)
  })

  it('adds +2.5 lb / +1.25 kg on cable isolations', () => {
    const lb = evaluateProgression({
      exercise: CABLE_CURL,
      slot: { targetSets: 3, repMin: 10, repMax: 15 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: null,
      loggedSets: [makeSet(30, 15), makeSet(30, 15), makeSet(30, 15)],
      isOffDayFrozen: false,
    })
    expect(lb.nextState?.currentTargetDisplayWeight).toBe(32.5)

    const kg = evaluateProgression({
      exercise: CABLE_CURL,
      slot: { targetSets: 3, repMin: 10, repMax: 15 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's2',
      prevState: null,
      loggedSets: [makeSet(15, 15, 'kg'), makeSet(15, 15, 'kg'), makeSet(15, 15, 'kg')],
      isOffDayFrozen: false,
    })
    expect(kg.nextState?.currentTargetDisplayWeight).toBe(16.25)
  })

  it('keeps first-exposure baseline cleanly when logged mid-range', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: null,
      loggedSets: [makeSet(135, 7), makeSet(135, 7), makeSet(135, 6)],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(135)
    expect(res.nextState?.consecutiveMissCount).toBe(0)
    expect(res.nextState?.reasonSummary).toContain('Same weight')
  })

  it('handles heavy and volume bench slots independently in the same workout history', () => {
    const heavy = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_BENCH.id, 5, 8, 205),
      loggedSets: [makeSet(205, 8), makeSet(205, 8), makeSet(205, 8)],
      isOffDayFrozen: false,
    })
    const volume = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 8, repMax: 12 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_BENCH.id, 8, 12, 165),
      loggedSets: [makeSet(165, 10), makeSet(165, 10), makeSet(165, 9)],
      isOffDayFrozen: false,
    })
    expect(heavy.nextState?.stateKey).toBe('barbell_bench_press::5-8')
    expect(heavy.nextState?.currentTargetDisplayWeight).toBe(210)
    expect(volume.nextState?.stateKey).toBe('barbell_bench_press::8-12')
    expect(volume.nextState?.currentTargetDisplayWeight).toBe(165)
  })
})

describe('evaluateProgression — small dumbbell >12% rep expansion', () => {
  it('sets tempRepMaxBonus = +2 on 15 lb lateral raise instead of jumping +33% to 20 lb', () => {
    const first = evaluateProgression({
      exercise: DB_LATERAL,
      slot: { targetSets: 3, repMin: 10, repMax: 15 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(DB_LATERAL.id, 10, 15, 15),
      loggedSets: [makeSet(15, 15), makeSet(15, 15), makeSet(15, 15)],
      isOffDayFrozen: false,
    })
    expect(first.outcome).toBe('bonus_reps')
    expect(first.nextState?.currentTargetDisplayWeight).toBe(15)
    expect(first.nextState?.tempRepMaxBonus).toBe(2)

    // Hitting 16 reps is still below effectiveMax (17) -> hold and preserve bonus
    const mid = evaluateProgression({
      exercise: DB_LATERAL,
      slot: { targetSets: 3, repMin: 10, repMax: 15 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: first.nextState,
      loggedSets: [makeSet(15, 17), makeSet(15, 16), makeSet(15, 16)],
      isOffDayFrozen: false,
    })
    expect(mid.outcome).toBe('hold')
    expect(mid.nextState?.currentTargetDisplayWeight).toBe(15)
    expect(mid.nextState?.tempRepMaxBonus).toBe(2)

    // Hitting 17 across all sets -> step up to 20 lb and clear bonus back to 0
    const promoted = evaluateProgression({
      exercise: DB_LATERAL,
      slot: { targetSets: 3, repMin: 10, repMax: 15 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's3',
      prevState: mid.nextState,
      loggedSets: [makeSet(15, 17), makeSet(15, 17), makeSet(15, 17)],
      isOffDayFrozen: false,
    })
    expect(promoted.outcome).toBe('increase')
    expect(promoted.nextState?.currentTargetDisplayWeight).toBe(20)
    expect(promoted.nextState?.tempRepMaxBonus).toBe(0)
  })

  it('steps immediately with no rep bonus when dumbbell jump is <= 12% (50 -> 55 lb = 10%)', () => {
    const res = evaluateProgression({
      exercise: DB_PRESS,
      slot: { targetSets: 3, repMin: 8, repMax: 12 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(DB_PRESS.id, 8, 12, 50),
      loggedSets: [makeSet(50, 12), makeSet(50, 12), makeSet(50, 12)],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(55)
    expect(res.nextState?.tempRepMaxBonus).toBe(0)
  })
})

describe('evaluateProgression — bodyweight_plus_extra and assisted load modes', () => {
  it('adds +5 lb / +2.5 kg when bodyweight_plus_extra hits repMax at 0 added load', () => {
    const lb = evaluateProgression({
      exercise: PULL_UP,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(PULL_UP.id, 5, 8, 0),
      loggedSets: [makeSet(0, 8), makeSet(0, 8), makeSet(0, 8)],
      isOffDayFrozen: false,
    })
    expect(lb.outcome).toBe('increase')
    expect(lb.nextState?.currentTargetDisplayWeight).toBe(5)
    expect(lb.nextState?.reasonSummary).toContain('add 5 lb')

    const kg = evaluateProgression({
      exercise: PULL_UP,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's2',
      prevState: seedState(PULL_UP.id, 5, 8, 0, 'kg'),
      loggedSets: [makeSet(0, 8, 'kg'), makeSet(0, 8, 'kg'), makeSet(0, 8, 'kg')],
      isOffDayFrozen: false,
    })
    expect(kg.nextState?.currentTargetDisplayWeight).toBe(2.5)
  })

  it('never drops bodyweight_plus_extra below 0 on a stall reset, and cuts added weight by 10% when > 0', () => {
    const bwState = seedState(PULL_UP.id, 5, 8, 0, 'lb', { consecutiveMissCount: 2, pendingResetConfirm: true })
    const bwReset = applyResetConfirm(bwState, PULL_UP, { repMin: 5, repMax: 8 }, GYM, 'lb')
    expect(bwReset.currentTargetDisplayWeight).toBe(0)
    expect(bwReset.pendingResetConfirm).toBe(false)

    const weighted = seedState(PULL_UP.id, 5, 8, 25, 'lb', { consecutiveMissCount: 2, pendingResetConfirm: true })
    const weightedReset = applyResetConfirm(weighted, PULL_UP, { repMin: 5, repMax: 8 }, GYM, 'lb')
    expect(weightedReset.currentTargetDisplayWeight).toBe(20)
  })

  it('decreases assistance on assisted hit-top (clamped at 0) and increases assistance on stall reset', () => {
    const down = evaluateProgression({
      exercise: ASSISTED_PULL_UP,
      slot: { targetSets: 3, repMin: 6, repMax: 10 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(ASSISTED_PULL_UP.id, 6, 10, 40),
      loggedSets: [makeSet(40, 10), makeSet(40, 10), makeSet(40, 10)],
      isOffDayFrozen: false,
    })
    expect(down.outcome).toBe('increase')
    expect(down.nextState?.currentTargetDisplayWeight).toBe(35)

    const atZero = evaluateProgression({
      exercise: ASSISTED_PULL_UP,
      slot: { targetSets: 3, repMin: 6, repMax: 10 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: seedState(ASSISTED_PULL_UP.id, 6, 10, 0),
      loggedSets: [makeSet(0, 10), makeSet(0, 10), makeSet(0, 10)],
      isOffDayFrozen: false,
    })
    expect(atZero.nextState?.currentTargetDisplayWeight).toBe(0)

    expect(computeResetWeight(50, ASSISTED_PULL_UP, GYM, 'lb')).toBe(55)
    expect(computeResetWeight(100, ASSISTED_PULL_UP, GYM, 'lb')).toBe(110)
  })
})

describe('evaluateProgression — misses, 2-stall user-confirmed reset, and off-day freeze', () => {
  it('holds weight on single miss (consecutiveMissCount = 1) with no reset prompt', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [makeSet(185, 6), makeSet(185, 5), makeSet(185, 5)],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('miss')
    expect(res.nextState?.consecutiveMissCount).toBe(1)
    expect(res.nextState?.pendingResetConfirm).toBe(false)
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
  })

  it('surfaces user-confirmed -10% reset after 2 consecutive misses without silently slashing load', () => {
    const afterOne = seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const afterTwo = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: afterOne,
      loggedSets: [makeSet(185, 5), makeSet(185, 5), makeSet(185, 4)],
      isOffDayFrozen: false,
    })
    expect(afterTwo.outcome).toBe('reset_pending')
    expect(afterTwo.nextState?.consecutiveMissCount).toBe(2)
    expect(afterTwo.nextState?.pendingResetConfirm).toBe(true)
    expect(afterTwo.nextState?.currentTargetDisplayWeight).toBe(185) // NOT slashed until confirmed!

    const confirmed = applyResetConfirm(afterTwo.nextState!, BARBELL_BENCH, { repMin: 6, repMax: 8 }, GYM, 'lb')
    expect(confirmed.currentTargetDisplayWeight).toBe(165)
    expect(confirmed.pendingResetConfirm).toBe(false)
    expect(confirmed.consecutiveMissCount).toBe(0)

    const dismissed = dismissResetConfirm(afterTwo.nextState!, 'lb')
    expect(dismissed.currentTargetDisplayWeight).toBe(185)
    expect(dismissed.pendingResetConfirm).toBe(false)
    expect(dismissed.consecutiveMissCount).toBe(0)
  })

  it('clears a single miss when the next session lands cleanly inside the rep range', () => {
    const afterOne = seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const recovered = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: afterOne,
      loggedSets: [makeSet(185, 7), makeSet(185, 6), makeSet(185, 6)],
      isOffDayFrozen: false,
    })
    expect(recovered.outcome).toBe('hold')
    expect(recovered.nextState?.consecutiveMissCount).toBe(0)
    expect(recovered.nextState?.pendingResetConfirm).toBe(false)
  })

  it('ignores missed reps when session or lift is marked Off day', () => {
    const afterOne = seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const frozen = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: afterOne,
      loggedSets: [makeSet(185, 4), makeSet(185, 4), makeSet(185, 3)],
      isOffDayFrozen: true,
    })
    expect(frozen.outcome).toBe('frozen')
    expect(frozen.nextState?.consecutiveMissCount).toBe(1)
    expect(frozen.nextState?.pendingResetConfirm).toBe(false)
    expect(frozen.nextState?.currentTargetDisplayWeight).toBe(185)
  })

  it('requires all prescribed targetSets at repMax before increasing load', () => {
    const shortSession = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's1',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [makeSet(185, 8), makeSet(185, 8)], // only 2 of 3 sets done
      isOffDayFrozen: false,
    })
    expect(shortSession.outcome).toBe('hold')
    expect(shortSession.nextState?.currentTargetDisplayWeight).toBe(185)
  })
})

describe('generateWarmups', () => {
  it('generates two plate-rounded ramp sets (50% x 5, 75% x 3) on heavy compounds', () => {
    expect(generateWarmups(185, BARBELL_BENCH, GYM, 'lb')).toEqual([
      { weight: 95, reps: 5 },
      { weight: 140, reps: 3 },
    ])
    expect(generateWarmups(100, BARBELL_SQUAT, GYM, 'kg')).toEqual([
      { weight: 50, reps: 5 },
      { weight: 75, reps: 3 },
    ])
  })

  it('skips warm-ups when autoWarmupSets is off, lift is isolation/BW/assisted, or weight is light', () => {
    expect(generateWarmups(185, BARBELL_BENCH, { ...GYM, autoWarmupSets: false }, 'lb')).toEqual([])
    expect(generateWarmups(85, BARBELL_BENCH, GYM, 'lb')).toEqual([])
    expect(generateWarmups(40, BARBELL_BENCH, GYM, 'kg')).toEqual([])
    expect(generateWarmups(120, CABLE_CURL, GYM, 'lb')).toEqual([])
    expect(generateWarmups(100, PULL_UP, GYM, 'lb')).toEqual([])
    expect(generateWarmups(100, ASSISTED_PULL_UP, GYM, 'lb')).toEqual([])
    expect(generateWarmups(null, BARBELL_BENCH, GYM, 'lb')).toEqual([])
  })

  it('never drops barbell warm-ups below bar weight and deduplicates identical rounded rungs', () => {
    // 95 lb: 50% = 47.5 -> rounds to 50 lb (2.5 per side), 75% = 71.25 -> rounds to 70 lb
    expect(generateWarmups(95, BARBELL_BENCH, GYM, 'lb')).toEqual([
      { weight: 50, reps: 5 },
      { weight: 70, reps: 3 },
    ])
  })

  it('deduplicates warm-ups when a sparse dumbbell rack collapses 50% and 75% onto one size', () => {
    const sparseDb: GymProfile = { ...GYM, dumbbellWeightsLb: [60, 100] }
    expect(generateWarmups(100, DB_PRESS, sparseDb, 'lb')).toEqual([{ weight: 60, reps: 5 }])
  })
})

describe('evaluateProgression — additional edge cases', () => {
  it('converts prior lb state cleanly when evaluating a session logged in kg', () => {
    const prevLb = seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const frozenKg = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's_kg',
      prevState: prevLb,
      loggedSets: [makeSet(80, 4, 'kg', 'working', true)],
      isOffDayFrozen: false,
    })
    expect(frozenKg.outcome).toBe('frozen')
    expect(frozenKg.nextState?.currentUnit).toBe('kg')
    expect(frozenKg.nextState?.consecutiveMissCount).toBe(1)
  })

  it('clamps extreme typed weights safely to MAX_LOGGABLE_WEIGHT', () => {
    expect(roundToGymWeight(99999, BARBELL_SQUAT, GYM, 'lb')).toBeLessThanOrEqual(1500)
    expect(roundToGymWeight(99999, BARBELL_SQUAT, GYM, 'kg')).toBeLessThanOrEqual(700)
    expect(stepWeight(1500, 1, BARBELL_SQUAT, GYM, 'lb')).toBe(1500)
  })

  it('uses the minimum logged working weight when the lifter drops load mid-session', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_drop',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [makeSet(185, 8), makeSet(185, 8), makeSet(175, 8)],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    // Progresses from 175 (min held across all 3 working sets) -> 180, not jumping to 190
    expect(res.nextState?.currentTargetDisplayWeight).toBe(180)
  })

  it('triggers assisted reset_pending after two consecutive misses and proposes +10% assistance', () => {
    const afterOne = seedState(ASSISTED_PULL_UP.id, 6, 10, 50, 'lb', { consecutiveMissCount: 1 })
    const afterTwo = evaluateProgression({
      exercise: ASSISTED_PULL_UP,
      slot: { targetSets: 3, repMin: 6, repMax: 10 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's2',
      prevState: afterOne,
      loggedSets: [makeSet(50, 5), makeSet(50, 5), makeSet(50, 4)],
      isOffDayFrozen: false,
    })
    expect(afterTwo.outcome).toBe('reset_pending')
    expect(afterTwo.nextState?.pendingResetConfirm).toBe(true)
    expect(afterTwo.nextState?.reasonSummary).toContain('55 lb')

    const applied = applyResetConfirm(afterTwo.nextState!, ASSISTED_PULL_UP, { repMin: 6, repMax: 10 }, GYM, 'lb')
    expect(applied.currentTargetDisplayWeight).toBe(55)
    expect(applied.pendingResetConfirm).toBe(false)
  })

  it('never uses exclamation marks or hype words in coach reason strings', () => {
    const samples = [
      evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 6, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's1',
        prevState: null,
        loggedSets: [makeSet(180, 8), makeSet(180, 8), makeSet(180, 8)],
        isOffDayFrozen: false,
      }).nextState!.reasonSummary,
      evaluateProgression({
        exercise: DB_LATERAL,
        slot: { targetSets: 3, repMin: 10, repMax: 15 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's2',
        prevState: seedState(DB_LATERAL.id, 10, 15, 15),
        loggedSets: [makeSet(15, 15), makeSet(15, 15), makeSet(15, 15)],
        isOffDayFrozen: false,
      }).nextState!.reasonSummary,
      evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 6, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's3',
        prevState: seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1 }),
        loggedSets: [makeSet(185, 4), makeSet(185, 4), makeSet(185, 4)],
        isOffDayFrozen: false,
      }).nextState!.reasonSummary,
    ]
    for (const text of samples) {
      expect(text).not.toContain('!')
      expect(text).not.toMatch(/beast|crushed|smash|🔥/i)
    }
  })
})

describe('starterWeight — light first-exposure start', () => {
  type Ex = Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>
  const ex = (equipment: Ex['equipment'], progressionCategory: Ex['progressionCategory'], loadMode: Ex['loadMode'] = 'external'): Ex => ({
    equipment,
    loadMode,
    progressionCategory,
  })
  // [exercise, lb beginner, lb not, kg beginner, kg not] on the standard commercial gym.
  const table: [string, Ex, number, number, number, number][] = [
    ['barbell lower compound', ex('barbell', 'lower_compound'), 45, 95, 20, 40],
    ['barbell upper compound', ex('barbell', 'upper_compound'), 45, 65, 20, 30],
    ['barbell isolation (curl)', ex('barbell', 'isolation'), 45, 45, 20, 20],
    ['dumbbell lower compound', ex('dumbbell', 'lower_compound'), 10, 25, 5, 10],
    ['dumbbell upper compound', ex('dumbbell', 'upper_compound'), 10, 20, 5, 7.5],
    ['dumbbell isolation', ex('dumbbell', 'isolation'), 5, 10, 2.5, 5],
    ['cable isolation', ex('cable', 'isolation'), 10, 20, 5, 10],
    ['cable upper compound', ex('cable', 'upper_compound'), 20, 40, 10, 20],
    ['machine lower compound', ex('machine', 'lower_compound'), 20, 70, 10, 30],
    ['machine isolation', ex('machine', 'isolation'), 10, 20, 5, 10],
    ['assisted machine', ex('machine', 'upper_compound', 'assisted'), 80, 50, 35, 22.5],
    ['bodyweight plus extra', ex('bodyweight', 'upper_compound', 'bodyweight_plus_extra'), 0, 0, 0, 0],
  ]

  it.each(table)('%s', (_name, exercise, lbBeg, lbNot, kgBeg, kgNot) => {
    expect(starterWeight(exercise, GYM, 'lb', true)).toBe(lbBeg)
    expect(starterWeight(exercise, GYM, 'lb', false)).toBe(lbNot)
    expect(starterWeight(exercise, GYM, 'kg', true)).toBe(kgBeg)
    expect(starterWeight(exercise, GYM, 'kg', false)).toBe(kgNot)
  })

  it('every result is already loadable at the gym (rounding is a no-op)', () => {
    for (const [, exercise] of table)
      for (const unit of ['lb', 'kg'] as Unit[])
        for (const beginner of [true, false]) {
          const w = starterWeight(exercise, GYM, unit, beginner)
          expect(roundToGymWeight(w, exercise, GYM, unit, 'nearest')).toBe(w)
        }
  })

  it('beginner is never heavier than not-beginner (assist: never less help)', () => {
    for (const [, exercise] of table)
      for (const unit of ['lb', 'kg'] as Unit[]) {
        const beg = starterWeight(exercise, GYM, unit, true)
        const not = starterWeight(exercise, GYM, unit, false)
        if (exercise.loadMode === 'assisted') expect(beg).toBeGreaterThanOrEqual(not)
        else expect(beg).toBeLessThanOrEqual(not)
      }
  })

  it('no light dumbbells: starts at the lightest dumbbell in the rack', () => {
    const heavyRack: GymProfile = { ...GYM, dumbbellWeightsLb: [20, 25, 30, 40, 50], dumbbellWeightsKg: [10, 12.5, 15] }
    expect(starterWeight(ex('dumbbell', 'isolation'), heavyRack, 'lb', true)).toBe(20)
    expect(starterWeight(ex('dumbbell', 'lower_compound'), heavyRack, 'lb', true)).toBe(20)
    expect(starterWeight(ex('dumbbell', 'lower_compound'), heavyRack, 'lb', false)).toBe(25)
    expect(starterWeight(ex('dumbbell', 'isolation'), heavyRack, 'kg', false)).toBe(10)
  })

  it('gappy rack rounds down, never up', () => {
    const gappy: GymProfile = { ...GYM, dumbbellWeightsLb: [5, 15, 30, 50], dumbbellWeightsKg: [2, 6, 12] }
    expect(starterWeight(ex('dumbbell', 'upper_compound'), gappy, 'lb', false)).toBe(15)
    expect(starterWeight(ex('dumbbell', 'lower_compound'), gappy, 'kg', false)).toBe(6)
  })

  it('empty dumbbell rack falls back to plain 5 lb / 2.5 kg steps', () => {
    const none: GymProfile = { ...GYM, dumbbellWeightsLb: [], dumbbellWeightsKg: [] }
    expect(starterWeight(ex('dumbbell', 'upper_compound'), none, 'lb', false)).toBe(20)
    expect(starterWeight(ex('dumbbell', 'upper_compound'), none, 'kg', false)).toBe(7.5)
  })

  it('no small plates: a non-loadable target drops to the next loadable weight below', () => {
    const big: GymProfile = { ...GYM, platesLb: [45], platesKg: [20] }
    expect(starterWeight(ex('barbell', 'lower_compound'), big, 'lb', false)).toBe(45) // 95 needs 25s; 135 would be too heavy
    expect(starterWeight(ex('barbell', 'upper_compound'), big, 'kg', false)).toBe(20) // 30 needs 5s
    expect(starterWeight(ex('barbell', 'lower_compound'), big, 'kg', false)).toBe(20) // 40 needs 10s
  })

  it('uses the gym bar weight (light bar, heavy bar)', () => {
    const womensBar: GymProfile = { ...GYM, barWeightLb: 33, barWeightKg: 15 }
    expect(starterWeight(ex('barbell', 'upper_compound'), womensBar, 'lb', true)).toBe(33)
    expect(starterWeight(ex('barbell', 'upper_compound'), womensBar, 'kg', false)).toBe(30)
    const heavyBar: GymProfile = { ...GYM, barWeightKg: 25 }
    expect(starterWeight(ex('barbell', 'upper_compound'), heavyBar, 'kg', false)).toBe(30)
    expect(starterWeight(ex('barbell', 'isolation'), heavyBar, 'kg', false)).toBe(25)
  })

  it('isStarterBeginner: no profile = beginner; otherwise the chip decides', () => {
    expect(isStarterBeginner(null)).toBe(true)
    expect(isStarterBeginner(undefined)).toBe(true)
    expect(isStarterBeginner({})).toBe(false)
    expect(isStarterBeginner({ tuning: { beginner: true } })).toBe(true)
    expect(isStarterBeginner({ tuning: { beginner: false } })).toBe(false)
  })

  it('reason is one short plain sentence', () => {
    expect(STARTER_REASON).toMatch(/^[^.!]+\.$/)
    expect(STARTER_REASON.length).toBeLessThanOrEqual(60)
  })
})

describe('weightFromHistory - switching in with logged history', () => {
  type Row = Parameters<typeof weightFromHistory>[0][number]
  const set = (weight: number, unit: Unit, reps: number, setType: Row['setType'] = 'working'): Row => ({ ...makeStoredWeight(weight, unit), reps, setType })
  const BW: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'> = { equipment: 'bodyweight', loadMode: 'bodyweight_plus_extra', progressionCategory: 'upper_compound' }

  it('155 lb x 8 into a 6-8 slot starts at 155, not the empty bar', () => {
    // e1RM 155 x (1 + 8/30) = 196.3; / (1 + 8/30) at the top rep = 155; cap 155 (8 >= 6); loadable.
    expect(weightFromHistory([set(155, 'lb', 8), set(155, 'lb', 7)], BARBELL_BENCH, { repMin: 6, repMax: 8 }, GYM, 'lb')).toBe(155)
  })

  it('kg history into an lb gym converts, then rounds down to the plates', () => {
    // 70 kg = 154.5 lb; inverted at 8 reps = 154.5; 154.5 is not loadable with 2.5 lb plates -> 150.
    expect(weightFromHistory([set(70, 'kg', 8), set(70, 'kg', 8)], BARBELL_BENCH, { repMin: 6, repMax: 8 }, GYM, 'lb')).toBe(150)
  })

  it('a rep range above 12 inverts Epley at its top rep (conservative)', () => {
    // 135 x 8 -> e1RM 171; / (1 + 20/30) = 102.6 -> 100. No set reached 15 reps, so no cap applies.
    expect(weightFromHistory([set(135, 'lb', 8)], BARBELL_BENCH, { repMin: 15, repMax: 20 }, GYM, 'lb')).toBe(100)
  })

  it('never above the heaviest weight lifted for at least the slot minimum reps', () => {
    // A 150 single makes e1RM 150 -> 128.6 at 5 reps, but only 100 was done for >= 3 reps.
    expect(weightFromHistory([set(100, 'lb', 12), set(150, 'lb', 1, 'failure')], BARBELL_SQUAT, { repMin: 3, repMax: 5 }, GYM, 'lb')).toBe(100)
  })

  it('dumbbells round down in the rack', () => {
    // 30 x 10 -> e1RM 40; / 1.4 = 28.6 -> 25 (per hand).
    expect(weightFromHistory([set(30, 'lb', 10)], DB_PRESS, { repMin: 8, repMax: 12 }, GYM, 'lb')).toBe(25)
  })

  it('no counting sets (warm-ups, drops, 0 load, over 12 reps) or no history -> null (light start stays)', () => {
    expect(weightFromHistory([], BARBELL_BENCH, { repMin: 6, repMax: 8 }, GYM, 'lb')).toBeNull()
    expect(
      weightFromHistory([set(95, 'lb', 5, 'warmup'), set(135, 'lb', 10, 'drop'), set(0, 'lb', 8), set(100, 'lb', 15)], BARBELL_BENCH, { repMin: 6, repMax: 8 }, GYM, 'lb'),
    ).toBeNull()
  })

  it('bodyweight and assisted lifts keep their existing first-time start', () => {
    expect(weightFromHistory([set(25, 'lb', 8)], BW, { repMin: 6, repMax: 8 }, GYM, 'lb')).toBeNull()
    expect(weightFromHistory([set(50, 'lb', 8)], { ...BW, equipment: 'machine', loadMode: 'assisted' }, { repMin: 6, repMax: 8 }, GYM, 'lb')).toBeNull()
  })

  it('reason is one short plain sentence', () => {
    expect(HISTORY_REASON).toMatch(/^[^.!]+\.$/)
    expect(HISTORY_REASON.length).toBeLessThanOrEqual(60)
  })
})

describe('evaluateProgression — per-lift progression rules (linear, hold, double)', () => {
  it('linear: increases external barbell weight when every working set hits repMin (below repMax) and clears misses', () => {
    const prev = seedState(BARBELL_BENCH.id, 5, 8, 185, 'lb', { consecutiveMissCount: 1, pendingResetConfirm: false })
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_1',
      prevState: prev,
      loggedSets: [makeSet(185, 5), makeSet(185, 5), makeSet(185, 5)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(190)
    expect(res.nextState?.consecutiveMissCount).toBe(0)
    expect(res.nextState?.pendingResetConfirm).toBe(false)
    expect(res.nextState?.reasonSummary).toBe('Every-session rule: hit 3×5 @ 185 lb → +5 lb.')
  })

  it('linear: respects barbell plate rounding when the gym lacks small plates', () => {
    const noSmallPlates: GymProfile = { ...GYM, platesLb: [45, 35, 25, 10, 5] }
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: noSmallPlates,
      unit: 'lb',
      sessionId: 's_lin_plates',
      prevState: seedState(BARBELL_BENCH.id, 5, 8, 185),
      loggedSets: [makeSet(185, 6), makeSet(185, 5), makeSet(185, 5)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(195)
    expect(res.nextState?.reasonSummary).toBe('Every-session rule: hit 6, 5, 5 @ 185 lb → +10 lb.')
  })

  it('linear: advances dumbbell weight to next rack weight immediately on repMin', () => {
    const sparseRack: GymProfile = { ...GYM, dumbbellWeightsLb: [10, 15, 22.5, 30] }
    const res = evaluateProgression({
      exercise: DB_PRESS,
      slot: { targetSets: 3, repMin: 8, repMax: 12 },
      gym: sparseRack,
      unit: 'lb',
      sessionId: 's_lin_db',
      prevState: seedState(DB_PRESS.id, 8, 12, 15),
      loggedSets: [makeSet(15, 8), makeSet(15, 8), makeSet(15, 8)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(22.5)
    expect(res.nextState?.tempRepMaxBonus).toBe(0)
    expect(res.nextState?.reasonSummary).toBe('Every-session rule: hit 3×8 @ 15 lb ea → +7.5 lb ea.')
  })

  it('linear: adds load on bodyweight_plus_extra from bodyweight (0) and weighted sets', () => {
    const bw = evaluateProgression({
      exercise: PULL_UP,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_bw',
      prevState: seedState(PULL_UP.id, 5, 8, 0),
      loggedSets: [makeSet(0, 5), makeSet(0, 5), makeSet(0, 5)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(bw.outcome).toBe('increase')
    expect(bw.nextState?.currentTargetDisplayWeight).toBe(5)
    expect(bw.nextState?.reasonSummary).toBe('Every-session rule: hit 3×5 at bodyweight → add 5 lb.')

    const weighted = evaluateProgression({
      exercise: PULL_UP,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'kg',
      sessionId: 's_lin_bw2',
      prevState: seedState(PULL_UP.id, 5, 8, 5, 'kg'),
      loggedSets: [makeSet(5, 5, 'kg'), makeSet(5, 6, 'kg'), makeSet(5, 5, 'kg')],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(weighted.outcome).toBe('increase')
    expect(weighted.nextState?.currentTargetDisplayWeight).toBe(7.5)
    expect(weighted.nextState?.reasonSummary).toContain('Every-session rule')
  })

  it('linear: reduces assistance on assisted lifts when every set meets repMin', () => {
    const res = evaluateProgression({
      exercise: ASSISTED_PULL_UP,
      slot: { targetSets: 3, repMin: 6, repMax: 10 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_assist',
      prevState: seedState(ASSISTED_PULL_UP.id, 6, 10, 40),
      loggedSets: [makeSet(40, 6), makeSet(40, 6), makeSet(40, 6)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(35)
    expect(res.nextState?.reasonSummary).toBe('Every-session rule: hit 3×6 @ 40 lb assist → 35 lb assist.')
  })

  it('linear: holds weight when fewer than targetSets were completed', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_short',
      prevState: seedState(BARBELL_BENCH.id, 5, 8, 185),
      loggedSets: [makeSet(185, 5), makeSet(185, 5)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(res.nextState?.consecutiveMissCount).toBe(0)
  })

  it('linear: holds weight on 1 miss with no reset prompt', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_m1',
      prevState: seedState(BARBELL_BENCH.id, 5, 8, 185),
      loggedSets: [makeSet(185, 5), makeSet(185, 4), makeSet(185, 4)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(res.outcome).toBe('miss')
    expect(res.nextState?.consecutiveMissCount).toBe(1)
    expect(res.nextState?.pendingResetConfirm).toBe(false)
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
  })

  it('linear: triggers user-confirmed -10% reset after 2 consecutive misses', () => {
    const afterOne = seedState(BARBELL_BENCH.id, 5, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const afterTwo = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_m2',
      prevState: afterOne,
      loggedSets: [makeSet(185, 4), makeSet(185, 4), makeSet(185, 3)],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(afterTwo.outcome).toBe('reset_pending')
    expect(afterTwo.nextState?.consecutiveMissCount).toBe(2)
    expect(afterTwo.nextState?.pendingResetConfirm).toBe(true)
    expect(afterTwo.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(afterTwo.nextState?.reasonSummary).toContain('165 lb')
  })

  it('linear: freezes progression and preserves prior miss count on an off day', () => {
    const afterOne = seedState(BARBELL_BENCH.id, 5, 8, 185, 'lb', { consecutiveMissCount: 1 })
    const frozen = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_lin_off',
      prevState: afterOne,
      loggedSets: [makeSet(185, 3), makeSet(185, 3), makeSet(185, 3)],
      isOffDayFrozen: true,
      rule: 'linear',
    })
    expect(frozen.outcome).toBe('frozen')
    expect(frozen.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(frozen.nextState?.consecutiveMissCount).toBe(1)
    expect(frozen.nextState?.pendingResetConfirm).toBe(false)
  })

  it('hold: keeps weight unchanged on high reps above repMax', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_hold_hi',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [makeSet(185, 12), makeSet(185, 12), makeSet(185, 12)],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(res.nextState?.consecutiveMissCount).toBe(0)
    expect(res.nextState?.pendingResetConfirm).toBe(false)
    expect(res.nextState?.reasonSummary).toBe('Hold steady: weight stays at 185 lb until you change it.')
  })

  it('hold: keeps weight unchanged on low reps with zero miss count and zero reset prompt', () => {
    const priorMiss = seedState(BARBELL_BENCH.id, 6, 8, 185, 'lb', { consecutiveMissCount: 1, pendingResetConfirm: true })
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_hold_lo',
      prevState: priorMiss,
      loggedSets: [makeSet(185, 2), makeSet(185, 2), makeSet(185, 1)],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(res.nextState?.consecutiveMissCount).toBe(0)
    expect(res.nextState?.pendingResetConfirm).toBe(false)
    expect(res.nextState?.reasonSummary).toBe('Hold steady: weight stays at 185 lb until you change it.')
  })

  it('hold: follows manual weight changes and formats dumbbell, bodyweight, and assisted cleanly', () => {
    const db = evaluateProgression({
      exercise: DB_PRESS,
      slot: { targetSets: 3, repMin: 8, repMax: 12 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_hold_db',
      prevState: seedState(DB_PRESS.id, 8, 12, 40),
      loggedSets: [makeSet(45, 10), makeSet(45, 10), makeSet(45, 10)],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(db.outcome).toBe('hold')
    expect(db.nextState?.currentTargetDisplayWeight).toBe(45)
    expect(db.nextState?.reasonSummary).toBe('Hold steady: weight stays at 45 lb ea until you change it.')

    const bw = evaluateProgression({
      exercise: PULL_UP,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_hold_bw',
      prevState: null,
      loggedSets: [makeSet(0, 10), makeSet(0, 10), makeSet(0, 10)],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(bw.nextState?.reasonSummary).toBe('Hold steady: weight stays at bodyweight until you change it.')

    const assist = evaluateProgression({
      exercise: ASSISTED_PULL_UP,
      slot: { targetSets: 3, repMin: 6, repMax: 10 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_hold_assist',
      prevState: null,
      loggedSets: [makeSet(40, 10), makeSet(40, 10), makeSet(40, 10)],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(assist.nextState?.reasonSummary).toBe('Hold steady: weight stays at 40 lb assist until you change it.')
  })

  it('double: explicit double rule keeps existing reps-first behavior unchanged', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_dbl',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [makeSet(185, 6), makeSet(185, 6), makeSet(185, 6)],
      isOffDayFrozen: false,
      rule: 'double',
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(res.nextState?.reasonSummary).toContain('Same weight')
  })

  it('never uses exclamation marks or hype words in linear or hold reason strings', () => {
    const reasons = [
      evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 5, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's_tone_1',
        prevState: null,
        loggedSets: [makeSet(185, 5), makeSet(185, 5), makeSet(185, 5)],
        isOffDayFrozen: false,
        rule: 'linear',
      }).nextState!.reasonSummary,
      evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 5, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's_tone_2',
        prevState: null,
        loggedSets: [makeSet(185, 5)],
        isOffDayFrozen: false,
        rule: 'linear',
      }).nextState!.reasonSummary,
      evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 5, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: 's_tone_3',
        prevState: null,
        loggedSets: [makeSet(185, 8), makeSet(185, 8), makeSet(185, 8)],
        isOffDayFrozen: false,
        rule: 'hold',
      }).nextState!.reasonSummary,
    ]
    for (const text of reasons) {
      expect(text).not.toContain('!')
      expect(text).not.toMatch(/beast|crushed|smash|🔥/i)
    }
  })
})

describe('evaluateProgression — optional effort rating ("Reps left")', () => {
  const TIMED_CARRY: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'> = {
    id: 'farmers_carry',
    equipment: 'dumbbell',
    loadMode: 'external',
    progressionCategory: 'lower_compound',
    trackingMode: 'seconds',
  }

  it('holds weight when all sets hit the rep ceiling with 0 reps left on the last working set', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_eff_0',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 180),
      loggedSets: [
        makeSet(180, 8, 'lb', 'working', false, 2),
        makeSet(180, 8, 'lb', 'working', false, 1),
        makeSet(180, 8, 'lb', 'working', false, 0),
      ],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(180)
    expect(res.nextState?.reasonSummary).toBe('You hit the reps with 0 reps left — staying at 180 lb until it feels steadier.')
    expect(res.nextState?.reasonSummary).not.toMatch(/\b(?:RPE|RIR)\b/i)
  })

  it('still increases normally when last working set is rated 1 or 2 reps left or left unrated', () => {
    for (const lastEffort of [1, 2, null, undefined] as const) {
      const res = evaluateProgression({
        exercise: BARBELL_BENCH,
        slot: { targetSets: 3, repMin: 6, repMax: 8 },
        gym: GYM,
        unit: 'lb',
        sessionId: `s_eff_${String(lastEffort)}`,
        prevState: seedState(BARBELL_BENCH.id, 6, 8, 180),
        loggedSets: [
          makeSet(180, 8, 'lb', 'working', false, 0),
          makeSet(180, 8, 'lb', 'working', false, 1),
          makeSet(180, 8, 'lb', 'working', false, lastEffort),
        ],
        isOffDayFrozen: false,
      })
      expect(res.outcome).toBe('increase')
      expect(res.nextState?.currentTargetDisplayWeight).toBe(185)
      expect(res.nextState?.reasonSummary).toBe('Hit 8, 8, 8 at 180 lb → +5 lb.')
    }
  })

  it('uses plain 3+ reps left reason on external lifts while keeping normal single gym step (no double jump)', () => {
    const res = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_eff_3',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 180),
      loggedSets: [
        makeSet(180, 8, 'lb', 'working', false, 3),
        makeSet(180, 8, 'lb', 'working', false, 3),
        makeSet(180, 8, 'lb', 'working', false, 3),
      ],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(185) // normal +5 lb step, never double jump
    expect(res.nextState?.reasonSummary).toBe('Hit the top reps with 3+ reps left — moving up to 185 lb.')
  })

  it('holds timed lifts cleanly when target time is met with 0 reps left', () => {
    const res = evaluateProgression({
      exercise: TIMED_CARRY,
      slot: { targetSets: 2, repMin: 30, repMax: 45 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_eff_timed',
      prevState: null,
      loggedSets: [
        makeSet(50, 45, 'lb', 'working', false, 1),
        makeSet(50, 45, 'lb', 'working', false, 0),
      ],
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(50)
    expect(res.nextState?.reasonSummary).toBe('You hit the target time with 0 reps left — staying at 50 lb ea until it feels steadier.')
  })

  it('keeps hold and linear progression rules unchanged regardless of effort rating', () => {
    const holdRes = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 6, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_eff_hold',
      prevState: seedState(BARBELL_BENCH.id, 6, 8, 185),
      loggedSets: [
        makeSet(185, 8, 'lb', 'working', false, 3),
        makeSet(185, 8, 'lb', 'working', false, 3),
        makeSet(185, 8, 'lb', 'working', false, 3),
      ],
      isOffDayFrozen: false,
      rule: 'hold',
    })
    expect(holdRes.outcome).toBe('hold')
    expect(holdRes.nextState?.currentTargetDisplayWeight).toBe(185)
    expect(holdRes.nextState?.reasonSummary).toContain('Hold steady')

    const linearRes = evaluateProgression({
      exercise: BARBELL_BENCH,
      slot: { targetSets: 3, repMin: 5, repMax: 8 },
      gym: GYM,
      unit: 'lb',
      sessionId: 's_eff_linear',
      prevState: seedState(BARBELL_BENCH.id, 5, 8, 185),
      loggedSets: [
        makeSet(185, 5, 'lb', 'working', false, 0),
        makeSet(185, 5, 'lb', 'working', false, 0),
        makeSet(185, 5, 'lb', 'working', false, 0),
      ],
      isOffDayFrozen: false,
      rule: 'linear',
    })
    expect(linearRes.outcome).toBe('increase')
    expect(linearRes.nextState?.currentTargetDisplayWeight).toBe(190)
    expect(linearRes.nextState?.reasonSummary).toContain('Every-session rule')
  })
})
