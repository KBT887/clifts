import { barAndPlates } from '../db/gymReads'
import type { Exercise, GymProfile, LoggedSet, ProgressionCategory, RoutineSlot } from '../db/schema'
import { epley } from './epley'
import { loadBar } from './plates'
import { isTimedLift } from './timed'
import { displayWeightIn, type Unit } from './units'

export const MAX_LOGGABLE_WEIGHT: Record<Unit, number> = { lb: 1500, kg: 700 }

export function repRangeKey(repMin: number, repMax: number): string {
  return `${repMin}-${repMax}`
}

export function progressionStateKey(exerciseId: string, repMin: number, repMax: number): string {
  return `${exerciseId}::${repRangeKey(repMin, repMax)}`
}

export const cleanWeight = (n: number): number => Math.round(n * 100) / 100

export function roundToStep(value: number, step: number, dir: 'nearest' | 'up' | 'down'): number {
  if (step <= 0) return cleanWeight(Math.max(0, value))
  const q = value / step
  const r = dir === 'up' ? Math.ceil(q - 1e-9) : dir === 'down' ? Math.floor(q + 1e-9) : Math.round(q)
  return cleanWeight(Math.max(0, r * step))
}

export function sortedDumbbells(gym: GymProfile, unit: Unit): number[] {
  const raw = unit === 'lb' ? gym.dumbbellWeightsLb : gym.dumbbellWeightsKg
  return [...raw].filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
}

export function barbellMinStep(gym: GymProfile, unit: Unit): number {
  const { plates } = barAndPlates(gym, unit)
  if (plates.length === 0) return unit === 'lb' ? 5 : 2.5
  return cleanWeight(Math.min(...plates) * 2)
}

export function fallbackStep(exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>, unit: Unit): number {
  if (exercise.loadMode === 'assisted') return unit === 'lb' ? 5 : 2.5
  if (exercise.progressionCategory === 'isolation') return unit === 'lb' ? 2.5 : 1.25
  return unit === 'lb' ? 5 : 2.5
}

/** Snap an arbitrary weight to a weight the active gym can physically load. */
export function roundToGymWeight(
  raw: number,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
  dir: 'nearest' | 'up' | 'down' = 'nearest',
): number {
  const max = MAX_LOGGABLE_WEIGHT[unit]
  const clamped = Math.min(max, Math.max(0, raw))

  if (exercise.equipment === 'barbell' && exercise.loadMode === 'external') {
    const { bar, plates } = barAndPlates(gym, unit)
    const floorVal = Math.max(bar, clamped)
    const loaded = loadBar(floorVal, bar, plates)
    if (loaded.loadable) return cleanWeight(floorVal)
    const lo = loaded.below ?? bar
    const hi = loaded.above ?? lo
    if (dir === 'up') return cleanWeight(Math.min(max, hi))
    if (dir === 'down') return cleanWeight(Math.max(bar, lo))
    return cleanWeight(Math.abs(floorVal - lo) < Math.abs(hi - floorVal) ? lo : hi)
  }

  if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external') {
    const list = sortedDumbbells(gym, unit)
    if (list.length === 0) return roundToStep(clamped, unit === 'lb' ? 5 : 2.5, dir)
    if (clamped <= list[0]) return list[0]
    const last = list[list.length - 1]
    if (clamped > last) {
      const topGap = list.length >= 2 ? cleanWeight(last - list[list.length - 2]) : unit === 'lb' ? 5 : 2.5
      return cleanWeight(Math.min(max, last + roundToStep(clamped - last, topGap, dir)))
    }
    if (dir === 'up') return list.find((w) => w >= clamped - 1e-9) ?? last
    if (dir === 'down') {
      let best = list[0]
      for (const w of list) if (w <= clamped + 1e-9) best = w
      return best
    }
    let best = list[0]
    let bestDist = Math.abs(clamped - best)
    for (const w of list) {
      const d = Math.abs(clamped - w)
      if (d < bestDist - 1e-9) {
        best = w
        bestDist = d
      }
    }
    return best
  }

  return roundToStep(clamped, fallbackStep(exercise, unit), dir)
}

/** "Why this weight?" line for a first-exposure starter weight. */
export const STARTER_REASON = 'A light first-time start you can change.'

/** No onboarding profile means beginner; otherwise the "New or coming back" chip decides. */
export function isStarterBeginner(profile: { tuning?: { beginner?: boolean } } | null | undefined): boolean {
  return !profile || Boolean(profile.tuning?.beginner)
}

type StarterRow = Record<ProgressionCategory, Record<Unit, [beginner: number, notBeginner: number]>>
// Targets before rounding down to what the gym can load; light on purpose, progression takes over after session 1.
const STARTER_TARGETS: Record<'barbell' | 'dumbbell' | 'stack', StarterRow> = {
  // Barbell: 0 rounds up to the empty bar.
  barbell: {
    lower_compound: { lb: [0, 95], kg: [0, 40] },
    upper_compound: { lb: [0, 65], kg: [0, 30] },
    isolation: { lb: [0, 0], kg: [0, 0] },
  },
  // Dumbbell, per hand.
  dumbbell: {
    lower_compound: { lb: [10, 25], kg: [5, 10] },
    upper_compound: { lb: [10, 20], kg: [5, 7.5] },
    isolation: { lb: [5, 10], kg: [2.5, 5] },
  },
  // Cable, machine and anything else on a stack.
  stack: {
    lower_compound: { lb: [20, 70], kg: [10, 30] },
    upper_compound: { lb: [20, 40], kg: [10, 20] },
    isolation: { lb: [10, 20], kg: [5, 10] },
  },
}
// Assisted: a generous fixed assist (no bodyweight is stored), less for non-beginners.
const STARTER_ASSIST: Record<Unit, [beginner: number, notBeginner: number]> = { lb: [80, 50], kg: [35, 22.5] }

/** Light, conservative first-exposure weight, already rounded down to what `gym` can load. */
export function starterWeight(
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
  beginner: boolean,
): number {
  const pick = beginner ? 0 : 1
  if (exercise.loadMode === 'bodyweight_plus_extra') return 0
  if (exercise.loadMode === 'assisted') return roundToGymWeight(STARTER_ASSIST[unit][pick], exercise, gym, unit, 'nearest')
  const kind = exercise.equipment === 'barbell' || exercise.equipment === 'dumbbell' ? exercise.equipment : 'stack'
  return roundToGymWeight(STARTER_TARGETS[kind][exercise.progressionCategory][unit][pick], exercise, gym, unit, 'down')
}

/** "Why this weight?" line when the first target comes from logged history (an import or an earlier session). */
export const HISTORY_REASON = 'From your last logged session.'

/**
 * First working weight for a slot with no progression state, from the lift's newest logged session; null = no usable history.
 * Rule: best Epley e1RM of its working/failure sets (1-12 reps, real load), inverted at the slot's TOP rep, capped at the
 * heaviest weight lifted for >= repMin reps (when one exists), rounded down to what the gym can load. External loads only.
 */
export function weightFromHistory(
  lastSessionSets: readonly Pick<LoggedSet, 'setType' | 'weightKg' | 'displayWeight' | 'loggedUnit' | 'reps'>[],
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'>,
  slot: Pick<RoutineSlot, 'repMin' | 'repMax'>,
  gym: GymProfile,
  unit: Unit,
): number | null {
  if (exercise.loadMode !== 'external' || isTimedLift(exercise)) return null
  const counting = lastSessionSets
    .filter((s) => s.setType === 'working' || s.setType === 'failure')
    .map((s) => ({ w: displayWeightIn(s, unit), reps: s.reps, e1rm: epley(displayWeightIn(s, unit), s.reps) }))
    .filter((s) => s.e1rm !== null)
  if (counting.length === 0) return null
  const best = Math.max(...counting.map((s) => s.e1rm!))
  const raw = cleanWeight(best / (epley(1, slot.repMax) ?? 1 + slot.repMax / 30))
  const capped = counting.filter((s) => s.reps >= slot.repMin).map((s) => s.w)
  return roundToGymWeight(capped.length > 0 ? Math.min(raw, ...capped) : raw, exercise, gym, unit, 'down')
}

/** The one first-exposure choice (workout prefill and Today): logged history when usable, else the light start. */
export function firstWeight(
  lastSessionSets: Parameters<typeof weightFromHistory>[0],
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'>,
  slot: Pick<RoutineSlot, 'repMin' | 'repMax'>,
  gym: GymProfile,
  unit: Unit,
  beginner: boolean,
): { weight: number; reason: string } {
  const fromHistory = weightFromHistory(lastSessionSets, exercise, slot, gym, unit)
  return fromHistory !== null ? { weight: fromHistory, reason: HISTORY_REASON } : { weight: starterWeight(exercise, gym, unit, beginner), reason: STARTER_REASON }
}
