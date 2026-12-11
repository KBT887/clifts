/** Day index used everywhere (Routine.scheduleDays, PlanDay.scheduleDay): 0 = Monday ... 6 = Sunday. */
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/** JS dates count from Sunday; the planner strip runs Monday to Sunday. */
export const dayIndex = (date: Date = new Date()): number => (date.getDay() + 6) % 7

/** Local midnight of the Monday that starts `date`'s week. */
export function weekStart(date: Date = new Date()): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - dayIndex(d))
  return d
}
