import { beforeEach, describe, expect, it } from 'vitest'
import { createCustomLift, saveRoutine, seedBuiltInLifts, updateCustomLift } from '../db'
import { db, type Exercise, type GymProfile, type LoggedSet } from '../db/schema'
import { liftPrs, liftSeries, metricFor, newRecord, type SetRow } from './analytics'
import {
  applyResetConfirm,
  dismissResetConfirm,
  evaluateProgression,
  weightFromHistory,
} from './progression'
import { setRecords } from './setRecords'
import {
  formatHoldClock,
  formatSeconds,
  formatSetScore,
  formatTargetRange,
  isTimedLift,
} from './timed'
import { makeStoredWeight, type Unit } from './units'

const GYM: GymProfile = {
  id: 'gym_1',
  name: 'Commercial Gym',
  equipmentIds: ['dumbbells', 'pull_up_bar'],
  barWeightLb: 45,
  barWeightKg: 20,
  platesLb: [45, 35, 25, 10, 5, 2.5],
  platesKg: [20, 15, 10, 5, 2.5, 1.25],
  dumbbellWeightsLb: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60],
  dumbbellWeightsKg: [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30],
  autoWarmupSets: true,
}

const PLANK: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'> = {
  id: 'forearm_plank',
  equipment: 'bodyweight',
  loadMode: 'bodyweight_plus_extra',
  progressionCategory: 'isolation',
  trackingMode: 'seconds',
}

const CARRY: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'> = {
  id: 'dumbbell_farmers_carry',
  equipment: 'dumbbell',
  loadMode: 'external',
  progressionCategory: 'isolation',
  trackingMode: 'seconds',
}

const mkSet = (
  weight: number,
  reps: number,
  at = '2026-04-01T10:00:00Z',
  over: Partial<LoggedSet> & { unit?: Unit } = {},
): LoggedSet => {
  const { unit, ...rest } = over
  return {
    id: `s_${Math.random()}`,
    sessionId: at.slice(0, 10),
    exerciseId: 'forearm_plank',
    repRangeKey: '30-60',
    setOrder: 1,
    setType: 'working',
    ...makeStoredWeight(weight, unit ?? 'lb'),
    reps,
    isOffDayFrozen: false,
    completedAt: at,
    ...rest,
  }
}

describe('timed helpers', () => {
  it('defaults isTimedLift to false when trackingMode is absent or reps', () => {
    expect(isTimedLift(undefined)).toBe(false)
    expect(isTimedLift(null)).toBe(false)
    expect(isTimedLift({})).toBe(false)
    expect(isTimedLift({ trackingMode: 'reps' })).toBe(false)
    expect(isTimedLift({ trackingMode: 'seconds' })).toBe(true)
  })

  it('formats seconds consistently across boundary edge cases', () => {
    expect(formatSeconds(0)).toBe('0s')
    expect(formatSeconds(5)).toBe('5s')
    expect(formatSeconds(45)).toBe('45s')
    expect(formatSeconds(59)).toBe('59s')
    expect(formatSeconds(60)).toBe('1:00')
    expect(formatSeconds(75)).toBe('1:15')
    expect(formatSeconds(120)).toBe('2:00')
    expect(formatSeconds(-10)).toBe('0s')
    expect(formatSeconds(Number.NaN)).toBe('0s')
    expect(formatSeconds(44.6)).toBe('45s')
  })

  it('formats the live hold timer clock as m:ss', () => {
    expect(formatHoldClock(0)).toBe('0:00')
    expect(formatHoldClock(18)).toBe('0:18')
    expect(formatHoldClock(60)).toBe('1:00')
    expect(formatHoldClock(75)).toBe('1:15')
    expect(formatHoldClock(-4)).toBe('0:00')
  })

  it('formats target ranges differently for timed vs rep lifts', () => {
    expect(formatTargetRange(30, 60, true)).toBe('30–60s')
    expect(formatTargetRange(45, 45, true)).toBe('45s')
    expect(formatTargetRange(8, 12, false)).toBe('8–12')
    expect(formatTargetRange(5, 5, false)).toBe('5')
  })

  it('formats set scores cleanly for bodyweight, weighted, and rep sets', () => {
    expect(formatSetScore(0, 'lb', 45, true)).toBe('BW × 45s')
    expect(formatSetScore(40, 'lb', 75, true)).toBe('40 lb × 1:15')
    expect(formatSetScore(40, 'lb', 60, true, CARRY)).toBe('40 lb ea × 1:00')
    expect(formatSetScore(10, 'lb', 45, true, PLANK)).toBe('BW + 10 lb × 45s')
    expect(formatSetScore(185, 'lb', 8, false)).toBe('185 lb × 8')
    expect(formatSetScore(null, 'kg', 30, true)).toBe('— kg × 30s')
  })
})

describe('timed lift progression', () => {
  const slot = { targetSets: 3, repMin: 30, repMax: 60 }

  it('increases load on weighted farmer carry when hitting 60s across all sets, without reps wording', () => {
    const sets = [mkSet(45, 60), mkSet(45, 60), mkSet(45, 60)]
    const res = evaluateProgression({
      exercise: CARRY,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_1',
      prevState: null,
      loggedSets: sets,
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(50)
    expect(res.nextState?.reasonSummary).toContain('1:00')
    expect(res.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')
  })

  it('adds load on bodyweight+extra plank when hitting 60s across all sets, without reps wording', () => {
    const sets = [mkSet(0, 60), mkSet(0, 60), mkSet(0, 60)]
    const res = evaluateProgression({
      exercise: PLANK,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_1',
      prevState: null,
      loggedSets: sets,
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('increase')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(2.5)
    expect(res.nextState?.reasonSummary).toContain('bodyweight')
    expect(res.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')
  })

  it('holds weight and prompts more seconds when holding 45s inside 30–60s', () => {
    const sets = [mkSet(0, 45), mkSet(0, 45), mkSet(0, 40)]
    const res = evaluateProgression({
      exercise: PLANK,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_1',
      prevState: null,
      loggedSets: sets,
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('hold')
    expect(res.nextState?.currentTargetDisplayWeight).toBe(0)
    expect(res.nextState?.reasonSummary).toContain('45s')
    expect(res.nextState?.reasonSummary).toContain('seconds')
    expect(res.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')
  })

  it('uses clean seconds wording on single miss, two-session reset prompt, apply and dismiss', () => {
    const first = evaluateProgression({
      exercise: PLANK,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_1',
      prevState: null,
      loggedSets: [mkSet(10, 20), mkSet(10, 25), mkSet(10, 20)],
      isOffDayFrozen: false,
    })
    expect(first.outcome).toBe('miss')
    expect(first.nextState?.reasonSummary).toContain('30s')
    expect(first.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')

    const second = evaluateProgression({
      exercise: PLANK,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_2',
      prevState: first.nextState,
      loggedSets: [mkSet(10, 20), mkSet(10, 20), mkSet(10, 20)],
      isOffDayFrozen: false,
    })
    expect(second.outcome).toBe('reset_pending')
    expect(second.nextState?.reasonSummary).toContain('30s')
    expect(second.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')

    const applied = applyResetConfirm(second.nextState!, PLANK, slot, GYM, 'lb')
    expect(applied.reasonSummary.toLowerCase()).not.toContain('rep')

    const dismissed = dismissResetConfirm(second.nextState!, 'lb', PLANK)
    expect(dismissed.reasonSummary.toLowerCase()).not.toContain('rep')
  })

  it('expands timed ceiling in seconds when small dumbbell carry jump exceeds 12%', () => {
    const sets = [mkSet(20, 60), mkSet(20, 60), mkSet(20, 60)]
    const res = evaluateProgression({
      exercise: CARRY,
      slot,
      gym: GYM,
      unit: 'lb',
      sessionId: 'sess_1',
      prevState: null,
      loggedSets: sets,
      isOffDayFrozen: false,
    })
    expect(res.outcome).toBe('bonus_reps')
    expect(res.nextState?.tempRepMaxBonus).toBe(10)
    expect(res.nextState?.reasonSummary).toContain('1:10')
    expect(res.nextState?.reasonSummary.toLowerCase()).not.toContain('rep')
  })

  it('never uses Epley e1RM in weightFromHistory for timed external lifts', () => {
    expect(weightFromHistory([mkSet(40, 10)], CARRY, slot, GYM, 'lb')).toBeNull()
  })
})

describe('timed lift analytics and set records', () => {
  it('returns seconds metric for both bodyweight and external timed lifts', () => {
    expect(metricFor(PLANK)).toBe('seconds')
    expect(metricFor(CARRY)).toBe('seconds')
    expect(metricFor({ loadMode: 'external' })).toBe('e1rm')
    expect(metricFor({ loadMode: 'bodyweight_plus_extra' })).toBe('reps')
  })

  it('charts max hold duration per session and never computes Epley e1RM on weighted carries', () => {
    const rows: SetRow[] = [
      mkSet(40, 10, '2026-04-01T10:00:00Z'),
      mkSet(40, 45, '2026-04-01T10:05:00Z'),
      mkSet(40, 70, '2026-04-08T10:00:00Z'),
      mkSet(40, 90, '2026-04-08T10:05:00Z', { setType: 'warmup' }),
    ]
    expect(liftSeries(rows, CARRY, 'lb').map((p) => p.value)).toEqual([45, 70])
  })

  it('reports Longest hold PR and newRecord with seconds metric, never Best e1RM or Most reps', () => {
    const prior = [mkSet(40, 45, '2026-04-01T10:00:00Z')]
    const current = [mkSet(45, 65, '2026-04-08T10:00:00Z')]
    const prs = liftPrs([...prior, ...current], CARRY, 'lb')
    expect(prs.map((p) => p.label)).toEqual(['Longest hold', 'Heaviest set'])
    expect(prs[0]).toMatchObject({ label: 'Longest hold', value: 65, suffix: 's' })
    expect(newRecord(current, prior, CARRY, 'lb')).toEqual({ metric: 'seconds', value: 65 })

    const liveMarks = setRecords(
      prior,
      [{ id: 'd1', setType: 'working', weight: 40, unit: 'lb', reps: 60, completed: true }],
      CARRY,
      'lb',
    )
    expect(liveMarks.get('d1')).toBe('seconds')
  })
})

describe('timed lift persistence and validation', () => {
  beforeEach(async () => {
    await db.open()
    await Promise.all(db.tables.map((t) => t.clear()))
    await seedBuiltInLifts()
  })

  it('creates, updates, and schedules custom and built-in timed lifts with 1..600s ranges', async () => {
    const wallSit = await createCustomLift({
      name: 'Wall sit',
      equipment: 'bodyweight',
      requiredEquipment: [],
      loadMode: 'bodyweight_plus_extra',
      progressionCategory: 'isolation',
      primaryMuscles: ['quads'],
      trackingMode: 'seconds',
    })
    expect(wallSit.trackingMode).toBe('seconds')
    expect(wallSit.defaultRepRange).toEqual({ min: 30, max: 60 })

    const routine = await saveRoutine({
      name: 'Core & holds',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'forearm_plank', order: 0, targetSets: 3, repMin: 30, repMax: 60, restSeconds: 60 },
        { exerciseId: wallSit.id, order: 1, targetSets: 3, repMin: 45, repMax: 90, restSeconds: 60 },
      ],
    })
    expect(routine.slots).toHaveLength(2)

    await expect(
      saveRoutine({
        name: 'Too long',
        scheduleDays: [],
        slots: [{ exerciseId: 'forearm_plank', order: 0, targetSets: 3, repMin: 30, repMax: 605, restSeconds: 60 }],
      }),
    ).rejects.toThrow(/600/)

    const switched = await updateCustomLift(wallSit.id, { trackingMode: 'reps' })
    expect(switched.trackingMode).toBeUndefined()
    expect(switched.defaultRepRange).toEqual({ min: 10, max: 15 })
  })
})
