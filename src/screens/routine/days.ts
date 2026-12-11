import { DAY_NAMES } from '../../lib/week'

/** Full weekday names indexed 0 = Monday ... 6 = Sunday, matching DAY_NAMES. */
export const FULL_DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export function formatScheduleDays(days: readonly number[]): string {
  if (days.length === 0) return 'Unscheduled'
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => DAY_NAMES[d] ?? '')
    .filter(Boolean)
    .join(', ')
}
