// Pure Dexie-only durable outbox queue helper for M6a multi-device cloud sync.
// Imported only by lazy write engines (sessions.ts, history.ts, undoDelete.ts) and src/online/sync.ts — never in cold entry.
// Zero network calls: local Dexie commits always succeed offline first.

import { db, type LoggedSet, type Session, type SyncOutboxItem } from './schema'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface SyncedWorkoutPayload {
  schema: 1
  session: Session
  sets: LoggedSet[]
}

export const SYNC_REV_PREFIX = 'rev:'
export const SYNC_IDMAP_PREFIX = 'idmap:'
export const SYNC_CURSOR_KEY = 'syncCursor'
export const SYNC_LAST_AT_KEY = 'lastSyncedAt'
export const SYNC_LAST_ERROR_KEY = 'lastSyncError'
export const SYNC_PROFILE_KEY = 'cachedProfile'

/** Resolves a canonical lowercase UUID for a local Session.id (reusing the UUID inside `sess_<uuid>`). */
export async function resolveWorkoutCloudId(sessionId: string): Promise<string> {
  const lower = sessionId.toLowerCase()
  if (UUID_RE.test(lower)) return lower
  if (lower.startsWith('sess_')) {
    const tail = lower.slice(5)
    if (UUID_RE.test(tail)) return tail
  }
  const mapKey = `${SYNC_IDMAP_PREFIX}${sessionId}`
  const existing = await db.syncState.get(mapKey)
  if (typeof existing?.value === 'string' && UUID_RE.test(existing.value)) return existing.value
  const generated = crypto.randomUUID().toLowerCase()
  await db.syncState.put({ key: mapKey, value: generated })
  return generated
}

async function isCloudSyncActive(): Promise<boolean> {
  const row = await db.settings.get('cloudSyncEnabled')
  return row?.value === true
}

function parseFinishedMs(session: Pick<Session, 'completedAt' | 'startedAt'>, fallbackMs: number): number {
  const ms = Date.parse(session.completedAt ?? session.startedAt)
  return Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : fallbackMs
}

/**
 * Enqueues a durable workout upsert inside the caller's active Dexie transaction when cloud sync is enabled.
 * Replaces any older unsent pending item for the same workout so edits coalesce cleanly with a fresh revision & idemKey.
 */
export async function enqueueWorkoutUpsertInTx(
  session: Session,
  sets: readonly LoggedSet[],
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  if (!(await isCloudSyncActive())) return null
  return writeOutboxEntry(session, sets, 'upsert_workout', nowMs)
}

/**
 * Enqueues a durable workout deletion tombstone inside the caller's active Dexie transaction when cloud sync is enabled.
 */
export async function enqueueWorkoutDeleteInTx(
  session: Pick<Session, 'id' | 'startedAt' | 'completedAt'>,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  if (!(await isCloudSyncActive())) return null
  return writeOutboxEntry(session, [], 'delete_workout', nowMs)
}

export async function writeOutboxEntry(
  session: Session | Pick<Session, 'id' | 'startedAt' | 'completedAt'>,
  sets: readonly LoggedSet[],
  operation: 'upsert_workout' | 'delete_workout',
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem> {
  const entityId = await resolveWorkoutCloudId(session.id)
  const revKey = `${SYNC_REV_PREFIX}${entityId}`
  const revRow = await db.syncState.get(revKey)
  const prevRev = typeof revRow?.value === 'number' && Number.isInteger(revRow.value) && revRow.value >= 0 ? revRow.value : 0
  const revision = prevRev + 1
  await db.syncState.put({ key: revKey, value: revision })

  // Coalesce any older unsent outbox rows for the same workout entity so retries never push stale revisions.
  const stale = await db.syncOutbox.where('entityId').equals(entityId).toArray()
  if (stale.length > 0) {
    await db.syncOutbox.bulkDelete(stale.map((row) => row.id))
  }

  const privateJson =
    operation === 'upsert_workout'
      ? JSON.stringify({
          schema: 1,
          session: session as Session,
          sets: [...sets].sort((a, b) => a.setOrder - b.setOrder),
        } satisfies SyncedWorkoutPayload)
      : null

  const item: SyncOutboxItem = {
    id: crypto.randomUUID(),
    idemKey: crypto.randomUUID(),
    entityId,
    sessionId: session.id,
    operation,
    revision,
    finishedAt: parseFinishedMs(session, nowMs),
    privateJson,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: nowMs,
    createdAt: nowMs,
    lastError: null,
  }
  await db.syncOutbox.put(item)
  return item
}

/**
 * Queues all local finished workouts that do not yet have a synced revision into `syncOutbox`.
 * Called once when the user explicitly opts into cloud sync so existing offline history syncs cleanly.
 */
export async function enqueueUnsyncedWorkouts(nowMs: number = Date.now()): Promise<number> {
  return db.transaction('rw', [db.sessions, db.loggedSets, db.syncOutbox, db.syncState], async () => {
    const sessions = await db.sessions.toArray()
    let queued = 0
    for (const session of sessions) {
      const entityId = await resolveWorkoutCloudId(session.id)
      const revRow = await db.syncState.get(`${SYNC_REV_PREFIX}${entityId}`)
      const existingRev = typeof revRow?.value === 'number' ? revRow.value : 0
      if (existingRev > 0) continue
      const sets = await db.loggedSets.where('sessionId').equals(session.id).toArray()
      await writeOutboxEntry(session, sets, 'upsert_workout', nowMs)
      queued++
    }
    return queued
  })
}
