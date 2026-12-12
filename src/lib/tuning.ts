export interface ScheduleTuning {
  /** Keep workouts at 40 min or less: fewer sets and tighter rest. */
  shortSessions?: boolean
  /** Put 2-day plans on back-to-back days (Upper/Lower). */
  backToBackOrShifting?: boolean
  /** Newer to structured lifting or returning after 3+ weeks off: lower starting volume. */
  beginner?: boolean
  /** Busy stretch: keep working loads steady while trimming weekly sets. */
  busyStretch?: boolean
}

export function hasActiveTuning(tuning?: ScheduleTuning): boolean {
  return Boolean(tuning && (tuning.shortSessions || tuning.backToBackOrShifting || tuning.beginner || tuning.busyStretch))
}

export function normalizeTuning(tuning?: ScheduleTuning): ScheduleTuning | undefined {
  if (!hasActiveTuning(tuning)) return undefined
  const out: ScheduleTuning = {}
  if (tuning?.shortSessions) out.shortSessions = true
  if (tuning?.backToBackOrShifting) out.backToBackOrShifting = true
  if (tuning?.beginner) out.beginner = true
  if (tuning?.busyStretch) out.busyStretch = true
  return out
}
