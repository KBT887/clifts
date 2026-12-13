import { db, type LoggedSet } from './schema'

/** How many progress photos are stored, so the backup screens can say photos are not in the file. 0 when storage is blocked. */
export const countProgressPhotos = () => db.progressPhotos.count().catch(() => 0)

/** Sets completed at or after `iso`, using the v5 `completedAt` index so multi-year logs never full-scan. */
export function listLoggedSetsSince(iso: string): Promise<LoggedSet[]> {
  return db.loggedSets.where('completedAt').aboveOrEqual(iso).toArray()
}

/** Sets completed in `[fromIso, toIso)`, using the v5 `completedAt` index (e.g., YearSheet single-year queries). */
export function listLoggedSetsBetween(fromIso: string, toIso: string): Promise<LoggedSet[]> {
  return db.loggedSets.where('completedAt').between(fromIso, toIso, true, false).toArray()
}
