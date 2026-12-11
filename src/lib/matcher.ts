import { availableEquipment, canDo } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import { TEMPLATES, type TemplateSlot, type WeeklyTemplate } from '../data/templates'
import type { Exercise, PlanDay, RoutineSlot } from '../db/schema'

export const GOALS = [
  { id: 'balanced', name: 'Balanced strength and size' },
  { id: 'upper', name: 'Upper-body priority' },
  { id: 'lower', name: 'Lower-body and glute priority' },
  { id: 'strength', name: 'Pure barbell strength' },
] as const
export type GoalId = (typeof GOALS)[number]['id']

export const DAY_OPTIONS = [2, 3, 4, 5, 6] as const
export type DaysPerWeek = (typeof DAY_OPTIONS)[number]

export interface MatchInput {
  days: DaysPerWeek
  goal: GoalId
  /** A Gym Profile's checked equipment ids. Read only through availableEquipment / canDo. */
  equipment: readonly string[]
}

/** A lift the template wanted that this gym cannot do. `gotId` is null when the slot was dropped. */
export interface Swap {
  dayName: string
  wantedId: string
  gotId: string | null
}

export interface MatchedPlan {
  templateId: string
  templateName: string
  /** One entry per training day, `days.length === input.days`, each on its own `scheduleDay` (0 = Monday). */
  days: PlanDay[]
  swaps: Swap[]
}

export const MIN_LIFTS_PER_DAY = 3
export const MAX_LIFTS_PER_DAY = 6

export type Emphasis = 'none' | 'upper' | 'lower' | 'strength'

export interface SelectionRow {
  days: DaysPerWeek
  goal: GoalId
  templateId: string
  dayIndices: readonly number[]
  scheduleDays: readonly number[]
  emphasis: Emphasis
  reason: string
}

export const SELECTION_TABLE: readonly SelectionRow[] = [
  {
    days: 2, goal: 'balanced', templateId: 'full_body_3', dayIndices: [0, 1], scheduleDays: [0, 3], emphasis: 'none',
    reason: 'Two full-body days spaced across the week cover every major pattern twice.',
  },
  {
    days: 2, goal: 'upper', templateId: 'full_body_3', dayIndices: [0, 1], scheduleDays: [0, 3], emphasis: 'upper',
    reason: 'Two full-body days add upper-body working sets while keeping lower work steady.',
  },
  {
    days: 2, goal: 'lower', templateId: 'full_body_3', dayIndices: [0, 1], scheduleDays: [0, 3], emphasis: 'lower',
    reason: 'Two full-body days add squat, hinge and glute sets while maintaining upper strength.',
  },
  {
    days: 2, goal: 'strength', templateId: 'full_body_3', dayIndices: [0, 1], scheduleDays: [0, 3], emphasis: 'strength',
    reason: 'Two full-body days open with heavy 5-8 barbell compounds and long rest.',
  },
  {
    days: 3, goal: 'balanced', templateId: 'full_body_3', dayIndices: [0, 1, 2], scheduleDays: [0, 2, 4], emphasis: 'none',
    reason: 'Three alternating full-body sessions train every major muscle group three times weekly.',
  },
  {
    days: 3, goal: 'upper', templateId: 'full_body_3', dayIndices: [0, 1, 2], scheduleDays: [0, 2, 4], emphasis: 'upper',
    reason: 'Three full-body sessions shift extra working sets toward chest, back and shoulders.',
  },
  {
    days: 3, goal: 'lower', templateId: 'full_body_3', dayIndices: [0, 1, 2], scheduleDays: [0, 2, 4], emphasis: 'lower',
    reason: 'Three full-body sessions shift extra working sets toward quads, hamstrings and glutes.',
  },
  {
    days: 3, goal: 'strength', templateId: 'full_body_3', dayIndices: [0, 1, 2], scheduleDays: [0, 2, 4], emphasis: 'strength',
    reason: 'Three full-body sessions open each day with a heavy 5-8 barbell squat, deadlift or press.',
  },
  {
    days: 4, goal: 'balanced', templateId: 'upper_lower_4', dayIndices: [0, 1, 2, 3], scheduleDays: [0, 1, 3, 4], emphasis: 'none',
    reason: 'Four-day upper/lower split hits every major muscle group twice weekly inside 10-18 sets.',
  },
  {
    days: 4, goal: 'upper', templateId: 'upper_lower_4', dayIndices: [0, 1, 2, 3], scheduleDays: [0, 1, 3, 4], emphasis: 'upper',
    reason: 'Four-day upper/lower split raises upper-body set volume and trims lower volume to maintenance.',
  },
  {
    days: 4, goal: 'lower', templateId: 'lower_glute_4', dayIndices: [0, 1, 2, 3], scheduleDays: [0, 1, 3, 5], emphasis: 'none',
    reason: 'Dedicated lower/glute split spreads three leg and hip sessions around twice-weekly upper work.',
  },
  {
    days: 4, goal: 'strength', templateId: 'pure_strength_4', dayIndices: [0, 1, 2, 3], scheduleDays: [0, 1, 3, 4], emphasis: 'none',
    reason: 'Dedicated barbell strength split opens each day with squat, bench, deadlift or overhead press at 5-8.',
  },
  {
    days: 5, goal: 'balanced', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 3, 4], scheduleDays: [0, 1, 2, 4, 5], emphasis: 'none',
    reason: 'Push-Pull-Legs plus Upper/Lower gives every major muscle group two balanced exposures weekly.',
  },
  {
    days: 5, goal: 'upper', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 3, 4], scheduleDays: [0, 1, 2, 4, 5], emphasis: 'upper',
    reason: 'Five-day PPL/Upper-Lower adds working sets across Push, Pull and Upper while keeping Legs lean.',
  },
  {
    days: 5, goal: 'lower', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 3, 4], scheduleDays: [0, 1, 2, 4, 5], emphasis: 'lower',
    reason: 'Five-day PPL/Upper-Lower adds quad, hamstring and glute volume across Legs and Lower days.',
  },
  {
    days: 5, goal: 'strength', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 3, 4], scheduleDays: [0, 1, 2, 4, 5], emphasis: 'strength',
    reason: 'Five-day PPL/Upper-Lower opens every session with a heavy 5-8 barbell compound lift.',
  },
  {
    days: 6, goal: 'balanced', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 5, 6, 7], scheduleDays: [0, 1, 2, 3, 4, 5], emphasis: 'none',
    reason: 'Six-day Push-Pull-Legs trains every major muscle group twice weekly inside 10-18 sets.',
  },
  {
    days: 6, goal: 'upper', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 5, 6, 7], scheduleDays: [0, 1, 2, 3, 4, 5], emphasis: 'upper',
    reason: 'Six-day Push-Pull-Legs boosts pressing, pulling and arm volume across four upper days.',
  },
  {
    days: 6, goal: 'lower', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 5, 6, 7], scheduleDays: [0, 1, 2, 3, 4, 5], emphasis: 'lower',
    reason: 'Six-day Push-Pull-Legs boosts quad, hamstring and glute volume across both Legs days.',
  },
  {
    days: 6, goal: 'strength', templateId: 'ppl_ul_5_6', dayIndices: [0, 1, 2, 5, 6, 7], scheduleDays: [0, 1, 2, 3, 4, 5], emphasis: 'strength',
    reason: 'Six-day Push-Pull-Legs opens every Push, Pull and Legs session with a 5-8 barbell compound.',
  },
]

const UPPER_PRIORITY = new Set<MuscleId>(['chest', 'upper_back', 'lats', 'shoulders', 'biceps', 'triceps'])
const LOWER_PRIORITY = new Set<MuscleId>(['quads', 'hamstrings', 'glutes'])

const LIFT_BY_ID: ReadonlyMap<string, Exercise> = new Map(LIFTS.map((l) => [l.id, l]))

const LIFTS_BY_PRIMARY: ReadonlyMap<MuscleId, readonly Exercise[]> = (() => {
  const byPrimary = new Map<MuscleId, Exercise[]>()
  for (const lift of LIFTS) {
    const primary = lift.primaryMuscles[0]
    let list = byPrimary.get(primary)
    if (!list) {
      list = []
      byPrimary.set(primary, list)
    }
    list.push(lift)
  }
  return byPrimary
})()

const TEMPLATE_BY_ID: ReadonlyMap<string, WeeklyTemplate> = new Map(TEMPLATES.map((t) => [t.id, t]))

interface ResolvedSlot {
  wantedId: string
  candidates: readonly Exercise[]
  primaryCatalog: readonly Exercise[]
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
}

interface ResolvedDay {
  name: string
  scheduleDay: number
  slots: readonly ResolvedSlot[]
}

interface ResolvedPlan {
  templateId: string
  templateName: string
  days: readonly ResolvedDay[]
}

function applyEmphasis(slot: TemplateSlot, slotIndex: number, wanted: Exercise, emphasis: Emphasis): {
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
} {
  let { targetSets, repMin, repMax, restSeconds } = slot
  const primary = wanted.primaryMuscles[0]
  if (emphasis === 'upper') {
    if (UPPER_PRIORITY.has(primary)) targetSets = Math.min(6, targetSets + 1)
    else if (LOWER_PRIORITY.has(primary)) targetSets = Math.max(2, targetSets - 1)
  } else if (emphasis === 'lower') {
    if (LOWER_PRIORITY.has(primary)) targetSets = Math.min(6, targetSets + 1)
    else if (UPPER_PRIORITY.has(primary)) targetSets = Math.max(2, targetSets - 1)
  } else if (emphasis === 'strength') {
    if (slotIndex === 0) {
      targetSets = Math.min(6, Math.max(4, targetSets))
      repMin = 5
      repMax = 8
      restSeconds = 180
    } else if (wanted.progressionCategory !== 'isolation' && repMin >= 8) {
      repMin = 6
      repMax = 10
      restSeconds = Math.max(restSeconds, 150)
    }
  }
  return { targetSets, repMin, repMax, restSeconds }
}

// Pre-resolve the 20 (days, goal) specs once; equipment fitting runs cleanly on top.
const RESOLVED_BY_DAYS_GOAL: Record<DaysPerWeek, Record<GoalId, ResolvedPlan>> = (() => {
  const table = {} as Record<DaysPerWeek, Record<GoalId, ResolvedPlan>>
  for (const row of SELECTION_TABLE) {
    const template = TEMPLATE_BY_ID.get(row.templateId)
    if (!template) throw new Error(`Unknown template id: ${row.templateId}`)
    const days: ResolvedDay[] = row.dayIndices.map((dayIdx, i) => {
      const day = template.days[dayIdx]
      if (!day) throw new Error(`Invalid day index ${dayIdx} for template ${row.templateId}`)
      const slots: ResolvedSlot[] = day.slots.map((s, slotIdx) => {
        const candidates = s.lifts.map((id) => {
          const lift = LIFT_BY_ID.get(id)
          if (!lift) throw new Error(`Unknown lift id ${id} in template ${row.templateId}`)
          return lift
        })
        const wanted = candidates[0]
        const primary = wanted.primaryMuscles[0]
        const adjusted = applyEmphasis(s, slotIdx, wanted, row.emphasis)
        return {
          wantedId: wanted.id,
          candidates,
          primaryCatalog: LIFTS_BY_PRIMARY.get(primary) ?? [],
          ...adjusted,
        }
      })
      return { name: day.name, scheduleDay: row.scheduleDays[i], slots }
    })
    if (!table[row.days]) table[row.days] = {} as Record<GoalId, ResolvedPlan>
    table[row.days][row.goal] = { templateId: template.id, templateName: template.name, days }
  }
  return table
})()

function hasLift(slots: readonly RoutineSlot[], id: string): boolean {
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].exerciseId === id) return true
  }
  return false
}

/** Pure and deterministic: the same input always gives the same plan, and no slot needs equipment the gym lacks. */
export function matchRoutine(input: MatchInput): MatchedPlan {
  const resolved = RESOLVED_BY_DAYS_GOAL[input.days]?.[input.goal]
  if (!resolved) throw new Error(`Unsupported schedule or goal: ${String(input.days)} days, ${String(input.goal)}.`)

  const available = availableEquipment(input.equipment)
  const days: PlanDay[] = []
  const swaps: Swap[] = []

  for (let d = 0; d < resolved.days.length; d++) {
    const day = resolved.days[d]
    const slots: RoutineSlot[] = []

    for (let s = 0; s < day.slots.length; s++) {
      const spec = day.slots[s]
      let chosen: Exercise | null = null

      for (let c = 0; c < spec.candidates.length; c++) {
        const candidate = spec.candidates[c]
        if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
          chosen = candidate
          break
        }
      }

      if (!chosen) {
        for (let c = 0; c < spec.primaryCatalog.length; c++) {
          const candidate = spec.primaryCatalog[c]
          if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
            chosen = candidate
            break
          }
        }
      }

      if (chosen) {
        slots.push({
          exerciseId: chosen.id,
          order: slots.length,
          targetSets: spec.targetSets,
          repMin: spec.repMin,
          repMax: spec.repMax,
          restSeconds: spec.restSeconds,
        })
        if (chosen.id !== spec.wantedId) {
          swaps.push({ dayName: day.name, wantedId: spec.wantedId, gotId: chosen.id })
        }
      } else {
        swaps.push({ dayName: day.name, wantedId: spec.wantedId, gotId: null })
      }
    }

    // Safety net if a future template edit drops a day below MIN_LIFTS_PER_DAY on a sparse checklist.
    if (slots.length < MIN_LIFTS_PER_DAY) {
      for (let i = 0; i < LIFTS.length && slots.length < MIN_LIFTS_PER_DAY; i++) {
        const candidate = LIFTS[i]
        if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
          slots.push({
            exerciseId: candidate.id,
            order: slots.length,
            targetSets: 3,
            repMin: candidate.defaultRepRange.min,
            repMax: candidate.defaultRepRange.max,
            restSeconds: candidate.defaultRestSeconds,
          })
        }
      }
    }

    days.push({ name: day.name, scheduleDay: day.scheduleDay, slots })
  }

  return {
    templateId: resolved.templateId,
    templateName: resolved.templateName,
    days,
    swaps,
  }
}

/** Everything wrong with a plan for this input; an empty list means valid. */
export function planProblems(plan: MatchedPlan, input: MatchInput): string[] {
  const problems: string[] = []
  const available = availableEquipment(input.equipment)

  if (plan.days.length !== input.days) {
    problems.push(`Expected ${input.days} training days, got ${plan.days.length}.`)
  }

  let seenScheduleMask = 0
  const trimmedNames: string[] = []

  for (let d = 0; d < plan.days.length; d++) {
    const day = plan.days[d]
    const label = day.name.trim() || `Day ${d + 1}`

    if (day.name.trim() === '') {
      problems.push(`Day ${d + 1} has an empty name.`)
    } else {
      const normalized = day.name.trim().toLowerCase()
      let dupName = false
      for (let k = 0; k < trimmedNames.length; k++) {
        if (trimmedNames[k] === normalized) {
          dupName = true
          break
        }
      }
      if (dupName) problems.push(`Duplicate day name "${day.name.trim()}".`)
      else trimmedNames.push(normalized)
    }

    if (!Number.isInteger(day.scheduleDay) || day.scheduleDay < 0 || day.scheduleDay > 6) {
      problems.push(`${label}: scheduleDay ${day.scheduleDay} is outside 0..6.`)
    } else {
      const bit = 1 << day.scheduleDay
      if (seenScheduleMask & bit) {
        problems.push(`${label}: scheduleDay ${day.scheduleDay} is used by more than one day.`)
      } else {
        seenScheduleMask |= bit
      }
    }

    if (day.slots.length < MIN_LIFTS_PER_DAY || day.slots.length > MAX_LIFTS_PER_DAY) {
      problems.push(`${label}: has ${day.slots.length} lifts (must be ${MIN_LIFTS_PER_DAY}..${MAX_LIFTS_PER_DAY}).`)
    }

    for (let i = 0; i < day.slots.length; i++) {
      const slot = day.slots[i]
      if (slot.order !== i) {
        problems.push(`${label} slot ${i}: order is ${slot.order}, expected ${i}.`)
      }

      const lift = LIFT_BY_ID.get(slot.exerciseId)
      if (!lift) {
        problems.push(`${label} slot ${i}: unknown exerciseId "${slot.exerciseId}".`)
      } else if (!canDo(lift, available)) {
        problems.push(`${label} slot ${i}: "${slot.exerciseId}" requires equipment the gym does not have.`)
      }

      for (let k = 0; k < i; k++) {
        if (day.slots[k].exerciseId === slot.exerciseId) {
          problems.push(`${label}: lift "${slot.exerciseId}" appears more than once.`)
          break
        }
      }

      if (!Number.isInteger(slot.targetSets) || slot.targetSets < 1 || slot.targetSets > 6) {
        problems.push(`${label} slot ${i}: targetSets ${slot.targetSets} is outside 1..6.`)
      }
      if (
        !Number.isInteger(slot.repMin) ||
        !Number.isInteger(slot.repMax) ||
        slot.repMin < 1 ||
        slot.repMin > slot.repMax ||
        slot.repMax > 30
      ) {
        problems.push(`${label} slot ${i}: rep range ${slot.repMin}-${slot.repMax} is invalid (must be 1 <= repMin <= repMax <= 30).`)
      }
      if (!Number.isInteger(slot.restSeconds) || slot.restSeconds < 30 || slot.restSeconds > 300) {
        problems.push(`${label} slot ${i}: restSeconds ${slot.restSeconds} is outside 30..300.`)
      }
    }
  }

  return problems
}
