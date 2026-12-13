// Offline-first background sync engine for Milestone 6a.
// - Local Dexie commits ALWAYS succeed before any sync attempt.
// - Account-scoped revisions, ID maps, cursors, and outbox rows prevent cross-account uploads on shared devices (P0 Fix #3).
// - Push batches cap BOTH item count (<= 50) AND UTF-8 payload byte size (<= 1.2 MB) (P0 Fix #5).
// - Handles 410 CURSOR_EXPIRED by clearing the cursor and restarting pull cleanly.
// - Reconnect listener adds randomized jitter (500-2500 ms) to prevent reconnect storms.

import { listRoutines } from '../db/routineReads'
import { db, type LoggedSet, type Session, type SyncOutboxItem } from '../db/schema'
import { getSettings } from '../db/settings'
import {
  cursorKeyFor,
  enqueueUnsyncedForAccount,
  idMapKeyFor,
  idMapPrefixFor,
  revKeyFor,
  SYNC_ACTIVE_ACCOUNT_KEY,
  SYNC_LAST_AT_KEY,
  SYNC_LAST_ERROR_KEY,
  SYNC_LOCAL_OWNER_KEY,
  SYNC_PROFILE_KEY,
  type AllowlistedRoutineSlot,
  type AllowlistedWorkoutSummary,
  type SyncedWorkoutPayload,
} from '../db/syncQueue'
import { plannedPerWeek } from '../lib/analytics'
import {
  CloudApiError,
  fetchAccountProfile,
  patchAccountProfile,
  pullSyncChanges,
  pushSyncBatch,
  type SyncPushChange,
} from './api'
import { getAuthToken } from './auth'
import type { AccountProfile, RemoteWorkout, SyncSummary } from './types'

const MAX_BATCH_SIZE = 50
const MAX_BATCH_UTF8_BYTES = 1_200_000
const MAX_RETRY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
const BASE_BACKOFF_MS = 2_000
const MAX_BACKOFF_MS = 30 * 60 * 1000
const MAX_PULL_PAGES = 20

const textEncoder = new TextEncoder()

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

/** Converts one Dexie outbox row into a discriminated `/api/m6/sync` payload object. */
export function toPushChange(item: SyncOutboxItem): SyncPushChange {
  if (item.operation === 'upsert_routine' || item.operation === 'delete_routine') {
    let slots: AllowlistedRoutineSlot[] = []
    if (item.operation === 'upsert_routine' && item.routineSlotsJson) {
      try {
        const parsed = JSON.parse(item.routineSlotsJson)
        if (Array.isArray(parsed)) slots = parsed as AllowlistedRoutineSlot[]
      } catch {
        slots = []
      }
    }
    return {
      kind: 'routine',
      id: item.entityId,
      revision: item.revision,
      name: item.routineName ?? 'Routine',
      slots,
      deleted: item.operation === 'delete_routine',
      idemKey: item.idemKey,
    }
  }

  let summary: AllowlistedWorkoutSummary | null = null
  if (item.operation === 'upsert_workout' && item.summaryJson) {
    try {
      summary = JSON.parse(item.summaryJson) as AllowlistedWorkoutSummary
    } catch {
      summary = null
    }
  }
  return {
    kind: 'workout',
    id: item.entityId,
    revision: item.revision,
    finishedAt: item.finishedAt,
    privateJson: item.privateJson,
    summary,
    deleted: item.operation === 'delete_workout',
    idemKey: item.idemKey,
  }
}

/** Slices outbox items into sub-batches that satisfy BOTH `<= MAX_BATCH_SIZE` and `<= MAX_BATCH_UTF8_BYTES`. */
export function splitByteBudgetedBatches(
  items: readonly SyncOutboxItem[],
  maxBytes: number = MAX_BATCH_UTF8_BYTES,
  maxItems: number = MAX_BATCH_SIZE,
): Array<{ items: SyncOutboxItem[]; changes: SyncPushChange[] }> {
  const batches: Array<{ items: SyncOutboxItem[]; changes: SyncPushChange[] }> = []
  let curItems: SyncOutboxItem[] = []
  let curChanges: SyncPushChange[] = []
  let curBytes = 32 // {"changes":[]}

  for (const item of items) {
    const change = toPushChange(item)
    const itemBytes = textEncoder.encode(JSON.stringify(change)).byteLength + 2
    if (curItems.length > 0 && (curItems.length >= maxItems || curBytes + itemBytes > maxBytes)) {
      batches.push({ items: curItems, changes: curChanges })
      curItems = []
      curChanges = []
      curBytes = 32
    }
    curItems.push(item)
    curChanges.push(change)
    curBytes += itemBytes
  }
  if (curItems.length > 0) {
    batches.push({ items: curItems, changes: curChanges })
  }
  return batches
}

/** Applies a page of remote workouts & tombstones into local Dexie without clobbering newer pending local edits. */
export async function applyRemoteWorkouts(items: readonly RemoteWorkout[], accountId = 'local'): Promise<number> {
  if (items.length === 0) return 0
  let applied = 0

  await db.transaction('rw', [db.sessions, db.loggedSets, db.syncOutbox, db.syncState], async () => {
    const idMapPrefix = idMapPrefixFor(accountId, 'workout')
    for (const remote of items) {
      const revKey = revKeyFor(accountId, 'workout', remote.id)
      const revRow = await db.syncState.get(revKey)
      const localRev = typeof revRow?.value === 'number' ? revRow.value : 0

      // Never silently overwrite a workout that has a pending local edit at an equal or newer revision.
      const pendingLocal = (await db.syncOutbox.where('entityId').equals(remote.id).toArray()).filter(
        (p) => (p.accountId ?? 'local') === accountId && (p.operation === 'upsert_workout' || p.operation === 'delete_workout'),
      )
      if (pendingLocal.some((p) => p.status === 'pending' && p.revision >= remote.revision)) {
        continue
      }
      if (localRev >= remote.revision && pendingLocal.length === 0) {
        continue
      }

      if (remote.deletedAt !== null) {
        const candidates = [remote.id, `sess_${remote.id}`]
        const mapped = await db.syncState
          .where('key')
          .startsWith(idMapPrefix)
          .filter((row) => row.value === remote.id)
          .first()
        if (mapped) candidates.push(mapped.key.slice(idMapPrefix.length))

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
        await db.syncState.put({ key: idMapKeyFor(accountId, 'workout', session.id), value: remote.id })
      }
      if (pendingLocal.length > 0) await db.syncOutbox.bulkDelete(pendingLocal.map((p) => p.id))
      applied++
    }
  })

  return applied
}

async function drainOutbox(
  accountId: string,
  nowMs: number,
): Promise<{ pushed: number; conflicts: number; error: string | null }> {
  let pushed = 0
  let conflicts = 0

  for (;;) {
    const due = await db.syncOutbox
      .where('[status+nextAttemptAt]')
      .between(['pending', 0], ['pending', nowMs], true, true)
      .limit(MAX_BATCH_SIZE)
      .toArray()
    if (due.length === 0) break

    const owned: SyncOutboxItem[] = []
    const expired: SyncOutboxItem[] = []
    for (const item of due) {
      // Account-switch guard (P0 Fix #3): skip rows queued under a different account.
      if (item.accountId && item.accountId !== accountId) continue
      if (nowMs - item.createdAt > MAX_RETRY_WINDOW_MS) expired.push(item)
      else owned.push(item)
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
    if (owned.length === 0) {
      if (due.length < MAX_BATCH_SIZE) break
      break
    }

    // P0 Fix #5: Cap every HTTP batch by both item count and UTF-8 byte budget.
    const subBatches = splitByteBudgetedBatches(owned)
    for (const batch of subBatches) {
      try {
        const { results } = await pushSyncBatch(batch.changes)
        const toDelete: string[] = []
        const toConflict: SyncOutboxItem[] = []
        for (let i = 0; i < batch.items.length; i++) {
          const item = batch.items[i]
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
      } catch (err) {
        const apiErr = err instanceof CloudApiError ? err : null
        const backoff = computeBackoffMs(batch.items[0]?.attempts ?? 0, apiErr?.retryAfterSec ?? null)
        const message = err instanceof Error ? err.message : 'Sync temporarily unavailable.'
        await db.syncOutbox.bulkPut(
          batch.items.map((item) => ({
            ...item,
            attempts: item.attempts + 1,
            nextAttemptAt: nowMs + backoff,
            lastError: message,
          })),
        )
        return { pushed, conflicts, error: message }
      }
    }

    if (due.length < MAX_BATCH_SIZE) break
  }

  return { pushed, conflicts, error: null }
}

async function pullAllRemote(accountId: string): Promise<{ pulled: number; error: string | null }> {
  const cKey = cursorKeyFor(accountId)
  const cursorRow = await db.syncState.get(cKey)
  let cursor = typeof cursorRow?.value === 'string' ? cursorRow.value : null
  let pulled = 0
  let resetOnce = false

  for (let pageIdx = 0; pageIdx < MAX_PULL_PAGES; pageIdx++) {
    try {
      const page = await pullSyncChanges(cursor, MAX_BATCH_SIZE)
      pulled += await applyRemoteWorkouts(page.items, accountId)
      if (page.cursor !== cursor) {
        cursor = page.cursor
        await db.syncState.put({ key: cKey, value: cursor })
      }
      if (!page.hasMore) break
    } catch (err) {
      if (err instanceof CloudApiError && err.status === 410 && !resetOnce) {
        // Server cursor expired (410 CURSOR_EXPIRED) -> clear cursor and resync cleanly from the start.
        resetOnce = true
        cursor = null
        await db.syncState.put({ key: cKey, value: null })
        continue
      }
      return { pulled, error: err instanceof Error ? err.message : 'Could not fetch synced workouts.' }
    }
  }
  return { pulled, error: null }
}

async function resolveProfileAndSyncSchedule(): Promise<AccountProfile | null> {
  const profileRow = await db.syncState.get(SYNC_PROFILE_KEY)
  let profile = (profileRow?.value as AccountProfile | null | undefined) ?? null
  if (!profile) {
    profile = await fetchAccountProfile().catch(() => null)
    if (profile) {
      await db.syncState.bulkPut([
        { key: SYNC_PROFILE_KEY, value: profile },
        { key: SYNC_ACTIVE_ACCOUNT_KEY, value: profile.userId },
      ])
    }
  }
  if (!profile) return null

  try {
    const routines = await listRoutines()
    const plannedDaysPerWeek = Math.max(1, plannedPerWeek(routines))
    const tzOffsetMin = -new Date().getTimezoneOffset()
    // Skip redundant PATCH when schedule metadata hasn't changed.
    if (profile.plannedDaysPerWeek !== plannedDaysPerWeek || profile.tzOffsetMin !== tzOffsetMin) {
      const updated = await patchAccountProfile({ plannedDaysPerWeek, tzOffsetMin })
      await db.syncState.bulkPut([
        { key: SYNC_PROFILE_KEY, value: updated },
        { key: SYNC_ACTIVE_ACCOUNT_KEY, value: updated.userId },
      ])
      return updated
    }
  } catch {
    // Non-fatal: still drain/pull workouts cleanly.
  }
  return profile
}

/** Runs one full sync cycle (profile & schedule -> drain outbox -> pull remote changes). Re-runs if triggered mid-flight. */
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

    const profile = await resolveProfileAndSyncSchedule()
    const accountId = profile?.userId ?? 'local'
    if (profile && profile.cloudSyncOptInAt === null) {
      const pending = await db.syncOutbox.where('status').equals('pending').count()
      return { pushed: 0, pulled: 0, conflicts: 0, pending, error: null }
    }

    const pushRes = await drainOutbox(accountId, nowMs)
    const pullRes = pushRes.error ? { pulled: 0, error: null } : await pullAllRemote(accountId)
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

/** Called once after opting into Cloud Sync (or turning Show lift weights ON): queues local history + routines and syncs. */
export async function enableAndInitialSync(
  profile: AccountProfile,
  options: { forceRefreshSummaries?: boolean } = {},
): Promise<SyncRunResult & { blockedByForeignOwner: boolean }> {
  await saveCachedProfile(profile)
  const queued = await enqueueUnsyncedForAccount(
    profile.userId,
    profile.showWeightsPublic,
    options.forceRefreshSummaries ?? false,
  )
  const run = await syncNow()
  return { ...run, blockedByForeignOwner: queued.blockedByForeignOwner }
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
  const [pendingCount, conflictCount, lastAtRow, lastErrRow, profileRow, ownerRow, sessionCount] = await Promise.all([
    db.syncOutbox.where('status').equals('pending').count(),
    db.syncOutbox.where('status').equals('conflict').count(),
    db.syncState.get(SYNC_LAST_AT_KEY),
    db.syncState.get(SYNC_LAST_ERROR_KEY),
    db.syncState.get(SYNC_PROFILE_KEY),
    db.syncState.get(SYNC_LOCAL_OWNER_KEY),
    db.sessions.count(),
  ])
  const cachedProfile = (profileRow?.value as AccountProfile | null) ?? null
  const localOwner = typeof ownerRow?.value === 'string' && ownerRow.value.length > 0 ? ownerRow.value : null
  const blockedByForeignOwner = Boolean(cachedProfile && localOwner && localOwner !== cachedProfile.userId && sessionCount > 0)

  return {
    pendingCount,
    conflictCount,
    lastSyncedAt: typeof lastAtRow?.value === 'number' ? lastAtRow.value : null,
    lastError: typeof lastErrRow?.value === 'string' ? lastErrRow.value : null,
    cachedProfile,
    blockedByForeignOwner,
  }
}

export async function saveCachedProfile(profile: AccountProfile | null): Promise<void> {
  await db.syncState.bulkPut([
    { key: SYNC_PROFILE_KEY, value: profile },
    { key: SYNC_ACTIVE_ACCOUNT_KEY, value: profile?.userId ?? null },
  ])
}

/**
 * Clears local sync queue and cursor on sign-out or account deletion; never touches local workouts.
 * Keeps `localOwnerAccountId` across sign-out so a different account signing in on the same device
 * cannot accidentally upload the previous user's local history (P0 Fix #3).
 */
export async function clearLocalCloudState(opts: { resetLocalOwner?: boolean } = {}): Promise<void> {
  await db.transaction('rw', [db.syncOutbox, db.syncState], async () => {
    const prevOwner = opts.resetLocalOwner ? null : await db.syncState.get(SYNC_LOCAL_OWNER_KEY)
    await db.syncOutbox.clear()
    await db.syncState.clear()
    if (prevOwner && typeof prevOwner.value === 'string' && prevOwner.value.length > 0) {
      await db.syncState.put(prevOwner)
    }
  })
}

/** Resolves a conflict item by discarding the conflicting outbox entry and letting the server version win on next pull. */
export async function discardConflictItems(): Promise<void> {
  const conflicts = await db.syncOutbox.where('status').equals('conflict').toArray()
  if (conflicts.length > 0) await db.syncOutbox.bulkDelete(conflicts.map((c) => c.id))
}
