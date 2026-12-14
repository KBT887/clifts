import { db, type ActiveSession, type LoggedSet, type ProgressionState, type Session } from './schema'

export interface WorkoutTimeRow {
  id: string
  routineSnapshotName: string
  startedAt: string
  completedAt: string
}

/**
 * Every finished workout, oldest first. The retention note and rest-day weekly recap read
 * gaps, rhythm, and this week's sessions from this on the device; nothing leaves the phone.
 */
export async function listWorkoutTimes(): Promise<WorkoutTimeRow[]> {
  const rows = await db.sessions.toArray()
  return rows
    .filter((s): s is Session & { completedAt: string } => s.completedAt !== null)
    .map((s) => ({
      id: s.id,
      routineSnapshotName: s.routineSnapshotName,
      startedAt: s.startedAt,
      completedAt: s.completedAt,
    }))
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
}

/** Sets of `exerciseId` from its newest logged session (live or imported); empty when it was never logged. Never writes. */
export async function lastSessionSets(exerciseId: string): Promise<LoggedSet[]> {
  const newest = await db.loggedSets.where('[exerciseId+completedAt]').between([exerciseId, ''], [exerciseId, '\uffff']).last()
  if (!newest) return []
  return db.loggedSets.where('sessionId').equals(newest.sessionId).filter((s) => s.exerciseId === exerciseId).toArray()
}

/** Pure read of the active workout draft, if one is in progress. Never writes. */
export async function getActiveSession(): Promise<ActiveSession | undefined> {
  return db.activeSession.get('current')
}

/** Pure read of all saved progression targets. Never writes. */
export async function listProgressionStates(): Promise<ProgressionState[]> {
  return db.progressionState.toArray()
}

export interface ExerciseHistoryEntry {
  session: Session
  sets: LoggedSet[]
}

/**
 * Recent completed sessions containing `exerciseId`, newest first (for the Live Set History sheet).
 * Walks the compound index in reverse and stops as soon as `limit` distinct sessions are found, then
 * re-reads those sessions whole so overlapping imported and live sessions stay exact.
 */
export async function listExerciseHistory(exerciseId: string, limit = 8): Promise<ExerciseHistoryEntry[]> {
  if (limit <= 0) return []
  return db.transaction('r', db.loggedSets, db.sessions, async () => {
    const ids: string[] = []
    await db.loggedSets
      .where('[exerciseId+completedAt]')
      .between([exerciseId, ''], [exerciseId, '\uffff'])
      .reverse()
      .until((s) => ids.length >= limit && !ids.includes(s.sessionId))
      .each((s) => {
        if (!ids.includes(s.sessionId)) ids.push(s.sessionId)
      })
    if (ids.length === 0) return []
    const sets = await db.loggedSets
      .where('sessionId')
      .anyOf(ids)
      .filter((s) => s.exerciseId === exerciseId)
      .toArray()
    const bySession = new Map<string, LoggedSet[]>()
    for (const s of sets) {
      const arr = bySession.get(s.sessionId)
      if (arr) arr.push(s)
      else bySession.set(s.sessionId, [s])
    }
    const sessions = (await db.sessions.bulkGet(ids)).filter((s): s is Session => s !== undefined)
    sessions.sort((a, b) => (b.completedAt ?? b.startedAt).localeCompare(a.completedAt ?? a.startedAt))
    return sessions.map((session) => ({
      session,
      sets: (bySession.get(session.id) ?? []).sort((a, b) => a.setOrder - b.setOrder),
    }))
  })
}
