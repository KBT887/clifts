/**
 * Exhaustive proof for the deterministic routine matcher (run via `npm run test:proof`).
 *
 * - What is exhausted: every subset of all 21 equipment items in EQUIPMENT (2^21 = 2,097,152
 *   checklists) crossed with all 5 day options (2, 3, 4, 5, 6) and all 4 goals (balanced, upper,
 *   lower, strength), through the real exported `matchRoutine`.
 * - Plan count: 2,097,152 x 20 = 41,943,040 plans. Every plan is checked by BOTH `planProblems`
 *   and an independent brute-force checker that shares no code with `planProblems`, `canDo`, or
 *   `availableEquipment` (re-deriving equipment availability and `adjustable_bench => flat_bench`
 *   directly from raw `EQUIPMENT` and `LIFTS`).
 * - Duration: 163.68s (163.99s total Vitest wall time; 256,245 plans/sec; observed lifts/day 3..6).
 * - Sampled instead: none (zero reduction and zero sampling; 100% of the 41,943,040-plan space is
 *   exhausted).
 * - Not covered here: custom user lifts added at runtime outside the 72 built-in catalog lifts,
 *   equipment array permutations / duplicate ids / unknown ids (covered in `src/lib/matcher.test.ts`),
 *   and programming-volume quality assertions on the commercial preset (covered in `src/lib/matcher.test.ts`).
 */
import { describe, expect, it } from 'vitest'
import { EQUIPMENT, type EquipmentId } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import {
  DAY_OPTIONS,
  GOALS,
  MAX_LIFTS_PER_DAY,
  MIN_LIFTS_PER_DAY,
  matchRoutine,
  planProblems,
  type DaysPerWeek,
  type GoalId,
  type MatchedPlan,
} from './matcher'

const RAW_EQUIPMENT_IDS: readonly EquipmentId[] = EQUIPMENT.map((e) => e.id)
const RAW_EQUIPMENT_SET = new Set<string>(RAW_EQUIPMENT_IDS)
const RAW_LIFTS = new Map(LIFTS.map((l) => [l.id, l]))
const COMBOS: readonly { days: DaysPerWeek; goal: GoalId }[] = DAY_OPTIONS.flatMap((days) =>
  GOALS.map(({ id: goal }) => ({ days, goal })),
)

/**
 * Independent brute-force validator. Does not call `planProblems`, `canDo`, or `availableEquipment`.
 * Returns the first violation message, or null when valid.
 */
function independentCheck(plan: MatchedPlan, expectedDays: number, have: ReadonlySet<string>): string | null {
  if (plan.days.length !== expectedDays) return `day count ${plan.days.length} !== ${expectedDays}`

  let scheduleMask = 0
  for (let d = 0; d < plan.days.length; d++) {
    const day = plan.days[d]
    const name = day.name.trim().toLowerCase()
    if (name === '') return `day ${d} has empty name`
    for (let k = 0; k < d; k++) {
      if (plan.days[k].name.trim().toLowerCase() === name) return `duplicate day name "${day.name}"`
    }

    const sd = day.scheduleDay
    if (!Number.isInteger(sd) || sd < 0 || sd > 6) return `scheduleDay ${sd} out of 0..6`
    const bit = 1 << sd
    if (scheduleMask & bit) return `duplicate scheduleDay ${sd}`
    scheduleMask |= bit

    const slots = day.slots
    if (slots.length < MIN_LIFTS_PER_DAY || slots.length > MAX_LIFTS_PER_DAY) {
      return `${day.name}: lift count ${slots.length} outside ${MIN_LIFTS_PER_DAY}..${MAX_LIFTS_PER_DAY}`
    }

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]
      if (slot.order !== i) return `${day.name} slot ${i}: order ${slot.order} !== ${i}`

      const lift = RAW_LIFTS.get(slot.exerciseId)
      if (!lift) return `${day.name} slot ${i}: unknown exerciseId ${slot.exerciseId}`

      const reqs = lift.requiredEquipment
      for (let r = 0; r < reqs.length; r++) {
        if (!have.has(reqs[r])) return `${day.name} slot ${i}: ${slot.exerciseId} requires unchecked ${reqs[r]}`
      }

      for (let k = 0; k < i; k++) {
        if (slots[k].exerciseId === slot.exerciseId) return `${day.name}: duplicate lift ${slot.exerciseId}`
      }

      if (!Number.isInteger(slot.targetSets) || slot.targetSets < 1 || slot.targetSets > 6) {
        return `${day.name} slot ${i}: targetSets ${slot.targetSets} outside 1..6`
      }
      if (
        !Number.isInteger(slot.repMin) ||
        !Number.isInteger(slot.repMax) ||
        slot.repMin < 1 ||
        slot.repMin > slot.repMax ||
        slot.repMax > 30
      ) {
        return `${day.name} slot ${i}: bad reps ${slot.repMin}-${slot.repMax}`
      }
      if (!Number.isInteger(slot.restSeconds) || slot.restSeconds < 30 || slot.restSeconds > 300) {
        return `${day.name} slot ${i}: restSeconds ${slot.restSeconds} outside 30..300`
      }
    }
  }

  for (let s = 0; s < plan.swaps.length; s++) {
    const swap = plan.swaps[s]
    if (!RAW_LIFTS.has(swap.wantedId)) return `swap ${s}: unknown wantedId ${swap.wantedId}`
    if (swap.gotId !== null) {
      const got = RAW_LIFTS.get(swap.gotId)
      if (!got) return `swap ${s}: unknown gotId ${swap.gotId}`
      for (let r = 0; r < got.requiredEquipment.length; r++) {
        if (!have.has(got.requiredEquipment[r])) return `swap ${s}: gotId ${swap.gotId} needs ${got.requiredEquipment[r]}`
      }
    }
  }

  return null
}

describe('exhaustive 41,943,040-plan matcher proof', () => {
  it('validates all 2^21 equipment checklists x 20 (days x goal) combinations', () => {
    const nEquip = RAW_EQUIPMENT_IDS.length
    expect(nEquip).toBe(21)
    const totalChecklists = 1 << nEquip
    const expectedTotalPlans = totalChecklists * COMBOS.length
    expect(expectedTotalPlans).toBe(41_943_040)

    const startMs = performance.now()
    let checkedPlans = 0
    let minLiftsSeen = Infinity
    let maxLiftsSeen = 0
    const checklist: string[] = []
    const have = new Set<string>()

    for (let mask = 0; mask < totalChecklists; mask++) {
      checklist.length = 0
      have.clear()
      for (let bit = 0; bit < nEquip; bit++) {
        if (mask & (1 << bit)) {
          const id = RAW_EQUIPMENT_IDS[bit]
          checklist.push(id)
          if (RAW_EQUIPMENT_SET.has(id)) have.add(id)
        }
      }
      // Independently derived rule: adjustable bench covers flat bench lifts.
      if (have.has('adjustable_bench')) have.add('flat_bench')

      for (let c = 0; c < COMBOS.length; c++) {
        const { days, goal } = COMBOS[c]
        const input = { days, goal, equipment: checklist }
        const plan = matchRoutine(input)

        const problems = planProblems(plan, input)
        if (problems.length > 0) {
          throw new Error(`planProblems failed for mask=${mask} days=${days} goal=${goal}: ${problems.join('; ')}`)
        }

        const independentErr = independentCheck(plan, days, have)
        if (independentErr !== null) {
          throw new Error(`independentCheck failed for mask=${mask} days=${days} goal=${goal}: ${independentErr}`)
        }

        for (let d = 0; d < plan.days.length; d++) {
          const len = plan.days[d].slots.length
          if (len < minLiftsSeen) minLiftsSeen = len
          if (len > maxLiftsSeen) maxLiftsSeen = len
        }
        checkedPlans++
      }
    }

    const elapsedSec = (performance.now() - startMs) / 1000
    const rate = Math.round(checkedPlans / elapsedSec)
    console.log(
      `[matcher proof] verified ${checkedPlans.toLocaleString()} plans across ${totalChecklists.toLocaleString()} checklists in ${elapsedSec.toFixed(2)}s (${rate.toLocaleString()} plans/sec; lifts/day ${minLiftsSeen}..${maxLiftsSeen})`,
    )

    expect(checkedPlans).toBe(41_943_040)
    expect(minLiftsSeen).toBeGreaterThanOrEqual(MIN_LIFTS_PER_DAY)
    expect(maxLiftsSeen).toBeLessThanOrEqual(MAX_LIFTS_PER_DAY)
  }, 600_000)
})
