// Pure Dexie-only durable outbox queue helper for M6a multi-device cloud sync & profile projections.
// Imported only by lazy write engines (sessions.ts, history.ts, routines.ts, undoDelete.ts, lifts.ts)
// and src/online/sync.ts — never in cold entry.
// Zero network calls: local Dexie commits always succeed offline first.

import { db, type Exercise, type LoggedSet, type Routine, type Session, type SyncOutboxItem } from './schema'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface SyncedWorkoutPayload {
  schema: 1
  session: Session
  sets: LoggedSet[]
}

export interface AllowlistedExerciseSummary {
  name: string
  setsCount: number
  topWeightKg?: number | null
}

export interface AllowlistedWorkoutSummary {
  dayIso: string // YYYY-MM-DD local date only (never clock time)
  routineName: string
  durationMin: number
  setsCount: number
  prCount: number
  exercises: AllowlistedExerciseSummary[]
  weightsKg: number[] | null
}

export interface AllowlistedRoutineSlot {
  exerciseName: string
  exerciseId: string | null
  targetSets: number
  repMin: number
  repMax: number
  trackingMode: 'reps' | 'seconds'
  restSeconds: number
}

export const SYNC_ACTIVE_ACCOUNT_KEY = 'activeAccountId'
export const SYNC_LOCAL_OWNER_KEY = 'localOwnerAccountId'
export const SYNC_LAST_AT_KEY = 'lastSyncedAt'
export const SYNC_LAST_ERROR_KEY = 'lastSyncError'
export const SYNC_PROFILE_KEY = 'cachedProfile'

export function revKeyFor(accountId: string, kind: 'workout' | 'routine', entityId: string): string {
  return `rev:${accountId}:${kind}:${entityId}`
}

export function idMapKeyFor(accountId: string, kind: 'workout' | 'routine', localId: string): string {
  return `idmap:${accountId}:${kind}:${localId}`
}

export function idMapPrefixFor(accountId: string, kind: 'workout' | 'routine'): string {
  return `idmap:${accountId}:${kind}:`
}

export function cursorKeyFor(accountId: string): string {
  return `cursor:${accountId}:workout`
}

/** Reads the currently active signed-in cloud accountId (or 'default' only when legacy tests omit cachedProfile). */
async function resolveActiveAccountContext(): Promise<{ accountId: string; showWeightsPublic: boolean } | null> {
  const enabledRow = await db.settings.get('cloudSyncEnabled')
  if (enabledRow?.value !== true) return null
  const [activeRow, profileRow] = await Promise.all([
    db.syncState.get(SYNC_ACTIVE_ACCOUNT_KEY),
    db.syncState.get(SYNC_PROFILE_KEY),
  ])
  const profile = profileRow?.value as { userId?: unknown; showWeightsPublic?: unknown } | null | undefined
  const accountId =
    typeof activeRow?.value === 'string' && activeRow.value.length > 0
      ? activeRow.value
      : typeof profile?.userId === 'string' && profile.userId.length > 0
        ? profile.userId
        : 'local'
  return {
    accountId,
    showWeightsPublic: profile?.showWeightsPublic === true,
  }
}

/** Resolves a canonical lowercase UUID for a local Session.id or Routine.id, scoped by accountId. */
export async function resolveCloudEntityId(
  localId: string,
  kind: 'workout' | 'routine',
  accountId: string,
): Promise<string> {
  const lower = localId.toLowerCase()
  if (UUID_RE.test(lower)) return lower
  const prefix = kind === 'workout' ? 'sess_' : 'routine_'
  if (lower.startsWith(prefix)) {
    const tail = lower.slice(prefix.length)
    if (UUID_RE.test(tail)) return tail
  }
  const mapKey = idMapKeyFor(accountId, kind, localId)
  const existing = await db.syncState.get(mapKey)
  if (typeof existing?.value === 'string' && UUID_RE.test(existing.value)) return existing.value
  const generated = crypto.randomUUID().toLowerCase()
  await db.syncState.put({ key: mapKey, value: generated })
  return generated
}

export async function resolveWorkoutCloudId(sessionId: string, accountId = 'local'): Promise<string> {
  return resolveCloudEntityId(sessionId, 'workout', accountId)
}

function parseFinishedMs(session: Pick<Session, 'completedAt' | 'startedAt'>, fallbackMs: number): number {
  const ms = Date.parse(session.completedAt ?? session.startedAt)
  return Number.isFinite(ms) && ms > 0 ? Math.trunc(ms) : fallbackMs
}

function formatLocalDayIso(ms: number): string {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Builds the strict allowlisted workout summary projection.
 * NEVER includes private notes, gym profile names, clock times, body stats, or RPE/RIR.
 * Lift weights are omitted unless `includeWeights` is explicitly true.
 */
export function buildWorkoutSummary(
  session: Session,
  sets: readonly LoggedSet[],
  exercisesById: ReadonlyMap<string, Pick<Exercise, 'id' | 'name' | 'isCustom'>>,
  includeWeights: boolean,
  fallbackMs: number = Date.now(),
): AllowlistedWorkoutSummary {
  const finishedMs = parseFinishedMs(session, fallbackMs)
  const startedMs = Date.parse(session.startedAt)
  const durationMin =
    Number.isFinite(startedMs) && finishedMs >= startedMs
      ? Math.min(600, Math.max(0, Math.round((finishedMs - startedMs) / 60_000)))
      : 0

  const counting = sets.filter((s) => s.setType !== 'warmup').sort((a, b) => a.setOrder - b.setOrder)
  const byExercise = new Map<string, { name: string; setsCount: number; topWeightKg: number }>()
  for (const s of counting) {
    const ex = exercisesById.get(s.exerciseId)
    const label = ex?.name?.trim() || s.exerciseId
    const entry = byExercise.get(s.exerciseId)
    const wKg = Number.isFinite(s.weightKg) && s.weightKg > 0 ? Math.round(s.weightKg * 10) / 10 : 0
    if (entry) {
      entry.setsCount++
      if (wKg > entry.topWeightKg) entry.topWeightKg = wKg
    } else if (byExercise.size < 20) {
      byExercise.set(s.exerciseId, { name: label.slice(0, 60), setsCount: 1, topWeightKg: wKg })
    }
  }

  const exercises: AllowlistedExerciseSummary[] = []
  const weights: number[] = []
  for (const item of byExercise.values()) {
    if (includeWeights && item.topWeightKg > 0) {
      exercises.push({ name: item.name, setsCount: item.setsCount, topWeightKg: item.topWeightKg })
      weights.push(item.topWeightKg)
    } else {
      exercises.push({ name: item.name, setsCount: item.setsCount })
    }
  }

  return {
    dayIso: formatLocalDayIso(finishedMs),
    routineName: (session.routineSnapshotName || 'Workout').trim().slice(0, 60) || 'Workout',
    durationMin,
    setsCount: counting.length,
    prCount: 0,
    exercises,
    weightsKg: includeWeights && weights.length > 0 ? weights : null,
  }
}

/**
 * Builds the strict allowlisted routine slot projection (never includes weekday scheduleDays or incrementOverrideKg).
 */
export function buildRoutineSlots(
  routine: Routine,
  exercisesById: ReadonlyMap<string, Pick<Exercise, 'id' | 'name' | 'isCustom' | 'trackingMode'>>,
): AllowlistedRoutineSlot[] {
  return [...routine.slots]
    .sort((a, b) => a.order - b.order)
    .slice(0, 20)
    .map((slot) => {
      const ex = exercisesById.get(slot.exerciseId)
      return {
        exerciseName: (ex?.name?.trim() || 'Custom lift').slice(0, 60),
        exerciseId: ex && !ex.isCustom ? ex.id : null,
        targetSets: slot.targetSets,
        repMin: slot.repMin,
        repMax: slot.repMax,
        trackingMode: ex?.trackingMode === 'seconds' ? 'seconds' : 'reps',
        restSeconds: slot.restSeconds,
      }
    })
}

async function loadExerciseMap(): Promise<Map<string, Exercise>> {
  const rows = await db.exercises.toArray()
  return new Map(rows.map((e) => [e.id, e]))
}

/**
 * Enqueues a durable workout upsert inside the caller's active Dexie transaction when cloud sync is enabled.
 * Replaces any older unsent pending item for the same workout so edits coalesce cleanly with a fresh revision & idemKey.
 */
export async function enqueueWorkoutUpsertInTx(
  session: Session,
  sets: readonly LoggedSet[],
  exercisesById?: ReadonlyMap<string, Exercise>,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  const ctx = await resolveActiveAccountContext()
  if (!ctx) return null
  const exMap = exercisesById ?? (await loadExerciseMap())
  return writeWorkoutOutboxEntry(session, sets, 'upsert_workout', ctx.accountId, ctx.showWeightsPublic, exMap, nowMs)
}

/**
 * Enqueues a durable workout deletion tombstone inside the caller's active Dexie transaction when cloud sync is enabled.
 */
export async function enqueueWorkoutDeleteInTx(
  session: Pick<Session, 'id' | 'startedAt' | 'completedAt'>,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  const ctx = await resolveActiveAccountContext()
  if (!ctx) return null
  return writeWorkoutOutboxEntry(session, [], 'delete_workout', ctx.accountId, false, null, nowMs)
}

export async function writeWorkoutOutboxEntry(
  session: Session | Pick<Session, 'id' | 'startedAt' | 'completedAt'>,
  sets: readonly LoggedSet[],
  operation: 'upsert_workout' | 'delete_workout',
  accountId: string,
  showWeightsPublic: boolean,
  exercisesById: ReadonlyMap<string, Pick<Exercise, 'id' | 'name' | 'isCustom'>> | null,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem> {
  const entityId = await resolveCloudEntityId(session.id, 'workout', accountId)
  const revKey = revKeyFor(accountId, 'workout', entityId)
  const revRow = await db.syncState.get(revKey)
  const prevRev = typeof revRow?.value === 'number' && Number.isInteger(revRow.value) && revRow.value >= 0 ? revRow.value : 0
  const revision = prevRev + 1
  await db.syncState.put({ key: revKey, value: revision })

  // Coalesce any older unsent outbox rows for the same workout entity & account.
  const stale = (await db.syncOutbox.where('entityId').equals(entityId).toArray()).filter(
    (row) => (row.accountId ?? 'local') === accountId && (row.operation === 'upsert_workout' || row.operation === 'delete_workout'),
  )
  if (stale.length > 0) {
    await db.syncOutbox.bulkDelete(stale.map((row) => row.id))
  }

  const orderedSets = [...sets].sort((a, b) => a.setOrder - b.setOrder)
  const privateJson =
    operation === 'upsert_workout'
      ? JSON.stringify({
          schema: 1,
          session: session as Session,
          sets: orderedSets,
        } satisfies SyncedWorkoutPayload)
      : null

  const summaryJson =
    operation === 'upsert_workout'
      ? JSON.stringify(
          buildWorkoutSummary(session as Session, orderedSets, exercisesById ?? new Map(), showWeightsPublic, nowMs),
        )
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
    summaryJson,
    accountId,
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
 * Enqueues a durable routine projection upsert inside the caller's active Dexie transaction when cloud sync is enabled.
 * Skips template routines (only user routines are shared).
 */
export async function enqueueRoutineUpsertInTx(
  routine: Routine,
  exercisesById?: ReadonlyMap<string, Exercise>,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  if (routine.isTemplate) return null
  const ctx = await resolveActiveAccountContext()
  if (!ctx) return null
  const exMap = exercisesById ?? (await loadExerciseMap())
  return writeRoutineOutboxEntry(routine, 'upsert_routine', ctx.accountId, exMap, nowMs)
}

/**
 * Enqueues a durable routine deletion tombstone inside the caller's active Dexie transaction when cloud sync is enabled.
 */
export async function enqueueRoutineDeleteInTx(
  routine: Pick<Routine, 'id' | 'isTemplate' | 'name'>,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem | null> {
  if (routine.isTemplate) return null
  const ctx = await resolveActiveAccountContext()
  if (!ctx) return null
  return writeRoutineOutboxEntry(routine, 'delete_routine', ctx.accountId, null, nowMs)
}

export async function writeRoutineOutboxEntry(
  routine: Routine | Pick<Routine, 'id' | 'isTemplate' | 'name'>,
  operation: 'upsert_routine' | 'delete_routine',
  accountId: string,
  exercisesById: ReadonlyMap<string, Pick<Exercise, 'id' | 'name' | 'isCustom' | 'trackingMode'>> | null,
  nowMs: number = Date.now(),
): Promise<SyncOutboxItem> {
  const entityId = await resolveCloudEntityId(routine.id, 'routine', accountId)
  const revKey = revKeyFor(accountId, 'routine', entityId)
  const revRow = await db.syncState.get(revKey)
  const prevRev = typeof revRow?.value === 'number' && Number.isInteger(revRow.value) && revRow.value >= 0 ? revRow.value : 0
  const revision = prevRev + 1
  await db.syncState.put({ key: revKey, value: revision })

  const stale = (await db.syncOutbox.where('entityId').equals(entityId).toArray()).filter(
    (row) => (row.accountId ?? 'local') === accountId && (row.operation === 'upsert_routine' || row.operation === 'delete_routine'),
  )
  if (stale.length > 0) {
    await db.syncOutbox.bulkDelete(stale.map((row) => row.id))
  }

  const routineSlotsJson =
    operation === 'upsert_routine'
      ? JSON.stringify(buildRoutineSlots(routine as Routine, exercisesById ?? new Map()))
      : null

  const item: SyncOutboxItem = {
    id: crypto.randomUUID(),
    idemKey: crypto.randomUUID(),
    entityId,
    sessionId: routine.id,
    operation,
    revision,
    finishedAt: nowMs,
    privateJson: null,
    routineName: routine.name.trim().slice(0, 60) || 'Routine',
    routineSlotsJson,
    accountId,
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
 * Queues all local finished workouts & user routines that do not yet have a synced revision for `accountId`.
 * Guards against cross-account leakage (P0 Fix #3): if another cloud account owns the existing local history,
 * refuses to silently enqueue the previous user's workouts under the new account.
 */
export async function enqueueUnsyncedForAccount(
  accountId: string,
  showWeightsPublic: boolean,
  forceRefreshSummaries = false,
  nowMs: number = Date.now(),
): Promise<{ workouts: number; routines: number; blockedByForeignOwner: boolean }> {
  return db.transaction(
    'rw',
    [db.sessions, db.loggedSets, db.routines, db.exercises, db.syncOutbox, db.syncState],
    async () => {
      const ownerRow = await db.syncState.get(SYNC_LOCAL_OWNER_KEY)
      const localOwner = typeof ownerRow?.value === 'string' && ownerRow.value.length > 0 ? ownerRow.value : null
      const sessionCount = await db.sessions.count()
      if (localOwner && localOwner !== accountId && sessionCount > 0) {
        return { workouts: 0, routines: 0, blockedByForeignOwner: true }
      }
      if (!localOwner) {
        await db.syncState.put({ key: SYNC_LOCAL_OWNER_KEY, value: accountId })
      }
      await db.syncState.put({ key: SYNC_ACTIVE_ACCOUNT_KEY, value: accountId })

      const exMap = await loadExerciseMap()
      const sessions = await db.sessions.toArray()
      let workouts = 0
      for (const session of sessions) {
        const entityId = await resolveCloudEntityId(session.id, 'workout', accountId)
        const revRow = await db.syncState.get(revKeyFor(accountId, 'workout', entityId))
        const existingRev = typeof revRow?.value === 'number' ? revRow.value : 0
        if (existingRev > 0 && !forceRefreshSummaries) continue
        const sets = await db.loggedSets.where('sessionId').equals(session.id).toArray()
        await writeWorkoutOutboxEntry(session, sets, 'upsert_workout', accountId, showWeightsPublic, exMap, nowMs)
        workouts++
      }

      const allRoutines = await db.routines.toArray()
      let routines = 0
      for (const r of allRoutines) {
        if (r.isTemplate) continue
        const entityId = await resolveCloudEntityId(r.id, 'routine', accountId)
        const revRow = await db.syncState.get(revKeyFor(accountId, 'routine', entityId))
        const existingRev = typeof revRow?.value === 'number' ? revRow.value : 0
        if (existingRev > 0 && !forceRefreshSummaries) continue
        await writeRoutineOutboxEntry(r, 'upsert_routine', accountId, exMap, nowMs)
        routines++
      }

      return { workouts, routines, blockedByForeignOwner: false }
    },
  )
}
