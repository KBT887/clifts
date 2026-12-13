import { describe, expect, it } from 'vitest'
import type { GymProfile } from '../db/schema'
import {
  cleanTrainingBlock,
  createTrainingBlock,
  easyWeekHoldSeconds,
  easyWeekSets,
  easyWeekWeight,
  getBlockStatus,
  localMondayIso,
  type TrainingBlock,
} from './trainingBlock'

const COMMERCIAL_GYM: GymProfile = {
  id: 'commercial',
  name: 'Commercial Gym',
  equipmentIds: ['barbell', 'dumbbell', 'cable'],
  barWeightLb: 45,
  barWeightKg: 20,
  platesLb: [45, 35, 25, 10, 5, 2.5],
  platesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
  dumbbellWeightsLb: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100],
  dumbbellWeightsKg: [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 30, 35, 40],
  autoWarmupSets: true,
}

const localDate = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0)

describe('localMondayIso & createTrainingBlock', () => {
  it('anchors any weekday to its local Monday YYYY-MM-DD', () => {
    // 2026-04-06 is Monday, 2026-04-12 is Sunday
    expect(localMondayIso(localDate(2026, 4, 6))).toBe('2026-04-06')
    expect(localMondayIso(localDate(2026, 4, 9))).toBe('2026-04-06')
    expect(localMondayIso(localDate(2026, 4, 12))).toBe('2026-04-06')
    expect(localMondayIso(localDate(2026, 4, 13))).toBe('2026-04-13')
  })

  it('creates a block starting on local Monday', () => {
    expect(createTrainingBlock(4, localDate(2026, 4, 10))).toEqual({
      lengthWeeks: 4,
      startWeekIso: '2026-04-06',
    })
  })
})

describe('getBlockStatus cycles and rollover', () => {
  it('tracks 4-week cycle and auto-rolls over from Week 4 to Block 2 Week 1', () => {
    const block = createTrainingBlock(4, localDate(2026, 4, 6))

    expect(getBlockStatus(block, localDate(2026, 4, 8))).toMatchObject({
      active: true,
      cycle: 1,
      weekNumber: 1,
      lengthWeeks: 4,
      isEasyWeek: false,
      isPlannedEasyWeek: false,
      override: null,
      currentWeekIso: '2026-04-06',
      weeksUntilEasy: 3,
    })

    expect(getBlockStatus(block, localDate(2026, 4, 20))).toMatchObject({
      cycle: 1,
      weekNumber: 3,
      isEasyWeek: false,
      weeksUntilEasy: 1,
    })

    // Week 4 = planned easy week
    expect(getBlockStatus(block, localDate(2026, 4, 27))).toMatchObject({
      cycle: 1,
      weekNumber: 4,
      isEasyWeek: true,
      isPlannedEasyWeek: true,
      weeksUntilEasy: 0,
    })

    // Next Monday rolls cleanly into Block 2, Week 1
    expect(getBlockStatus(block, localDate(2026, 5, 4))).toMatchObject({
      cycle: 2,
      weekNumber: 1,
      isEasyWeek: false,
      isPlannedEasyWeek: false,
      weeksUntilEasy: 3,
    })
  })

  it('tracks 5-week and 6-week cycles cleanly', () => {
    const b5 = createTrainingBlock(5, localDate(2026, 3, 2))
    // Week 5 starts 28 days later = 2026-03-30 (across DST transition too)
    expect(getBlockStatus(b5, localDate(2026, 3, 30))).toMatchObject({
      cycle: 1,
      weekNumber: 5,
      lengthWeeks: 5,
      isEasyWeek: true,
      isPlannedEasyWeek: true,
      weeksUntilEasy: 0,
    })
    expect(getBlockStatus(b5, localDate(2026, 4, 6))).toMatchObject({
      cycle: 2,
      weekNumber: 1,
      isEasyWeek: false,
      weeksUntilEasy: 4,
    })

    const b6 = createTrainingBlock(6, localDate(2026, 3, 2))
    expect(getBlockStatus(b6, localDate(2026, 4, 6))).toMatchObject({
      cycle: 1,
      weekNumber: 6,
      lengthWeeks: 6,
      isEasyWeek: true,
      isPlannedEasyWeek: true,
      weeksUntilEasy: 0,
    })
    expect(getBlockStatus(b6, localDate(2026, 4, 13))).toMatchObject({
      cycle: 2,
      weekNumber: 1,
      isEasyWeek: false,
      weeksUntilEasy: 5,
    })
  })

  it('clamps elapsed weeks to 0 if device clock is earlier than startWeekIso', () => {
    const block: TrainingBlock = { lengthWeeks: 4, startWeekIso: '2026-05-04' }
    expect(getBlockStatus(block, localDate(2026, 4, 6))).toMatchObject({
      cycle: 1,
      weekNumber: 1,
      isEasyWeek: false,
      weeksUntilEasy: 3,
    })
  })

  it('applies Take easy week now override only for overrideWeekIso and expires next Monday', () => {
    const block: TrainingBlock = {
      lengthWeeks: 4,
      startWeekIso: '2026-04-06',
      easyWeekOverride: 'now',
      overrideWeekIso: '2026-04-13',
    }
    // During week 2 (2026-04-13..19), override forces easy week
    expect(getBlockStatus(block, localDate(2026, 4, 15))).toMatchObject({
      cycle: 1,
      weekNumber: 2,
      isEasyWeek: true,
      isPlannedEasyWeek: false,
      override: 'now',
      weeksUntilEasy: 0,
    })
    // Next Monday (2026-04-20), override automatically expires -> back to build week 3
    expect(getBlockStatus(block, localDate(2026, 4, 20))).toMatchObject({
      cycle: 1,
      weekNumber: 3,
      isEasyWeek: false,
      isPlannedEasyWeek: false,
      override: null,
      weeksUntilEasy: 1,
    })
  })

  it('applies Skip easy week override only for overrideWeekIso and expires next Monday', () => {
    const block: TrainingBlock = {
      lengthWeeks: 4,
      startWeekIso: '2026-04-06',
      easyWeekOverride: 'skip',
      overrideWeekIso: '2026-04-27',
    }
    // Week 4 is planned easy week, but skipped for 2026-04-27
    expect(getBlockStatus(block, localDate(2026, 4, 29))).toMatchObject({
      cycle: 1,
      weekNumber: 4,
      isEasyWeek: false,
      isPlannedEasyWeek: true,
      override: 'skip',
      weeksUntilEasy: 0,
    })
    // Next Monday rolls to Block 2 Week 1 with expired override
    expect(getBlockStatus(block, localDate(2026, 5, 4))).toMatchObject({
      cycle: 2,
      weekNumber: 1,
      isEasyWeek: false,
      isPlannedEasyWeek: false,
      override: null,
      weeksUntilEasy: 3,
    })
  })

  it('returns null when block is null, undefined, or invalid', () => {
    expect(getBlockStatus(null, localDate(2026, 4, 6))).toBeNull()
    expect(getBlockStatus(undefined, localDate(2026, 4, 6))).toBeNull()
  })
})

describe('easyWeekSets, easyWeekWeight, easyWeekHoldSeconds', () => {
  it('trims sets by 1 with a safe floor', () => {
    expect(easyWeekSets(5)).toBe(4)
    expect(easyWeekSets(4)).toBe(3)
    expect(easyWeekSets(3)).toBe(2)
    expect(easyWeekSets(2)).toBe(2)
    expect(easyWeekSets(1)).toBe(1)
  })

  it('rounds ~85% barbell weight to active gym plates and floors at empty bar', () => {
    expect(easyWeekWeight(200, 'external', COMMERCIAL_GYM, 'lb', 'barbell')).toBe(170)
    expect(easyWeekWeight(185, 'external', COMMERCIAL_GYM, 'lb', 'barbell')).toBe(155)
    // Empty bar floor (45 lb / 20 kg)
    expect(easyWeekWeight(45, 'external', COMMERCIAL_GYM, 'lb', 'barbell')).toBe(45)
    expect(easyWeekWeight(50, 'external', COMMERCIAL_GYM, 'lb', 'barbell')).toBe(45)
    expect(easyWeekWeight(20, 'external', COMMERCIAL_GYM, 'kg', 'barbell')).toBe(20)
    expect(easyWeekWeight(100, 'external', COMMERCIAL_GYM, 'kg', 'barbell')).toBe(85)
  })

  it('rounds ~85% dumbbell and cable weights cleanly and respects lightest dumbbell', () => {
    expect(easyWeekWeight(50, 'external', COMMERCIAL_GYM, 'lb', 'dumbbell')).toBe(40)
    expect(easyWeekWeight(40, 'external', COMMERCIAL_GYM, 'lb', 'dumbbell')).toBe(35)
    expect(easyWeekWeight(5, 'external', COMMERCIAL_GYM, 'lb', 'dumbbell')).toBe(5)
    expect(easyWeekWeight(2.5, 'external', COMMERCIAL_GYM, 'kg', 'dumbbell')).toBe(2.5)
    expect(easyWeekWeight(60, 'external', COMMERCIAL_GYM, 'lb', 'cable')).toBe(50)
    expect(easyWeekWeight(100, 'external', COMMERCIAL_GYM, 'lb', 'machine')).toBe(85)
  })

  it('handles bodyweight_plus_extra and assisted safely', () => {
    expect(easyWeekWeight(25, 'bodyweight_plus_extra', COMMERCIAL_GYM, 'lb', 'bodyweight')).toBe(0)
    expect(easyWeekWeight(0, 'bodyweight_plus_extra', COMMERCIAL_GYM, 'lb', 'bodyweight')).toBe(0)
    expect(easyWeekWeight(80, 'assisted', COMMERCIAL_GYM, 'lb', 'machine')).toBe(80)
  })

  it('scales timed holds to ~80% rounded to nearest 5 s with a 15 s floor', () => {
    expect(easyWeekHoldSeconds(60)).toBe(50)
    expect(easyWeekHoldSeconds(45)).toBe(35)
    expect(easyWeekHoldSeconds(30)).toBe(25)
    expect(easyWeekHoldSeconds(20)).toBe(15)
    expect(easyWeekHoldSeconds(15)).toBe(15)
    expect(easyWeekHoldSeconds(10)).toBe(10)
    expect(easyWeekHoldSeconds(0)).toBe(0)
  })
})

describe('cleanTrainingBlock sanitization', () => {
  it('accepts valid blocks and normalizes startWeekIso to Monday', () => {
    expect(cleanTrainingBlock({ lengthWeeks: 4, startWeekIso: '2026-04-08' })).toEqual({
      lengthWeeks: 4,
      startWeekIso: '2026-04-06',
    })
    expect(
      cleanTrainingBlock({
        lengthWeeks: 6,
        startWeekIso: '2026-04-06',
        easyWeekOverride: 'now',
        overrideWeekIso: '2026-04-15',
      }),
    ).toEqual({
      lengthWeeks: 6,
      startWeekIso: '2026-04-06',
      easyWeekOverride: 'now',
      overrideWeekIso: '2026-04-13',
    })
  })

  it('drops invalid overrides while keeping valid block fields', () => {
    expect(
      cleanTrainingBlock({
        lengthWeeks: 5,
        startWeekIso: '2026-04-06',
        easyWeekOverride: 'deload',
        overrideWeekIso: '2026-04-06',
      }),
    ).toEqual({
      lengthWeeks: 5,
      startWeekIso: '2026-04-06',
    })
    expect(
      cleanTrainingBlock({
        lengthWeeks: 5,
        startWeekIso: '2026-04-06',
        easyWeekOverride: 'now',
      }),
    ).toEqual({
      lengthWeeks: 5,
      startWeekIso: '2026-04-06',
    })
  })

  it('rejects invalid lengthWeeks, bad dates, and non-objects', () => {
    expect(cleanTrainingBlock(null)).toBeNull()
    expect(cleanTrainingBlock(undefined)).toBeNull()
    expect(cleanTrainingBlock('4')).toBeNull()
    expect(cleanTrainingBlock([])).toBeNull()
    expect(cleanTrainingBlock({ lengthWeeks: 3, startWeekIso: '2026-04-06' })).toBeNull()
    expect(cleanTrainingBlock({ lengthWeeks: 7, startWeekIso: '2026-04-06' })).toBeNull()
    expect(cleanTrainingBlock({ lengthWeeks: 4, startWeekIso: '2026-02-30' })).toBeNull()
    expect(cleanTrainingBlock({ lengthWeeks: 4, startWeekIso: 'not-a-date' })).toBeNull()
  })
})
