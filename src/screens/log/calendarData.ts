import { db, type Session } from '../../db/schema'
import type { SessionSummary } from '../../db/history'

/** Sessions that started in [from, to) local time. startedAt is a UTC ISO string, so the bounds are exact instants. */
const between = (from: Date, to: Date): Promise<Session[]> =>
  db.sessions.where('startedAt').between(from.toISOString(), to.toISOString(), true, false).toArray()

/** Every session that started in the month (month is 0-11). Reads only. */
export const monthSessions = (year: number, month: number) => between(new Date(year, month, 1), new Date(year, month + 1, 1))

/** The first day of the month holding the oldest workout, or null with no workouts. */
export async function oldestMonth(): Promise<Date | null> {
  const first = await db.sessions.orderBy('startedAt').first()
  if (!first) return null
  const d = new Date(first.startedAt)
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

/** One day's workouts, newest first, with set counts. */
export async function daySessions(year: number, month: number, day: number): Promise<SessionSummary[]> {
  const sessions = (await between(new Date(year, month, day), new Date(year, month, day + 1))).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  return Promise.all(sessions.map(async (session) => ({ session, setCount: await db.loggedSets.where('sessionId').equals(session.id).count() })))
}
