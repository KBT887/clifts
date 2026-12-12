import { describe, expect, it } from 'vitest'
import type { Exercise, GymProfile, LoggedSet, ProgressionState } from '../db/schema'
import { breakRestart, evaluateProgression, progressionStateKey } from './progression'
import { makeStoredWeight, type Unit } from './units'

type Lift = Pick<Exercise, 'id' | 'name' | 'equipment' | 'loadMode' | 'progressionCategory'>

const GYM: GymProfile = {
  id: 'gym_test',
  name: 'Test gym',
  equipmentIds: [],
  barWeightLb: 45,
  barWeightKg: 20,
  platesLb: [45, 35, 25, 10, 5, 2.5],
  platesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
  dumbbellWeightsLb: Array.from({ length: 20 }, (_, i) => (i + 1) * 5),
  dumbbellWeightsKg: Array.from({ length: 20 }, (_, i) => (i + 1) * 2.5),
  autoWarmupSets: true,
}
// A home rack with gaps: no 45 lb pair.
const HOME: GymProfile = { ...GYM, dumbbellWeightsLb: [10, 15, 20, 25, 30, 35, 40, 50] }

const SQUAT: Lift = { id: 'barbell_back_squat', name: 'Barbell back squat', equipment: 'barbell', loadMode: 'external', progressionCategory: 'lower_compound' }
const BENCH: Lift = { id: 'barbell_bench_press', name: 'Barbell bench press', equipment: 'barbell', loadMode: 'external', progressionCategory: 'upper_compound' }
const DB_PRESS: Lift = { id: 'dumbbell_bench_press', name: 'Dumbbell bench press', equipment: 'dumbbell', loadMode: 'external', progressionCategory: 'upper_compound' }
const PUSHDOWN: Lift = { id: 'cable_triceps_pushdown', name: 'Cable triceps pushdown', equipment: 'cable', loadMode: 'external', progressionCategory: 'isolation' }
const ASSISTED: Lift = { id: 'assisted_pull_up', name: 'Assisted pull-up', equipment: 'machine', loadMode: 'assisted', progressionCategory: 'upper_compound' }
const PULL_UP: Lift = { id: 'pull_up', name: 'Pull-up', equipment: 'bodyweight', loadMode: 'bodyweight_plus_extra', progressionCategory: 'upper_compound' }

const w = (current: number, gap: number, lift: Lift, gym = GYM, unit: Unit = 'lb') => breakRestart(current, gap, lift, gym, unit)?.weight ?? null

describe('breakRestart: a lighter one-off start after time away', () => {
  it('changes nothing under 14 days, 10% from 14 to 27, 20% from 28', () => {
    expect(w(225, 0, SQUAT)).toBeNull()
    expect(w(225, 13, SQUAT)).toBeNull()
    // 202.5 is not loadable; 200 and 205 are equally near and the rounding takes the upper one, as every suggestion does.
    expect(w(225, 14, SQUAT)).toBe(205)
    expect(w(225, 27, SQUAT)).toBe(205)
    expect(w(225, 28, SQUAT)).toBe(180)
    expect(w(225, 400, SQUAT)).toBe(180)
  })

  it('works in kg', () => {
    expect(w(100, 14, SQUAT, GYM, 'kg')).toBe(90)
    expect(w(100, 28, SQUAT, GYM, 'kg')).toBe(80)
    expect(w(100, 13, SQUAT, GYM, 'kg')).toBeNull()
  })

  it('rounds to a dumbbell pair the gym owns', () => {
    // 45 lb is not owned; the nearest owned pair is 40.
    expect(w(50, 14, DB_PRESS, HOME)).toBe(40)
    expect(w(50, 14, DB_PRESS, GYM)).toBe(45)
    expect(w(15, 28, DB_PRESS, HOME)).toBe(10)
  })

  it('never goes below the lightest loadable weight, and leaves a lift already there alone', () => {
    expect(w(50, 28, BENCH)).toBe(45) // 40 is under the empty bar
    expect(w(45, 28, BENCH)).toBeNull()
    expect(w(20, 28, BENCH, GYM, 'kg')).toBeNull()
    expect(w(10, 28, DB_PRESS, HOME)).toBeNull()
    expect(w(2.5, 28, PUSHDOWN)).toBeNull() // one stack step is the floor
    expect(w(5, 28, PUSHDOWN)).toBe(2.5)
    expect(w(50, 14, PUSHDOWN)).toBe(45)
  })

  it('adds assistance on assisted lifts', () => {
    expect(w(50, 14, ASSISTED)).toBe(55)
    expect(w(50, 28, ASSISTED)).toBe(60)
    expect(w(0, 14, ASSISTED)).toBe(5)
    expect(w(20, 14, ASSISTED, GYM, 'kg')).toBe(22.5)
    expect(breakRestart(50, 14, ASSISTED, GYM, 'lb')?.reason).toBe(
      '14 days since your last assisted pull-up. Starting with 10% more assistance today; change it if it feels easy.',
    )
  })

  it('leaves bodyweight-only work alone and lightens added load', () => {
    expect(w(0, 60, PULL_UP)).toBeNull()
    expect(w(25, 14, PULL_UP)).toBe(20)
    expect(w(5, 28, PULL_UP)).toBe(0)
  })

  it('says it plainly, without alarm', () => {
    const reason = breakRestart(225, 16, SQUAT, GYM, 'lb')?.reason
    expect(reason).toBe('16 days since your last barbell back squat. Starting 10% lighter today; change it if it feels easy.')
    expect(reason).not.toMatch(/!|injur|pain|doctor|physio/i)
    expect(breakRestart(225, 30, SQUAT, GYM, 'lb')?.reason).toContain('Starting 20% lighter today')
  })
})

const SLOT = { targetSets: 3, repMin: 5, repMax: 8 }
const state = (weight: number, over: Partial<ProgressionState> = {}, unit: Unit = 'lb'): ProgressionState => {
  const s = makeStoredWeight(weight, unit)
  return {
    stateKey: progressionStateKey(SQUAT.id, 5, 8),
    exerciseId: SQUAT.id,
    repRangeKey: '5-8',
    currentTargetWeightKg: s.weightKg,
    currentTargetDisplayWeight: s.displayWeight,
    currentUnit: unit,
    consecutiveMissCount: 0,
    pendingResetConfirm: false,
    tempRepMaxBonus: 0,
    lastEvaluatedSessionId: null,
    reasonSummary: '',
    ...over,
  }
}
const sets = (weight: number, reps: number[], unit: Unit = 'lb', isOffDayFrozen = false): Pick<LoggedSet, 'setType' | 'weightKg' | 'displayWeight' | 'loggedUnit' | 'reps' | 'isOffDayFrozen'>[] =>
  reps.map((r) => ({ setType: 'working', ...makeStoredWeight(weight, unit), reps: r, isOffDayFrozen }))
const evaluate = (lift: Lift, prev: ProgressionState, logged: ReturnType<typeof sets>, breakFromWeight?: number, unit: Unit = 'lb', frozen = false) =>
  evaluateProgression({ exercise: lift, slot: SLOT, gym: GYM, unit, sessionId: 's1', prevState: prev, loggedSets: logged, isOffDayFrozen: frozen, breakFromWeight })

describe('evaluateProgression after a lighter restart day', () => {
  it('returns to the old target with no increase, even at the top of the range', () => {
    const r = evaluate(SQUAT, state(225), sets(205, [8, 8, 8]), 225)
    expect(r.outcome).toBe('hold')
    expect(r.nextState?.currentTargetDisplayWeight).toBe(225)
    expect(r.nextState?.reasonSummary).toBe('Lighter restart done. Back to 225 lb next time.')
  })

  it('never counts a light day as a miss', () => {
    const r = evaluate(SQUAT, state(225, { consecutiveMissCount: 1 }), sets(205, [3, 2, 2]), 225)
    expect(r.outcome).toBe('hold')
    expect(r.nextState?.consecutiveMissCount).toBe(1)
    expect(r.nextState?.pendingResetConfirm).toBe(false)
    expect(r.nextState?.currentTargetDisplayWeight).toBe(225)
  })

  it('treats lifting the old weight or more as a normal day', () => {
    expect(evaluate(SQUAT, state(225), sets(225, [8, 8, 8]), 225).outcome).toBe('increase')
    expect(evaluate(SQUAT, state(225), sets(225, [8, 8, 8]), 225).nextState?.currentTargetDisplayWeight).toBe(230)
    expect(evaluate(SQUAT, state(225, { consecutiveMissCount: 1 }), sets(230, [3, 3, 3]), 225).outcome).toBe('reset_pending')
  })

  it('works in kg and keeps the dumbbell "ea" wording', () => {
    const r = evaluate(SQUAT, state(100, {}, 'kg'), sets(90, [8, 8, 8], 'kg'), 100, 'kg')
    expect(r.nextState?.currentTargetDisplayWeight).toBe(100)
    expect(r.nextState?.currentUnit).toBe('kg')
    expect(evaluate(DB_PRESS, state(50), sets(45, [8, 8, 8]), 50).nextState?.reasonSummary).toBe('Lighter restart done. Back to 50 lb ea next time.')
  })

  it('reads assisted lifts the other way round', () => {
    const light = evaluate(ASSISTED, state(50), sets(55, [8, 8, 8]), 50)
    expect([light.outcome, light.nextState?.currentTargetDisplayWeight]).toEqual(['hold', 50])
    expect(light.nextState?.reasonSummary).toBe('Lighter restart done. Back to 50 lb assist next time.')
    const asBefore = evaluate(ASSISTED, state(50), sets(50, [8, 8, 8]), 50)
    expect([asBefore.outcome, asBefore.nextState?.currentTargetDisplayWeight]).toEqual(['increase', 45])
  })

  it('leaves an off day frozen as before', () => {
    expect(evaluate(SQUAT, state(225), sets(205, [8, 8, 8]), 225, 'lb', true).outcome).toBe('frozen')
  })

  it('without the field behaves exactly as before', () => {
    const r = evaluate(SQUAT, state(225), sets(205, [8, 8, 8]))
    expect(r.outcome).toBe('increase')
  })
})
