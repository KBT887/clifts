import { beforeEach, describe, expect, it } from 'vitest'
import { availableEquipment, canDo } from './equipment'
import { GYM_PRESETS } from './gymPresets'
import { LIFTS } from './lifts'
import {
  MORE_PLANS,
  adaptCatalogPlan,
  estimateCatalogMinutes,
  filterCatalogPlans,
  type AdaptedCatalogPlan,
} from './morePlans'
import { listRoutines, replacePlan, seedBuiltInLifts } from '../db'
import { db } from '../db/schema'

const LIFT_BY_ID = new Map(LIFTS.map((l) => [l.id, l]))

const COMMERCIAL_GYM = GYM_PRESETS.find((g) => g.id === 'gym_commercial')!
const HOME_GYM = GYM_PRESETS.find((g) => g.id === 'gym_home')!
const TRAVEL_GYM = GYM_PRESETS.find((g) => g.id === 'gym_travel')!
const BODYWEIGHT_GYM = { id: 'gym_bodyweight', name: 'Bodyweight only', equipmentIds: [] as string[] }

function assertNoUnusableLifts(adapted: AdaptedCatalogPlan, equipmentIds: readonly string[], label: string) {
  const available = availableEquipment(equipmentIds)
  expect(adapted.days.length, `${label}: day count`).toBe(adapted.plan.days.length)
  for (const day of adapted.days) {
    expect(day.slots.length, `${label} / ${day.name}: non-empty day`).toBeGreaterThan(0)
    const seen = new Set<string>()
    day.slots.forEach((slot, index) => {
      expect(slot.order, `${label} / ${day.name} slot ${index}: order`).toBe(index)
      const lift = LIFT_BY_ID.get(slot.exerciseId)
      expect(lift, `${label} / ${day.name}: known lift ${slot.exerciseId}`).toBeDefined()
      expect(canDo(lift!, available), `${label} / ${day.name}: canDo(${slot.exerciseId})`).toBe(true)
      expect(seen.has(slot.exerciseId), `${label} / ${day.name}: duplicate ${slot.exerciseId}`).toBe(false)
      seen.add(slot.exerciseId)
    })
  }
  for (const swap of adapted.swaps) {
    expect(LIFT_BY_ID.has(swap.from), `${label}: swap.from ${swap.from}`).toBe(true)
    if (swap.to !== null) {
      const target = LIFT_BY_ID.get(swap.to)
      expect(target, `${label}: swap.to ${swap.to}`).toBeDefined()
      expect(canDo(target!, available), `${label}: canDo(swap.to=${swap.to})`).toBe(true)
      expect(swap.to, `${label}: swap changes lift`).not.toBe(swap.from)
    }
  }
}

describe('MORE_PLANS catalog structure', () => {
  it('holds 8 distinct plans spanning 2 to 6 days per week', () => {
    expect(MORE_PLANS).toHaveLength(8)
    const ids = MORE_PLANS.map((p) => p.id)
    const names = MORE_PLANS.map((p) => p.name.toLowerCase())
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
    const dayCounts = new Set(MORE_PLANS.map((p) => p.daysPerWeek))
    for (const d of [2, 3, 4, 5, 6] as const) {
      expect(dayCounts.has(d), `missing ${d}-day plan`).toBe(true)
    }
  })

  it('uses only valid lift ids from LIFTS with no duplicate lifts within a day', () => {
    for (const plan of MORE_PLANS) {
      for (const day of plan.days) {
        expect(day.slots.length, `${plan.id} / ${day.name}`).toBeGreaterThanOrEqual(5)
        const seen = new Set<string>()
        for (const slot of day.slots) {
          expect(LIFT_BY_ID.has(slot.exerciseId), `${plan.id} / ${day.name}: unknown lift ${slot.exerciseId}`).toBe(true)
          expect(seen.has(slot.exerciseId), `${plan.id} / ${day.name}: duplicate ${slot.exerciseId}`).toBe(false)
          seen.add(slot.exerciseId)
        }
      }
    }
  })

  it('assigns valid unique scheduleDays (0..6) and unique day names <= 40 chars per plan', () => {
    for (const plan of MORE_PLANS) {
      expect(plan.days.length, plan.id).toBe(plan.daysPerWeek)
      const seenDays = new Set<number>()
      const seenNames = new Set<string>()
      for (const day of plan.days) {
        expect(Number.isInteger(day.scheduleDay), `${plan.id} / ${day.name}`).toBe(true)
        expect(day.scheduleDay, `${plan.id} / ${day.name}`).toBeGreaterThanOrEqual(0)
        expect(day.scheduleDay, `${plan.id} / ${day.name}`).toBeLessThanOrEqual(6)
        expect(seenDays.has(day.scheduleDay), `${plan.id}: duplicate day ${day.scheduleDay}`).toBe(false)
        seenDays.add(day.scheduleDay)

        const trimmed = day.name.trim()
        expect(trimmed.length, `${plan.id}: empty day name`).toBeGreaterThan(0)
        expect(trimmed.length, `${plan.id} / ${day.name}: > 40 chars`).toBeLessThanOrEqual(40)
        expect(seenNames.has(trimmed.toLowerCase()), `${plan.id}: duplicate day name ${day.name}`).toBe(false)
        seenNames.add(trimmed.toLowerCase())
      }
    }
  })

  it('keeps sets, rep ranges, and rest times inside sensible training bounds', () => {
    for (const plan of MORE_PLANS) {
      for (const day of plan.days) {
        for (const slot of day.slots) {
          expect(Number.isInteger(slot.targetSets)).toBe(true)
          expect(slot.targetSets).toBeGreaterThanOrEqual(2)
          expect(slot.targetSets).toBeLessThanOrEqual(5)
          expect(Number.isInteger(slot.repMin)).toBe(true)
          expect(Number.isInteger(slot.repMax)).toBe(true)
          expect(slot.repMin).toBeGreaterThanOrEqual(4)
          expect(slot.repMin).toBeLessThanOrEqual(slot.repMax)
          expect(slot.repMax).toBeLessThanOrEqual(25)
          expect(Number.isInteger(slot.restSeconds)).toBe(true)
          expect(slot.restSeconds).toBeGreaterThanOrEqual(60)
          expect(slot.restSeconds).toBeLessThanOrEqual(240)
        }
      }
    }
  })

  it('keeps Dumbbells Only, 3 days free of barbell, cable, and machine lifts', () => {
    const dbPlan = MORE_PLANS.find((p) => p.name === 'Dumbbells Only, 3 days')
    expect(dbPlan).toBeDefined()
    const allowedEquipment = new Set(['dumbbells', 'flat_bench', 'adjustable_bench'])
    for (const day of dbPlan!.days) {
      for (const slot of day.slots) {
        const lift = LIFT_BY_ID.get(slot.exerciseId)!
        expect(['dumbbell', 'bodyweight'], `${day.name}: ${lift.id}`).toContain(lift.equipment)
        for (const req of lift.requiredEquipment) {
          expect(allowedEquipment.has(req), `${day.name}: ${lift.id} requires ${req}`).toBe(true)
        }
      }
    }
  })

  it('runs Dumbbells Only, 3 days with zero swaps on Travel Gym and Commercial Gym', () => {
    const dbPlan = MORE_PLANS.find((p) => p.name === 'Dumbbells Only, 3 days')!
    expect(adaptCatalogPlan(dbPlan, TRAVEL_GYM, LIFTS).swaps).toEqual([])
    expect(adaptCatalogPlan(dbPlan, COMMERCIAL_GYM, LIFTS).swaps).toEqual([])
  })
})

describe('adaptCatalogPlan', () => {
  it('keeps every plan intact with 0 swaps and 0 unusable lifts for Commercial Gym', () => {
    for (const plan of MORE_PLANS) {
      const adapted = adaptCatalogPlan(plan, COMMERCIAL_GYM, LIFTS)
      expect(adapted.swaps, plan.id).toEqual([])
      assertNoUnusableLifts(adapted, COMMERCIAL_GYM.equipmentIds, `Commercial / ${plan.id}`)
    }
  })

  it('swaps cleanly for Home Gym across every plan with 0 unusable lifts', () => {
    for (const plan of MORE_PLANS) {
      const adapted = adaptCatalogPlan(plan, HOME_GYM, LIFTS)
      assertNoUnusableLifts(adapted, HOME_GYM.equipmentIds, `Home / ${plan.id}`)
    }
    const ppl = MORE_PLANS.find((p) => p.id === 'ppl_3')!
    const adaptedPpl = adaptCatalogPlan(ppl, HOME_GYM, LIFTS)
    expect(adaptedPpl.swaps.length).toBeGreaterThan(0)
  })

  it('swaps cleanly for Travel Gym across every plan with 0 unusable lifts', () => {
    for (const plan of MORE_PLANS) {
      const adapted = adaptCatalogPlan(plan, TRAVEL_GYM, LIFTS)
      assertNoUnusableLifts(adapted, TRAVEL_GYM.equipmentIds, `Travel / ${plan.id}`)
    }
    const strength = MORE_PLANS.find((p) => p.id === 'strength_focus_3')!
    const adaptedStrength = adaptCatalogPlan(strength, TRAVEL_GYM, LIFTS)
    expect(adaptedStrength.swaps.length).toBeGreaterThan(0)
  })

  it('swaps cleanly for Bodyweight-only gym across every plan with 0 unusable lifts', () => {
    for (const plan of MORE_PLANS) {
      const adapted = adaptCatalogPlan(plan, BODYWEIGHT_GYM, LIFTS)
      assertNoUnusableLifts(adapted, BODYWEIGHT_GYM.equipmentIds, `Bodyweight / ${plan.id}`)
      expect(adapted.swaps.length, `Bodyweight / ${plan.id}: swaps recorded`).toBeGreaterThan(0)
    }
  })

  it('prefers the closest available lift sharing primaryMuscles[0] and records { from, to } swaps', () => {
    const pushPull = MORE_PLANS.find((p) => p.id === 'push_pull_4')!
    const adapted = adaptCatalogPlan(pushPull, TRAVEL_GYM, LIFTS)

    const squatSwap = adapted.swaps.find((s) => s.dayName === 'Push A' && s.from === 'barbell_back_squat')
    expect(squatSwap).toBeDefined()
    expect(squatSwap!.to).not.toBeNull()
    expect(LIFT_BY_ID.get(squatSwap!.to!)!.primaryMuscles[0]).toBe('quads')

    const benchSwap = adapted.swaps.find((s) => s.dayName === 'Push A' && s.from === 'barbell_bench_press')
    expect(benchSwap).toEqual({ dayName: 'Push A', from: 'barbell_bench_press', to: 'dumbbell_bench_press' })

    const pushdownSwap = adapted.swaps.find((s) => s.dayName === 'Push A' && s.from === 'cable_triceps_pushdown')
    expect(pushdownSwap).toEqual({
      dayName: 'Push A',
      from: 'cable_triceps_pushdown',
      to: 'dumbbell_overhead_triceps_extension',
    })
  })

  it('is deterministic and never mutates the input plan', () => {
    const plan = MORE_PLANS.find((p) => p.id === 'upper_lower_4')!
    const snapshot = JSON.stringify(plan)
    const first = adaptCatalogPlan(plan, HOME_GYM, LIFTS)
    const second = adaptCatalogPlan(plan, HOME_GYM, LIFTS)
    expect(first).toEqual(second)
    expect(JSON.stringify(plan)).toBe(snapshot)
  })

  it('skips hidden lifts when an alternative exists and falls back cleanly when all lifts are hidden', () => {
    const plan = MORE_PLANS.find((p) => p.id === 'upper_lower_4')!
    const hidden = new Set(['barbell_bench_press', 'barbell_back_squat'])
    const adapted = adaptCatalogPlan(plan, COMMERCIAL_GYM, LIFTS, hidden)
    assertNoUnusableLifts(adapted, COMMERCIAL_GYM.equipmentIds, 'Commercial hidden')
    const picked = adapted.days.flatMap((d) => d.slots.map((s) => s.exerciseId))
    expect(picked).not.toContain('barbell_bench_press')
    expect(picked).not.toContain('barbell_back_squat')
    expect(adapted.swaps.some((s) => s.from === 'barbell_bench_press' && s.to !== null)).toBe(true)

    // Safe fallback: when every lift is hidden, the original doable plan lifts remain usable (zero empty days).
    const allHidden = new Set(LIFTS.map((l) => l.id))
    const fallback = adaptCatalogPlan(plan, COMMERCIAL_GYM, LIFTS, allHidden)
    assertNoUnusableLifts(fallback, COMMERCIAL_GYM.equipmentIds, 'Commercial all hidden')
    expect(fallback.days.every((d) => d.slots.length >= 5)).toBe(true)
  })
})

describe('filtering, duration estimates, copy guard, and DB save', () => {
  beforeEach(async () => {
    await db.open()
    await Promise.all(db.tables.map((t) => t.clear()))
    await seedBuiltInLifts()
  })

  it('filters catalog plans cleanly by days bucket', () => {
    expect(filterCatalogPlans(MORE_PLANS, 'all')).toHaveLength(MORE_PLANS.length)
    const twoThree = filterCatalogPlans(MORE_PLANS, '2-3')
    const four = filterCatalogPlans(MORE_PLANS, '4')
    const fiveSix = filterCatalogPlans(MORE_PLANS, '5-6')

    expect(twoThree.length).toBeGreaterThan(0)
    expect(four.length).toBeGreaterThan(0)
    expect(fiveSix.length).toBeGreaterThan(0)
    expect(twoThree.every((p) => p.daysPerWeek <= 3)).toBe(true)
    expect(four.every((p) => p.daysPerWeek === 4)).toBe(true)
    expect(fiveSix.every((p) => p.daysPerWeek >= 5)).toBe(true)
    expect(twoThree.length + four.length + fiveSix.length).toBe(MORE_PLANS.length)
  })

  it('formats sensible session minute ranges for every plan', () => {
    for (const plan of MORE_PLANS) {
      const text = estimateCatalogMinutes(plan.days)
      expect(text, plan.id).toMatch(/^\d+\u2013\d+ min$/)
      const [low, high] = text.match(/^(\d+)\u2013(\d+) min$/)!.slice(1).map(Number)
      expect(low, plan.id).toBeGreaterThanOrEqual(20)
      expect(high, plan.id).toBeGreaterThan(low)
      expect(high, plan.id).toBeLessThanOrEqual(90)
    }
  })

  it('keeps all catalog copy free of trademarked program names, creator names, gender labels, medical claims, emojis, and exclamation marks', () => {
    const forbidden =
      /\b(pplppl|stronglifts|5x5|nsuns|gzclp|phul|phat|starting strength|5\/3\/1|wendler|madcow|texas method|smolov|candito|nippard|israetel|renaissance|athlean|nuckols|metallicadpa|contreras|strong curves|arnold|bro split|p90x|crossfit|hevy|jefit|fitbod|men|women|male|female|guys|girls|ladies|bros|injur\w*|pain\w*|physio\w*|doctor\w*|pregnan\w*|medicat\w*|rehab\w*|cure\w*|heal\w*|kcal|calorie\w*|weight[\s-]loss|fat[\s-]loss|burn fat|shred\w*|toned|sculpt\w*|booty|guarantee\w*|rpe|rir)\b/i

    // Sanity check that the guard itself catches forbidden words.
    expect('StrongLifts 5x5 for women injury guarantee').toMatch(forbidden)

    for (const plan of MORE_PLANS) {
      const allCopy = [plan.id, plan.name, plan.summary, ...plan.days.map((d) => d.name)].join(' ')
      expect(allCopy, plan.id).not.toMatch(forbidden)
      expect(allCopy, `${plan.id}: exclamation mark`).not.toContain('!')
      expect(/\p{Extended_Pictographic}/u.test(allCopy), `${plan.id}: emoji`).toBe(false)
    }
  })

  it('produces PlanDay arrays accepted by replacePlan across all gym presets', async () => {
    const plan = MORE_PLANS.find((p) => p.id === 'push_pull_4')!
    for (const gym of [COMMERCIAL_GYM, HOME_GYM, TRAVEL_GYM, BODYWEIGHT_GYM]) {
      const adapted = adaptCatalogPlan(plan, gym, LIFTS)
      const saved = await replacePlan(adapted.days, {
        daysPerWeek: plan.daysPerWeek,
        focus: plan.focus,
        equipment: [...gym.equipmentIds],
      })
      expect(saved).toHaveLength(4)
      expect((await listRoutines()).map((r) => r.name)).toEqual(['Push A', 'Pull A', 'Push B', 'Pull B'])
    }
  })
})
