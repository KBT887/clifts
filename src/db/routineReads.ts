import { db, type Routine } from './schema'

export const earliestDay = (r: Routine): number => (r.scheduleDays.length > 0 ? Math.min(...r.scheduleDays) : 7)

export const sortRoutines = (rows: Routine[]): Routine[] =>
  rows.sort((a, b) => earliestDay(a) - earliestDay(b) || a.name.localeCompare(b.name))

/** The user's routines (isTemplate false), ordered by their earliest schedule day (unscheduled last), then by name. */
export async function listRoutines(): Promise<Routine[]> {
  const rows = await db.routines.toArray()
  return sortRoutines(rows.filter((r) => !r.isTemplate))
}
