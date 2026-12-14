import { insightNotes, type InsightTopic } from '../data/coachInsights'
import { availableEquipment, canDo } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import { TEMPLATES, type TemplateSlot, type WeeklyTemplate } from '../data/templates'
import type { Exercise, PlanDay, RoutineSlot } from '../db/schema'
import { hasActiveTuning, normalizeTuning, type ScheduleTuning } from './tuning'
import {
  buildFineTunedRoutine,
  type ExistingRoutineInput,
  type FineTuneSummary,
} from './splitFineTune'

export { hasActiveTuning, normalizeTuning, type ScheduleTuning }
export type { ExistingRoutineInput, FineTuneSummary }

export const GOALS = [
  { id: 'balanced', name: 'Balanced strength and size' },
  { id: 'upper', name: 'Upper-body priority' },
  { id: 'lower', name: 'Lower-body and glute priority' },
  { id: 'strength', name: 'Pure barbell strength' },
] as const
export type GoalId = (typeof GOALS)[number]['id']

export const DAY_OPTIONS = [2, 3, 4, 5, 6] as const
export type DaysPerWeek = (typeof DAY_OPTIONS)[number]

export type TuningKey = keyof ScheduleTuning

export interface TuningOption {
  id: TuningKey
  label: string
  hint: string
}

export const TUNING_OPTIONS: readonly TuningOption[] = [
  { id: 'shortSessions', label: 'Short sessions (40 min or less)', hint: 'Trims sets and isolation rest for tighter gym windows.' },
  { id: 'backToBackOrShifting', label: 'Back-to-back or shifting days', hint: 'Puts 2-day plans on back-to-back days; change any weekday in the Planner.' },
  { id: 'beginner', label: 'New or coming back', hint: 'Lower starting sets for newer lifters or returning after 3+ weeks off.' },
  { id: 'busyStretch', label: 'Busy stretch', hint: 'Trims sets while keeping your working weights.' },
]

export interface MatchInput {
  days: DaysPerWeek
  goal: GoalId
  /** A Gym Profile's checked equipment ids. Read only through availableEquipment / canDo. */
  equipment: readonly string[]
  /** Optional schedule adjustments toggled on the plan preview; omitting keeps the base 3-step match. */
  tuning?: ScheduleTuning
  /** Optional lift ids the user hid; skipped whenever a non-hidden doable alternative exists. */
  hiddenIds?: ReadonlySet<string>
  /** Optional existing gym routine to keep and fine-tune while honoring the user's exact weekdays. */
  existingRoutine?: ExistingRoutineInput
}

/** A lift the template wanted that this gym cannot do. `gotId` is null when the slot was dropped. */
export interface Swap {
  dayName: string
  wantedId: string
  gotId: string | null
}

/** Deterministic coaching notes shown alongside the matched plan. */
export interface PlanAdvice {
  why: string
  sessionMinutes: string
  notes: readonly string[]
  fineTune?: FineTuneSummary
}

export interface MatchedPlan {
  templateId: string
  templateName: string
  /** One entry per training day, `days.length === input.days`, each on its own `scheduleDay` (0 = Monday). */
  days: PlanDay[]
  swaps: Swap[]
  advice: PlanAdvice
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
    reason: 'Four-day upper/lower split trains major muscle groups twice weekly with balanced volume.',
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
    reason: 'Six-day Push-Pull-Legs trains major muscle groups twice weekly with focused sessions.',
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
  isIsolation: boolean
  isLowerCompound: boolean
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
  reason: string
  emphasis: Emphasis
  days: readonly ResolvedDay[]
}

function applyEmphasis(slot: TemplateSlot, slotIndex: number, wanted: Exercise, emphasis: Emphasis, days: number): {
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
} {
  let { targetSets, repMin, repMax, restSeconds } = slot
  const primary = wanted.primaryMuscles[0]
  if (emphasis === 'upper') {
    if (UPPER_PRIORITY.has(primary)) targetSets = Math.min(6, targetSets + 1)
    else if (LOWER_PRIORITY.has(primary)) targetSets = Math.max(days === 2 ? 3 : 2, targetSets - 1)
  } else if (emphasis === 'lower') {
    if (LOWER_PRIORITY.has(primary)) targetSets = Math.min(6, targetSets + 1)
    else if (UPPER_PRIORITY.has(primary)) {
      const floor = days === 2 && (primary === 'lats' || primary === 'upper_back') ? 3 : 2
      targetSets = Math.max(floor, targetSets - 1)
    }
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

function resolvePlanSpec(
  templateId: string,
  templateNameOverride: string | null,
  dayIndices: readonly number[],
  scheduleDays: readonly number[],
  emphasis: Emphasis,
  reason: string,
  minCompoundSets = 1,
): ResolvedPlan {
  const template = TEMPLATE_BY_ID.get(templateId)
  if (!template) throw new Error(`Unknown template id: ${templateId}`)
  const days: ResolvedDay[] = dayIndices.map((dayIdx, i) => {
    const day = template.days[dayIdx]
    if (!day) throw new Error(`Invalid day index ${dayIdx} for template ${templateId}`)
    const slots: ResolvedSlot[] = day.slots.map((s, slotIdx) => {
      const candidates = s.lifts.map((id) => {
        const lift = LIFT_BY_ID.get(id)
        if (!lift) throw new Error(`Unknown lift id ${id} in template ${templateId}`)
        return lift
      })
      const wanted = candidates[0]
      const primary = wanted.primaryMuscles[0]
      const adjusted = applyEmphasis(s, slotIdx, wanted, emphasis, dayIndices.length)
      if (minCompoundSets > 1 && wanted.progressionCategory !== 'isolation') {
        adjusted.targetSets = Math.max(minCompoundSets, adjusted.targetSets)
      }
      return {
        wantedId: wanted.id,
        isIsolation: wanted.progressionCategory === 'isolation',
        isLowerCompound: wanted.progressionCategory === 'lower_compound',
        candidates,
        primaryCatalog: LIFTS_BY_PRIMARY.get(primary) ?? [],
        ...adjusted,
      }
    })
    return { name: day.name, scheduleDay: scheduleDays[i], slots }
  })
  return {
    templateId: template.id,
    templateName: templateNameOverride ?? template.name,
    reason,
    emphasis,
    days,
  }
}

// Pre-resolve the 20 (days, goal) specs once; equipment fitting runs cleanly on top.
const RESOLVED_BY_DAYS_GOAL: Record<DaysPerWeek, Record<GoalId, ResolvedPlan>> = (() => {
  const table = {} as Record<DaysPerWeek, Record<GoalId, ResolvedPlan>>
  for (const row of SELECTION_TABLE) {
    if (!table[row.days]) table[row.days] = {} as Record<GoalId, ResolvedPlan>
    table[row.days][row.goal] = resolvePlanSpec(
      row.templateId,
      null,
      row.dayIndices,
      row.scheduleDays,
      row.emphasis,
      row.reason,
    )
  }
  return table
})()

// Pre-resolved 2-day Upper/Lower option for consecutive training days (e.g., weekend-only schedules).
// Compound floor = 3 sets so every major muscle stays >= 4 fractional sets/week across Upper A + Lower A.
const RESOLVED_2DAY_BACK_TO_BACK: Record<GoalId, ResolvedPlan> = {
  balanced: resolvePlanSpec(
    'upper_lower_4',
    '2-Day Upper/Lower',
    [0, 1],
    [5, 6],
    'none',
    'Two back-to-back days split upper and lower work so each muscle group stays fresh across consecutive sessions.',
    3,
  ),
  upper: resolvePlanSpec(
    'upper_lower_4',
    '2-Day Upper/Lower',
    [0, 1],
    [5, 6],
    'upper',
    'Two back-to-back days pair an upper-priority session with a steady lower session without repeating muscles.',
    3,
  ),
  lower: resolvePlanSpec(
    'upper_lower_4',
    '2-Day Upper/Lower',
    [0, 1],
    [5, 6],
    'lower',
    'Two back-to-back days pair a lower-and-glute priority session with a steady upper session.',
    3,
  ),
  strength: resolvePlanSpec(
    'upper_lower_4',
    '2-Day Upper/Lower',
    [0, 1],
    [5, 6],
    'strength',
    'Two back-to-back days open each upper and lower session with a heavy 5-8 barbell compound.',
    3,
  ),
}

function tuneSlot(
  spec: ResolvedSlot,
  slotIndex: number,
  daysCount: DaysPerWeek,
  goal: GoalId,
  tuning: ScheduleTuning,
): { targetSets: number; restSeconds: number } {
  let targetSets = spec.targetSets
  let restSeconds = spec.restSeconds
  // On 2-day schedules each muscle appears rarely; floor compounds at 3 sets so every major muscle keeps >=4 weekly sets.
  const compoundFloor = daysCount === 2 ? 3 : 2

  if (tuning.beginner) {
    const cap = slotIndex === 0 ? 3 : spec.isIsolation ? 2 : Math.max(2, compoundFloor)
    targetSets = Math.min(cap, Math.max(spec.isIsolation ? 2 : compoundFloor, targetSets - 1))
  }
  if (tuning.busyStretch) {
    targetSets = Math.max(spec.isIsolation ? 2 : compoundFloor, Math.round(targetSets * 0.7))
  }
  if (tuning.shortSessions) {
    const cap = slotIndex === 0 && !tuning.beginner && !tuning.busyStretch ? 3 : spec.isIsolation ? 2 : Math.max(2, compoundFloor)
    targetSets = Math.min(cap, targetSets)
    if (spec.isIsolation) {
      restSeconds = Math.min(restSeconds, 90)
    } else if (spec.isLowerCompound || (slotIndex === 0 && goal === 'strength')) {
      restSeconds = Math.min(restSeconds, 150)
    } else {
      restSeconds = Math.min(restSeconds, 120)
    }
  }

  return { targetSets, restSeconds }
}

function estimateSessionMinutes(days: readonly PlanDay[]): string {
  let minMins = Infinity
  let maxMins = 0
  for (let d = 0; d < days.length; d++) {
    const slots = days[d].slots
    // 5-min general ramp + 2 min for warm-up sets on the opening compound + full work & rest per set.
    let secs = 420
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]
      secs += s.targetSets * (40 + s.restSeconds)
    }
    const mins = secs / 60
    if (mins < minMins) minMins = mins
    if (mins > maxMins) maxMins = mins
  }
  const low = Math.max(20, Math.floor(minMins / 5) * 5)
  const high = Math.max(low + 5, Math.ceil(maxMins / 5) * 5)
  return `${low}\u2013${high} min`
}

function buildPlanAdvice(resolved: ResolvedPlan, days: readonly PlanDay[], tuning?: ScheduleTuning): PlanAdvice {
  const short = Boolean(tuning?.shortSessions)
  const rolling = Boolean(tuning?.backToBackOrShifting)
  const beginner = Boolean(tuning?.beginner)
  const busy = Boolean(tuning?.busyStretch)

  const notes: string[] = [
    'Finish working sets 1\u20133 reps shy of form breakdown. Once you hit the top of the rep range across your sets, add the smallest weight jump next time.',
    'Missed a day? Never double up two workouts into one session\u2014skip it or adjust your weekdays in the Planner.',
    'During a cut, keep your plan and working weights steady; trim sets only if logged lifts drop two sessions running.',
    'Skip fixed deload weeks; trim sets by 30\u201350% for one week only if logged lifts drop two weeks running.',
  ]

  if (short) {
    notes.push('Need to trim a few more minutes? Pair two non-competing lifts (like a press and a row) and keep heavy squats and deadlifts as straight sets.')
  }
  if (rolling) {
    notes.push('If your work week shifts, reassign training days anytime in the Planner instead of stacking missed workouts.')
  }
  if (beginner) {
    notes.push('Keep every rep controlled through a full range of motion. In week one, pick weights you could lift 3\u20134 more times while your body adapts.')
  }
  if (busy) {
    notes.push('Keep your working weights heavy; fewer sets for a few weeks is fine. Add sets back when your schedule settles.')
  }

  // Two evidence-based lines from the research consensus on training volume, effort and recovery.
  // Deterministic: the same plan and tuning always pick the same two topics.
  const topics: InsightTopic[] = beginner
    ? ['beginner', 'undertraining']
    : resolved.emphasis === 'strength'
      ? ['strength', 'recovery']
      : days.length <= 2
        ? ['minimum-dose', 'volume']
        : resolved.emphasis === 'none'
          ? ['recomp', 'nutrition']
          : ['volume', 'undertraining']
  notes.push(...insightNotes(topics))

  return {
    why: resolved.reason,
    sessionMinutes: estimateSessionMinutes(days),
    notes,
  }
}

function hasLift(slots: readonly RoutineSlot[], id: string): boolean {
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].exerciseId === id) return true
  }
  return false
}

/** Pure and deterministic: the same input always gives the same plan, and no slot needs equipment the gym lacks. */
export function matchRoutine(input: MatchInput): MatchedPlan {
  if (input.existingRoutine) {
    return buildFineTunedRoutine({
      days: input.days,
      goal: input.goal,
      equipment: input.equipment,
      tuning: input.tuning,
      hiddenIds: input.hiddenIds,
      existingRoutine: input.existingRoutine,
    })
  }
  const tuning = input.tuning
  const tuned = hasActiveTuning(tuning)
  const resolved =
    tuning?.backToBackOrShifting && input.days === 2
      ? RESOLVED_2DAY_BACK_TO_BACK[input.goal]
      : RESOLVED_BY_DAYS_GOAL[input.days]?.[input.goal]
  if (!resolved) throw new Error(`Unsupported schedule or goal: ${String(input.days)} days, ${String(input.goal)}.`)

  const available = availableEquipment(input.equipment)
  const hidden = input.hiddenIds && input.hiddenIds.size > 0 ? input.hiddenIds : null
  const days: PlanDay[] = []
  const swaps: Swap[] = []
  const maxSlots = tuning?.shortSessions ? 5 : MAX_LIFTS_PER_DAY

  for (let d = 0; d < resolved.days.length; d++) {
    const day = resolved.days[d]
    const slots: RoutineSlot[] = []
    const slotLimit = Math.min(day.slots.length, maxSlots)

    for (let s = 0; s < slotLimit; s++) {
      const spec = day.slots[s]
      let chosen: Exercise | null = null

      // Prefer non-hidden lifts first; fall back to hidden lifts only if hiding leaves zero doable choices.
      for (let c = 0; c < spec.candidates.length; c++) {
        const candidate = spec.candidates[c]
        if (canDo(candidate, available) && !hasLift(slots, candidate.id) && !(hidden && hidden.has(candidate.id))) {
          chosen = candidate
          break
        }
      }

      if (!chosen) {
        for (let c = 0; c < spec.primaryCatalog.length; c++) {
          const candidate = spec.primaryCatalog[c]
          if (canDo(candidate, available) && !hasLift(slots, candidate.id) && !(hidden && hidden.has(candidate.id))) {
            chosen = candidate
            break
          }
        }
      }

      if (!chosen && hidden) {
        for (let c = 0; c < spec.candidates.length; c++) {
          const candidate = spec.candidates[c]
          if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
            chosen = candidate
            break
          }
        }
      }

      if (!chosen && hidden) {
        for (let c = 0; c < spec.primaryCatalog.length; c++) {
          const candidate = spec.primaryCatalog[c]
          if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
            chosen = candidate
            break
          }
        }
      }

      if (chosen) {
        const { targetSets, restSeconds } = tuned && tuning ? tuneSlot(spec, s, input.days, input.goal, tuning) : spec
        slots.push({
          exerciseId: chosen.id,
          order: slots.length,
          targetSets,
          repMin: spec.repMin,
          repMax: spec.repMax,
          restSeconds,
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
        if (canDo(candidate, available) && !hasLift(slots, candidate.id) && !(hidden && hidden.has(candidate.id))) {
          slots.push({
            exerciseId: candidate.id,
            order: slots.length,
            targetSets: tuned ? 2 : 3,
            repMin: candidate.defaultRepRange.min,
            repMax: candidate.defaultRepRange.max,
            restSeconds: tuning?.shortSessions ? Math.min(candidate.defaultRestSeconds, 90) : candidate.defaultRestSeconds,
          })
        }
      }
      if (hidden && slots.length < MIN_LIFTS_PER_DAY) {
        for (let i = 0; i < LIFTS.length && slots.length < MIN_LIFTS_PER_DAY; i++) {
          const candidate = LIFTS[i]
          if (canDo(candidate, available) && !hasLift(slots, candidate.id)) {
            slots.push({
              exerciseId: candidate.id,
              order: slots.length,
              targetSets: tuned ? 2 : 3,
              repMin: candidate.defaultRepRange.min,
              repMax: candidate.defaultRepRange.max,
              restSeconds: tuning?.shortSessions ? Math.min(candidate.defaultRestSeconds, 90) : candidate.defaultRestSeconds,
            })
          }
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
    advice: buildPlanAdvice(resolved, days, tuning),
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
