// Offline-first background sync engine for Milestone 6a.
// - Local Dexie commits ALWAYS succeed before any sync attempt.
// - Durable outbox retries up to 30 days with randomized exponential backoff & Retry-After support.
// - Pulls remote workouts & tombstones from other devices without clobbering newer pending local edits.
// - Reconnect listener adds randomized jitter (500-2500 ms) to prevent Monday-evening reconnect storms.

import { listRoutines } from '../db/routineReads'
import { db, type LoggedSet, type Session, type SyncOutboxItem } from '../db/schema'
import { getSettings } from '../db/settings'
import {
  enqueueUnsyncedWorkouts,
  SYNC_CURSOR_KEY,
  SYNC_IDMAP_PREFIX,
  SYNC_LAST_AT_KEY,
  SYNC_LAST_ERROR_KEY,
  SYNC_PROFILE_KEY,
  SYNC_REV_PREFIX,
  type SyncedWorkoutPayload,
} from '../db/syncQueue'
import { plannedPerWeek } from '../lib/analytics'
import { CloudApiError, patchAccountProfile, pullSyncChanges, pushSyncBatch } from './api'
import { getAuthToken } from './auth'
import type { AccountProfile, RemoteWorkout, SyncSummary } from './types'

const MAX_BATCH_SIZE = 50
const MAX_RETRY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
const BASE_BACKOFF_MS = 2_000
const MAX_BACKOFF_MS = 30 * 60 * 1000
const MAX_PULL_PAGES = 20

let syncInFlight: Promise<SyncRunResult> | null = null
let syncQueuedAgain = false
let onlineListenerBound = false
let reconnectTimer: number | null = null

export interface SyncRunResult {
  pushed: number
  pulled: number
  conflicts: number
  pending: number
  error: string | null
}

/** Randomized exponential backoff (0.75x .. 1.25x jitter), honoring server Retry-After when present. */
export function computeBackoffMs(attempts: number, retryAfterSec: number | null = null, random: () => number = Math.random): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, Math.min(attempts, 12))))
  const jitter = 0.75 + random() * 0.5
  const computed = Math.round(exp * jitter)
  const serverFloor = retryAfterSec !== null && retryAfterSec > 0 ? retryAfterSec * 1000 : 0
  return Math.max(computed, serverFloor)
}

function isValidSyncedPayload(raw: unknown): raw is SyncedWorkoutPayload {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false
  const obj = raw as Record<string, unknown>
  if (obj.schema !== 1) return false
  if (typeof obj.session !== 'object' || obj.session === null) return false
  if (!Array.isArray(obj.sets)) return false
  const sess = obj.session as Record<string, unknown>
  return typeof sess.id === 'string' && typeof sess.startedAt === 'string'
}

/** Applies a page of remote workouts & tombstones into local Dexie without clobbering newer pending local edits. */
export async function applyRemoteWorkouts(items: readonly RemoteWorkout[]): Promise<number> {
  if (items.length === 0) return 0
  let applied = 0

  await db.transaction('rw', [db.sessions, db.loggedSets, db.syncOutbox, db.syncState], async () => {
    for (const remote of items) {
      const revKey = `${SYNC_REV_PREFIX}${remote.id}`
      const revRow = await db.syncState.get(revKey)
      const localRev = typeof revRow?.value === 'number' ? revRow.value : 0

      // Never silently overwrite a workout that has a pending local edit at an equal or newer revision.
      const pendingLocal = await db.syncOutbox.where('entityId').equals(remote.id).toArray()
      if (pendingLocal.some((p) => p.status === 'pending' && p.revision >= remote.revision)) {
        continue
      }
      if (localRev >= remote.revision && pendingLocal.length === 0) {
        continue
      }

      if (remote.deletedAt !== null) {
        // Tombstone: locate the local Session.id (either mapped or `sess_${uuid}` or bare uuid) and remove it.
        const candidates = [remote.id, `sess_${remote.id}`]
        const mapped = await db.syncState
          .where('key')
          .startsWith(SYNC_IDMAP_PREFIX)
          .filter((row) => row.value === remote.id)
          .first()
        if (mapped) candidates.push(mapped.key.slice(SYNC_IDMAP_PREFIX.length))

        for (const sid of candidates) {
          const exists = await db.sessions.get(sid)
          if (exists) {
            await db.loggedSets.where('sessionId').equals(sid).delete()
            await db.sessions.delete(sid)
          }
        }
        await db.syncState.put({ key: revKey, value: remote.revision })
        if (pendingLocal.length > 0) await db.syncOutbox.bulkDelete(pendingLocal.map((p) => p.id))
        applied++
        continue
      }

      if (!remote.privateJson) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(remote.privateJson)
      } catch {
        continue
      }
      if (!isValidSyncedPayload(parsed)) continue

      const session: Session = parsed.session
      const sets: LoggedSet[] = parsed.sets
      await db.sessions.put(session)
      await db.loggedSets.where('sessionId').equals(session.id).delete()
      if (sets.length > 0) await db.loggedSets.bulkPut(sets)
      await db.syncState.put({ key: revKey, value: remote.revision })
      if (session.id !== remote.id && session.id !== `sess_${remote.id}`) {
        await db.syncState.put({ key: `${SYNC_IDMAP_PREFIX}${session.id}`, value: remote.id })
      }
      if (pendingLocal.length > 0) await db.syncOutbox.bulkDelete(pendingLocal.map((p) => p.id))
      applied++
    }
  })

  return applied
}

async function drainOutbox(nowMs: number): Promise<{ pushed: number; conflicts: number; error: string | null }> {
  let pushed = 0
  let conflicts = 0

  for (;;) {
    const due = await db.syncOutbox
      .where('[status+nextAttemptAt]')
      .between(['pending', 0], ['pending', nowMs], true, true)
      .limit(MAX_BATCH_SIZE)
      .toArray()
    if (due.length === 0) break

    // Expire automatic retries older than 30 days into conflict state for explicit reconciliation.
    const active: SyncOutboxItem[] = []
    const expired: SyncOutboxItem[] = []
    for (const item of due) {
      if (nowMs - item.createdAt > MAX_RETRY_WINDOW_MS) expired.push(item)
      else active.push(item)
    }
    if (expired.length > 0) {
      await db.syncOutbox.bulkPut(
        expired.map((e) => ({
          ...e,
          status: 'conflict' as const,
          lastError: 'Queued offline for more than 30 days. Review and retry manually.',
        })),
      )
      conflicts += expired.length
    }
    if (active.length === 0) continue

    try {
      const { results } = await pushSyncBatch(
        active.map((item) => ({
          id: item.entityId,
          revision: item.revision,
          finishedAt: item.finishedAt,
          privateJson: item.privateJson,
          deleted: item.operation === 'delete_workout',
          idemKey: item.idemKey,
        })),
      )

      const toDelete: string[] = []
      const toConflict: SyncOutboxItem[] = []
      for (let i = 0; i < active.length; i++) {
        const item = active[i]
        const res = results[i]
        if (!res) continue
        if (res.status >= 200 && res.status < 300) {
          toDelete.push(item.id)
          pushed++
        } else if (res.status === 409 || res.status === 404 || res.status === 400) {
          toConflict.push({
            ...item,
            status: 'conflict',
            attempts: item.attempts + 1,
            lastError: res.error ?? 'A newer revision exists on another device.',
          })
          conflicts++
        }
      }
      if (toDelete.length > 0) await db.syncOutbox.bulkDelete(toDelete)
      if (toConflict.length > 0) await db.syncOutbox.bulkPut(toConflict)
      if (active.length < MAX_BATCH_SIZE) break
    } catch (err) {
      const apiErr = err instanceof CloudApiError ? err : null
      const backoff = computeBackoffMs(active[0]?.attempts ?? 0, apiErr?.retryAfterSec ?? null)
      const message = err instanceof Error ? err.message : 'Sync temporarily unavailable.'
      await db.syncOutbox.bulkPut(
        active.map((item) => ({
          ...item,
          attempts: item.attempts + 1,
          nextAttemptAt: nowMs + backoff,
          lastError: message,
        })),
      )
      return { pushed, conflicts, error: message }
    }
  }

  return { pushed, conflicts, error: null }
}

async function pullAllRemote(): Promise<{ pulled: number; error: string | null }> {
  const cursorRow = await db.syncState.get(SYNC_CURSOR_KEY)
  let cursor = typeof cursorRow?.value === 'string' ? cursorRow.value : null
  let pulled = 0

  for (let pageIdx = 0; pageIdx < MAX_PULL_PAGES; pageIdx++) {
    try {
      const page = await pullSyncChanges(cursor, MAX_BATCH_SIZE)
      pulled += await applyRemoteWorkouts(page.items)
      if (page.cursor !== cursor) {
        cursor = page.cursor
        await db.syncState.put({ key: SYNC_CURSOR_KEY, value: cursor })
      }
      if (!page.hasMore) break
    } catch (err) {
      return { pulled, error: err instanceof Error ? err.message : 'Could not fetch synced workouts.' }
    }
  }
  return { pulled, error: null }
}

async function pushScheduleMeta(): Promise<AccountProfile | null> {
  try {
    const routines = await listRoutines()
    const plannedDaysPerWeek = Math.max(1, plannedPerWeek(routines))
    const tzOffsetMin = -new Date().getTimezoneOffset()
    const profile = await patchAccountProfile({ plannedDaysPerWeek, tzOffsetMin })
    await db.syncState.put({ key: SYNC_PROFILE_KEY, value: profile })
    return profile
  } catch {
    return null
  }
}

/** Runs one full sync cycle (schedule metadata -> drain outbox -> pull remote changes). Re-runs if triggered mid-flight. */
export async function syncNow(nowMs: number = Date.now()): Promise<SyncRunResult> {
  if (syncInFlight) {
    syncQueuedAgain = true
    await syncInFlight
    if (!syncInFlight) return syncNow(Date.now())
    return syncInFlight
  }
  syncQueuedAgain = false
  syncInFlight = (async () => {
    const settings = await getSettings()
    if (!settings.cloudSyncEnabled) {
      return { pushed: 0, pulled: 0, conflicts: 0, pending: 0, error: null }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const pending = await db.syncOutbox.where('status').equals('pending').count().catch(() => 0)
      return { pushed: 0, pulled: 0, conflicts: 0, pending, error: null }
    }
    const token = await getAuthToken(false).catch(() => null)
    if (!token) {
      const pending = await db.syncOutbox.where('status').equals('pending').count().catch(() => 0)
      return { pushed: 0, pulled: 0, conflicts: 0, pending, error: null }
    }

    await pushScheduleMeta()
    const pushRes = await drainOutbox(nowMs)
    const pullRes = pushRes.error ? { pulled: 0, error: null } : await pullAllRemote()
    const error = pushRes.error ?? pullRes.error
    const pending = await db.syncOutbox.where('status').equals('pending').count()
    const conflicts = await db.syncOutbox.where('status').equals('conflict').count()

    if (!error) {
      await db.syncState.bulkPut([
        { key: SYNC_LAST_AT_KEY, value: nowMs },
        { key: SYNC_LAST_ERROR_KEY, value: null },
      ])
    } else {
      await db.syncState.put({ key: SYNC_LAST_ERROR_KEY, value: error })
    }

    return {
      pushed: pushRes.pushed,
      pulled: pullRes.pulled,
      conflicts,
      pending,
      error,
    }
  })().finally(() => {
    syncInFlight = null
  })
  const firstResult = await syncInFlight
  if (syncQueuedAgain) {
    syncQueuedAgain = false
    return syncNow(Date.now())
  }
  return firstResult
}

export async function triggerSyncNow(): Promise<SyncRunResult> {
  return syncNow()
}

/** Called once after opting into Cloud Sync: queues existing local workouts and runs an immediate sync. */
export async function enableAndInitialSync(): Promise<SyncRunResult> {
  await enqueueUnsyncedWorkouts()
  return syncNow()
}

/** Registers a single jittered reconnect listener and starts a background sync pass when signed in. */
export function startBackgroundSync(): void {
  if (typeof window !== 'undefined' && !onlineListenerBound) {
    onlineListenerBound = true
    window.addEventListener('online', () => {
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      const jitterMs = 500 + Math.round(Math.random() * 2000)
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        void syncNow()
      }, jitterMs)
    })
  }
  void syncNow()
}

export async function readSyncSummary(): Promise<SyncSummary> {
  const [pendingCount, conflictCount, lastAtRow, lastErrRow, profileRow] = await Promise.all([
    db.syncOutbox.where('status').equals('pending').count(),
    db.syncOutbox.where('status').equals('conflict').count(),
    db.syncState.get(SYNC_LAST_AT_KEY),
    db.syncState.get(SYNC_LAST_ERROR_KEY),
    db.syncState.get(SYNC_PROFILE_KEY),
  ])
  return {
    pendingCount,
    conflictCount,
    lastSyncedAt: typeof lastAtRow?.value === 'number' ? lastAtRow.value : null,
    lastError: typeof lastErrRow?.value === 'string' ? lastErrRow.value : null,
    cachedProfile: (profileRow?.value as AccountProfile | null) ?? null,
  }
}

export async function saveCachedProfile(profile: AccountProfile | null): Promise<void> {
  await db.syncState.put({ key: SYNC_PROFILE_KEY, value: profile })
}

/** Clears local sync queue and cursor on sign-out or account deletion; never touches local workouts. */
export async function clearLocalCloudState(): Promise<void> {
  await db.transaction('rw', [db.syncOutbox, db.syncState], async () => {
    await db.syncOutbox.clear()
    await db.syncState.clear()
  })
}

/** Resolves a conflict item by discarding the conflicting outbox entry and letting the server version win on next pull. */
export async function discardConflictItems(): Promise<void> {
  const conflicts = await db.syncOutbox.where('status').equals('conflict').toArray()
  if (conflicts.length > 0) await db.syncOutbox.bulkDelete(conflicts.map((c) => c.id))
}
