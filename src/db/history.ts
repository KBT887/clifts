import { db, type LoggedSet, type Session, type SetType } from './schema'
import { cleanRepsLeft, type RepsLeft } from '../lib/effort'
import { makeStoredWeight, type Unit } from '../lib/units'

export interface SessionSummary {
  session: Session
  setCount: number
}

/** The newest `limit` sessions (by start time) with their set counts, plus the total, so a screen can page by raising `limit`. */
export async function listSessions(limit: number): Promise<{ items: SessionSummary[]; total: number }> {
  const [sessions, total] = await Promise.all([db.sessions.orderBy('startedAt').reverse().limit(limit).toArray(), db.sessions.count()])
  const items = await Promise.all(sessions.map(async (session) => ({ session, setCount: await db.loggedSets.where('sessionId').equals(session.id).count() })))
  return { items, total }
}

export async function getSessionDetail(id: string): Promise<{ session: Session; sets: LoggedSet[] } | undefined> {
  const session = await db.sessions.get(id)
  if (!session) return undefined
  const sets = await db.loggedSets.where('sessionId').equals(id).toArray()
  return { session, sets: sets.sort((a, b) => a.setOrder - b.setOrder) }
}

export interface SetEdit {
  /** Weight as typed, in `unit`; stored as canonical kg plus the display value. */
  weight?: { value: number; unit: Unit }
  reps?: number
  setType?: SetType
  repsLeft?: RepsLeft | null
}

/**
 * Edits one logged set. Progression targets are left as they are: they were decided from the
 * session as first logged and are not recomputed from history edits.
 */
export async function updateLoggedSet(id: string, edit: SetEdit): Promise<void> {
  await db.transaction('rw', db.loggedSets, async () => {
    const cur = await db.loggedSets.get(id)
    if (!cur) throw new Error('That set no longer exists.')
    const patch: Partial<LoggedSet> = {}
    if (edit.weight) {
      const w = makeStoredWeight(edit.weight.value, edit.weight.unit)
      patch.weightKg = w.weightKg
      patch.displayWeight = w.displayWeight
      patch.loggedUnit = w.loggedUnit
    }
    if (edit.reps !== undefined) patch.reps = edit.reps
    if (edit.setType) patch.setType = edit.setType
    const nextType = edit.setType ?? cur.setType
    if (nextType === 'warmup') {
      if (cur.repsLeft !== undefined && cur.repsLeft !== null) patch.repsLeft = null
    } else if (edit.repsLeft !== undefined) {
      patch.repsLeft = edit.repsLeft === null ? null : cleanRepsLeft(edit.repsLeft)
    }
    await db.loggedSets.update(id, patch)
  })
}

/** Deletes a set; a session left with no sets is deleted with it. */
export async function deleteLoggedSet(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.loggedSets, async () => {
    const cur = await db.loggedSets.get(id)
    if (!cur) return
    await db.loggedSets.delete(id)
    if ((await db.loggedSets.where('sessionId').equals(cur.sessionId).count()) === 0) await db.sessions.delete(cur.sessionId)
  })
}

export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.loggedSets, async () => {
    await db.loggedSets.where('sessionId').equals(id).delete()
    await db.sessions.delete(id)
  })
}

/** Finish time (start time if missing) of every session, for the weekly streak. Session rows are small, so thousands are cheap. */
export async function listWorkoutDates(): Promise<string[]> {
  return (await db.sessions.toArray()).map((s) => s.completedAt ?? s.startedAt)
}

/** Lifts that have logged sets, most recently trained first. Reads index keys only, never the set rows. */
export async function listLiftsWithHistory(): Promise<string[]> {
  const last = new Map<string, string>()
  for (const [exerciseId, at] of (await db.loggedSets.orderBy('[exerciseId+completedAt]').keys()) as unknown as [string, string][]) {
    if (at > (last.get(exerciseId) ?? '')) last.set(exerciseId, at)
  }
  return [...last].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id)
}

/** Minimal timing metadata for all sessions, used to judge historical set records chronologically. */
export async function listAllSessionTimes(): Promise<Pick<Session, 'id' | 'startedAt' | 'completedAt'>[]> {
  return (await db.sessions.toArray()).map(({ id, startedAt, completedAt }) => ({ id, startedAt, completedAt }))
}

export async function listLiftSets(exerciseId: string): Promise<LoggedSet[]> {
  return db.loggedSets.where('[exerciseId+completedAt]').between([exerciseId, ''], [exerciseId, '￿']).toArray()
}
