import { MUSCLES, type MuscleId } from '../../data/muscles'
import type { LoadKind } from '../../data/sample'
import type { EquipmentKind, Exercise, LoggedSet, Routine, RoutineSlot } from '../../db/schema'
import { weeklyVolume } from '../../lib/volume'

export const FULL_DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

const MUSCLE_NAMES: ReadonlyMap<MuscleId, string> = new Map(MUSCLES.map((m) => [m.id, m.name]))

/** True when two Dates fall on the same local calendar day. */
export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** Milliseconds remaining from `now` until the next local midnight (00:00:00.000). */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return Math.max(1, nextMidnight.getTime() - now.getTime())
}

/** True when tapping Start should pause with the rest-day caution before launching a workout. */
export function isRestDayStartGuarded(input: {
  routines: readonly Routine[] | undefined
  scheduledToday: Routine | null
  activeLoggedCount: number
  completedWorkoutsCount: number
}): boolean {
  return Boolean(
    input.routines &&
      input.routines.length > 0 &&
      input.scheduledToday === null &&
      input.activeLoggedCount === 0 &&
      input.completedWorkoutsCount > 0,
  )
}

export type StartWorkoutAction = 'rest_caution' | 'start'

/** Shared decision for the docked Start button and Today's coach nudge Start button. */
export function resolveStartWorkoutAction(isRestDayGuard: boolean): StartWorkoutAction {
  return isRestDayGuard ? 'rest_caution' : 'start'
}

/** Accessible button label for WeekStrip summarizing today and this week's training progress. */
export function formatWeekStripLabel(
  todayIndex: number,
  trainingDays: ReadonlySet<number>,
  doneDays?: ReadonlySet<number>,
): string {
  const dayName = FULL_DAY_NAMES[todayIndex] ?? 'Today'
  const todayDone = doneDays?.has(todayIndex) ?? false
  const todayTraining = trainingDays.has(todayIndex)
  const todayStatus = todayDone ? 'done' : todayTraining ? 'training day' : 'rest day'
  const plannedCount = trainingDays.size
  if (plannedCount === 0) {
    return `Open week plan. Today is ${dayName}, ${todayStatus}. No training days scheduled.`
  }
  // Count only planned training days, so an extra workout on a rest day can't read as "2 of 1 done".
  const doneCount = doneDays ? [...doneDays].filter((day) => trainingDays.has(day)).length : 0
  const dayWord = plannedCount === 1 ? 'day' : 'days'
  return `Open week plan. Today is ${dayName}, ${todayStatus}. ${doneCount} of ${plannedCount} training ${dayWord} done this week.`
}

/** Runs a DB read and falls back when a table is still stubbed or storage is blocked. */
export async function safeRead<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch {
    return fallback
  }
}

/** The routine scheduled on `todayIdx` (0 = Monday ... 6 = Sunday), or null on a rest day. */
export function todayRoutine(routines: readonly Routine[], todayIdx: number): Routine | null {
  return routines.find((r) => r.scheduleDays.includes(todayIdx)) ?? null
}

/** Set of weekday indices (0..6) that have a routine scheduled. */
export function scheduledDays(routines: readonly Routine[]): Set<number> {
  const days = new Set<number>()
  for (const r of routines) for (const d of r.scheduleDays) days.add(d)
  return days
}

export interface NextTraining {
  routine: Routine
  dayIndex: number
  dayName: string
}

/** First scheduled training day strictly after `todayIdx`, wrapping Monday..Sunday. */
export function nextTrainingDay(routines: readonly Routine[], todayIdx: number): NextTraining | null {
  for (let offset = 1; offset <= 7; offset++) {
    const idx = (todayIdx + offset) % 7
    const routine = routines.find((r) => r.scheduleDays.includes(idx))
    if (routine) return { routine, dayIndex: idx, dayName: FULL_DAY_NAMES[idx] }
  }
  return null
}

/** Estimated session length in minutes, rounded to the nearest 5. */
export function estimateMinutes(slots: readonly Pick<RoutineSlot, 'targetSets' | 'restSeconds'>[]): number {
  const seconds = slots.reduce((sum, s) => sum + s.targetSets * (s.restSeconds + 40), 0)
  if (seconds <= 0) return 0
  return Math.max(5, Math.round(seconds / 300) * 5)
}

/** Set and rep scheme for display, e.g. "3 × 6–10" or "3 × 5". */
export function formatScheme(slot: Pick<RoutineSlot, 'targetSets' | 'repMin' | 'repMax'>): string {
  const reps = slot.repMin === slot.repMax ? `${slot.repMin}` : `${slot.repMin}–${slot.repMax}`
  return `${slot.targetSets} × ${reps}`
}

/** Equipment kind -> MiniLoad glyph kind, or null for bodyweight lifts. */
export function loadKindFor(equipment: EquipmentKind): LoadKind | null {
  if (equipment === 'bodyweight') return null
  if (equipment === 'machine') return 'cable'
  return equipment
}

export interface TodayMuscleRow {
  muscleId: MuscleId
  muscle: string
  done: number
  target: number
}

/** Weekly working sets for the primary muscles trained by `routine`, in canonical MUSCLES order. */
export function todayPrimaryVolume(
  routines: readonly Routine[],
  routine: Routine,
  lifts: readonly Exercise[],
  loggedSets: readonly LoggedSet[],
  now: Date = new Date(),
): TodayMuscleRow[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const primary = new Set<MuscleId>()
  for (const slot of routine.slots) {
    const lift = byId.get(slot.exerciseId)
    if (lift) for (const m of lift.primaryMuscles) primary.add(m)
  }
  if (primary.size === 0) return []
  return weeklyVolume(routines, lifts, loggedSets, now)
    .filter((v) => primary.has(v.muscle))
    .map((v) => ({ muscleId: v.muscle, muscle: MUSCLE_NAMES.get(v.muscle) ?? v.muscle, done: v.done, target: v.target }))
}
