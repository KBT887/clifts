// Pure Apple Health / Health Connect strength workout payload builder.
// Writes exact start/end timestamps, duration, and active metadata only — NEVER invents calories or heart rate.

import type { Session } from '../../db/schema'

export const MIN_HEALTH_WORKOUT_SECONDS = 60
export const MAX_HEALTH_WORKOUT_SECONDS = 12 * 3600

export interface HealthWorkoutPayload {
  sessionId: string
  title: string
  startedAt: string
  completedAt: string
  startAtMs: number
  endAtMs: number
  durationSeconds: number
  setCount: number
  activityType: 'traditionalStrengthTraining'
  notes?: string
}

/**
 * Builds a validated strength workout write-back payload from a finished live session.
 * Returns null if the session has 0 logged sets or invalid timestamps.
 */
export function buildHealthWorkoutPayload(
  session: Pick<Session, 'id' | 'startedAt' | 'completedAt' | 'routineSnapshotName' | 'notes'>,
  loggedCount: number,
): HealthWorkoutPayload | null {
  if (!Number.isFinite(loggedCount) || loggedCount <= 0) return null
  const startMs = Date.parse(session.startedAt)
  const rawEndMs = session.completedAt ? Date.parse(session.completedAt) : NaN
  if (!Number.isFinite(startMs) || !Number.isFinite(rawEndMs)) return null

  const rawDurationSec = Math.round((rawEndMs - startMs) / 1000)
  const durationSeconds = Math.min(
    MAX_HEALTH_WORKOUT_SECONDS,
    Math.max(MIN_HEALTH_WORKOUT_SECONDS, rawDurationSec > 0 ? rawDurationSec : MIN_HEALTH_WORKOUT_SECONDS),
  )
  const endAtMs = startMs + durationSeconds * 1000
  const title = session.routineSnapshotName.trim() || "C' Lifts strength session"
  const cleanNotes = session.notes.trim()

  return {
    sessionId: session.id,
    title,
    startedAt: new Date(startMs).toISOString(),
    completedAt: new Date(endAtMs).toISOString(),
    startAtMs: startMs,
    endAtMs,
    durationSeconds,
    setCount: Math.round(loggedCount),
    activityType: 'traditionalStrengthTraining',
    ...(cleanNotes ? { notes: cleanNotes } : {}),
  }
}
