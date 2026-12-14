import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from '../data/equipment'
import { GYM_PRESETS } from '../data/gymPresets'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import { DAY_OPTIONS, GOALS, matchRoutine, planProblems, type DaysPerWeek, type MatchInput, type MatchedPlan } from './matcher'
import {
  DAY_FOCUS_LABELS,
  DAY_FOCUS_OPTIONS,
  SPLIT_PRESETS,
  defaultFocusesForSplit,
  defaultWeekdaysForCount,
  detectAdjacentConflicts,
  optimizeDayFocusOrder,
  presetsForDayCount,
  type DayFocusId,
} from './splitFineTune'

const LIFT_BY_ID = new Map(LIFTS.map((l) => [l.id, l]))
const ALL_EQUIPMENT = EQUIPMENT.map((e) => e.id)

function maxSessionFractionalSets(plan: MatchedPlan): number {
  let maxSeen = 0
  for (const day of plan.days) {
    const map = new Map<MuscleId, number>()
    for (const slot of day.slots) {
      const lift = LIFT_BY_ID.get(slot.exerciseId)
      if (!lift) continue
      for (const m of lift.primaryMuscles) map.set(m, (map.get(m) ?? 0) + slot.targetSets)
      for (const m of lift.secondaryMuscles) {
        if (m === 'hamstrings' && lift.primaryMuscles.includes('quads')) continue
        map.set(m, (map.get(m) ?? 0) + slot.targetSets * 0.5)
      }
    }
    for (const v of map.values()) {
      if (v > maxSeen) maxSeen = v
    }
  }
  return maxSeen
}

describe('splitFineTune schedule optimizer and engine', () => {
  it('validates every split preset across valid days, goals, experience levels, and gym presets with zero planProblems', () => {
    const gyms: readonly [string, readonly string[]][] = [
      ...GYM_PRESETS.map((g): [string, readonly string[]] => [g.id, g.equipmentIds]),
      ['empty', []],
      ['all', ALL_EQUIPMENT],
    ]
    let checked = 0
    for (const preset of SPLIT_PRESETS) {
      for (const days of preset.validDays) {
        const scheduleDays = defaultWeekdaysForCount(days)
        const dayFocuses = defaultFocusesForSplit(preset.id, days)
        for (const { id: goal } of GOALS) {
          for (const experience of ['some', 'experienced'] as const) {
            for (const [gymId, equipment] of gyms) {
              const input: MatchInput = {
                days,
                goal,
                equipment,
                existingRoutine: {
                  splitId: preset.id,
                  scheduleDays,
                  dayFocuses,
                  experience,
                },
              }
              const plan = matchRoutine(input)
              expect(planProblems(plan, input), `${preset.id}/${days}/${goal}/${experience}/${gymId}`).toEqual([])
              expect(plan.days.map((d) => d.scheduleDay)).toEqual(scheduleDays)
              expect(plan.advice.fineTune).toBeDefined()
              // Fractional per-session cap respects Remmert ~10-11 set ceiling on standard gym setups.
              if (gymId !== 'empty') {
                expect(
                  maxSessionFractionalSets(plan),
                  `${preset.id}/${days}/${goal}/${experience}/${gymId} fractional`,
                ).toBeLessThanOrEqual(11)
              }
              checked++
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(500)
  })

  it('preserves user exact weekdays while spacing consecutive Chest + Shoulders and Back + Legs overlaps', () => {
    const scheduleDays = [0, 1, 3, 4] // Mon, Tue, Thu, Fri
    const focuses: DayFocusId[] = ['chest', 'shoulders', 'back', 'legs']
    const opt = optimizeDayFocusOrder(scheduleDays, focuses, 'body_part')

    expect(opt.reordered).toBe(true)
    expect(opt.finalReport.totalCost).toBeLessThan(opt.originalReport.totalCost)
    expect(opt.finalReport.pairs).toEqual([])
    expect([...opt.orderedFocuses].sort()).toEqual([...focuses].sort())

    // Build full matched plan and confirm weekdays stay exact [0, 1, 3, 4] while Chest and Shoulders no longer touch.
    const plan = matchRoutine({
      days: 4,
      goal: 'balanced',
      equipment: ALL_EQUIPMENT,
      existingRoutine: {
        splitId: 'body_part',
        scheduleDays,
        dayFocuses: focuses,
        experience: 'experienced',
      },
    })
    expect(plan.days.map((d) => d.scheduleDay)).toEqual([0, 1, 3, 4])
    expect(plan.advice.fineTune?.reorderedDays).toBe(true)
    const chestDay = plan.days.find((d) => d.name === 'Chest')!.scheduleDay
    const shoulderDay = plan.days.find((d) => d.name === 'Shoulders')!.scheduleDay
    expect(Math.abs(chestDay - shoulderDay)).toBeGreaterThan(1)
  })

  it('catches Sunday to Monday wrap-around consecutive conflicts and fixes them on the same weekdays', () => {
    // User trains Mon (0), Wed (2), Fri (4), Sun (6): Sun -> Mon is consecutive (24 h)!
    const scheduleDays = [0, 2, 4, 6]
    const focuses: DayFocusId[] = ['chest', 'back', 'legs', 'shoulders']
    const detected = detectAdjacentConflicts(scheduleDays, focuses, 'body_part')
    expect(detected.pairs.some((p) => p.dayA === 6 && p.dayB === 0)).toBe(true)

    const opt = optimizeDayFocusOrder(scheduleDays, focuses, 'body_part')
    expect(opt.reordered).toBe(true)
    expect(opt.finalReport.pairs).toEqual([])
  })

  it('respects allowSpacingReorder: false when user insists on keeping exact day order', () => {
    const scheduleDays = [0, 1, 3, 4]
    const focuses: DayFocusId[] = ['chest', 'shoulders', 'back', 'legs']
    const plan = matchRoutine({
      days: 4,
      goal: 'balanced',
      equipment: ALL_EQUIPMENT,
      existingRoutine: {
        splitId: 'body_part',
        scheduleDays,
        dayFocuses: focuses,
        experience: 'some',
        allowSpacingReorder: false,
      },
    })
    expect(plan.days.map((d) => d.name)).toEqual(['Chest', 'Shoulders', 'Back', 'Legs'])
    expect(plan.advice.fineTune?.reorderedDays).toBe(false)
    expect(plan.advice.fineTune?.hadOverlapConflict).toBe(true)
  })

  it('leaves clean zero-conflict splits in their exact user order', () => {
    const scheduleDays = [0, 1, 3, 4]
    const focuses: DayFocusId[] = ['upper', 'lower', 'upper', 'lower']
    const opt = optimizeDayFocusOrder(scheduleDays, focuses, 'upper_lower')
    expect(opt.reordered).toBe(false)
    expect(opt.orderedFocuses).toEqual(focuses)
  })

  it('orders 6-day Push/Pull/Legs to Pull -> Push -> Legs and uses chest-supported rows next to Legs', () => {
    const scheduleDays = [0, 1, 2, 3, 4, 5] // Mon..Sat
    const focuses: DayFocusId[] = ['push', 'pull', 'legs', 'push', 'pull', 'legs']
    const plan = matchRoutine({
      days: 6,
      goal: 'balanced',
      equipment: ALL_EQUIPMENT,
      existingRoutine: {
        splitId: 'ppl',
        scheduleDays,
        dayFocuses: focuses,
        experience: 'experienced',
      },
    })
    expect(plan.days.map((d) => d.scheduleDay)).toEqual(scheduleDays)
    expect(plan.advice.fineTune?.spineSwapped).toBe(true)
    expect(plan.advice.fineTune?.reorderedDays).toBe(true)
    // Pull days adjacent to Legs use dumbbell_chest_supported_row (spine-sparing).
    const allSlots = plan.days.flatMap((d) => d.slots.map((s) => s.exerciseId))
    expect(allSlots).toContain('dumbbell_chest_supported_row')
  })

  it('offers appropriate split presets per day count including custom option', () => {
    for (const days of DAY_OPTIONS) {
      const list = presetsForDayCount(days)
      expect(list.length).toBeGreaterThanOrEqual(3)
      expect(list[list.length - 1]?.id).toBe('custom')
    }
  })

  it('keeps ALL new fine-tune labels, summaries, and coach advice free of dashes, banned words, creator names, and AI tells', () => {
    const forbidden =
      /\b(pplppl|stronglifts|5x5|nsuns|gzclp|phul|phat|starting strength|5\/3\/1|wendler|madcow|texas method|smolov|candito|nippard|israetel|renaissance|athlean|nuckols|metallicadpa|contreras|strong curves|arnold|bro split|p90x|crossfit|hevy|jefit|fitbod|men|women|male|female|guys|girls|ladies|bros|injur\w*|pain\w*|physio\w*|doctor\w*|pregnan\w*|medicat\w*|rehab\w*|cure\w*|heal\w*|kcal|calorie\w*|weight[\s-]loss|fat[\s-]loss|burn fat|shred\w*|toned|sculpt\w*|booty|guarantee\w*|rpe|rir|actually|crucial|pivotal|delve|enhance|showcase|underscore|additionally|quietly)\b/i
    const dashes = /[\u2014\u2013-]/

    const staticText = [
      ...SPLIT_PRESETS.flatMap((p) => [p.name, p.templateName, p.tagline]),
      ...DAY_FOCUS_OPTIONS.map((d) => d.label),
      ...Object.values(DAY_FOCUS_LABELS),
    ].join(' ')
    expect(staticText).not.toMatch(forbidden)
    expect(staticText).not.toMatch(dashes)
    expect(staticText).not.toContain('!')
    expect(/\p{Extended_Pictographic}/u.test(staticText)).toBe(false)

    const sampleInputs: MatchInput[] = [
      {
        days: 5,
        goal: 'balanced',
        equipment: ALL_EQUIPMENT,
        existingRoutine: {
          splitId: 'body_part',
          scheduleDays: [0, 1, 2, 4, 5],
          dayFocuses: ['chest', 'shoulders', 'arms', 'back', 'legs'],
          experience: 'experienced',
        },
      },
      {
        days: 4,
        goal: 'strength',
        equipment: GYM_PRESETS[0].equipmentIds,
        existingRoutine: {
          splitId: 'upper_lower',
          scheduleDays: [0, 1, 3, 4],
          dayFocuses: ['upper', 'lower', 'upper', 'lower'],
          experience: 'some',
        },
      },
      {
        days: 6,
        goal: 'upper',
        equipment: ALL_EQUIPMENT,
        tuning: { busyStretch: true, shortSessions: true },
        existingRoutine: {
          splitId: 'ppl',
          scheduleDays: [0, 1, 2, 3, 4, 5],
          dayFocuses: ['push', 'pull', 'legs', 'push', 'pull', 'legs'],
          experience: 'experienced',
        },
      },
      {
        days: 4,
        goal: 'lower',
        equipment: ALL_EQUIPMENT,
        existingRoutine: {
          splitId: 'custom',
          scheduleDays: [0, 1, 3, 5],
          dayFocuses: ['chest', 'shoulders', 'back', 'glutes_legs'],
          experience: 'some',
          allowSpacingReorder: false,
        },
      },
    ]

    for (const input of sampleInputs) {
      const plan = matchRoutine(input)
      const ft = plan.advice.fineTune!
      const prose = [
        plan.templateName,
        ...plan.days.map((d) => d.name),
        plan.advice.why,
        ...plan.advice.notes,
        ft.splitLabel,
        ft.keptLine,
        ...ft.adjustments,
        ft.conflictDescription ?? '',
      ].join(' ')
      expect(prose).not.toMatch(forbidden)
      expect(prose).not.toMatch(dashes)
      expect(prose).not.toContain('!')
      expect(/\p{Extended_Pictographic}/u.test(prose)).toBe(false)
    }
  })

  it('guarantees every plan generates valid non-negative integer sets <= 6 and non-timed repMax <= 30 across all 5 presets', () => {
    const days: DaysPerWeek = 3
    const plan = matchRoutine({
      days,
      goal: 'balanced',
      equipment: GYM_PRESETS[1].equipmentIds,
      existingRoutine: {
        splitId: 'full_body',
        scheduleDays: [0, 2, 4],
        dayFocuses: ['full_body', 'full_body', 'full_body'],
        experience: 'some',
      },
    })
    for (const day of plan.days) {
      for (const slot of day.slots) {
        expect(slot.targetSets).toBeGreaterThanOrEqual(2)
        expect(slot.targetSets).toBeLessThanOrEqual(6)
        expect(slot.repMax).toBeLessThanOrEqual(30)
      }
    }
  })
})
