import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportBackupJson, importBackupJson } from '../db/backup'
import { deleteSession, updateLoggedSet } from '../db/history'
import { seedBuiltInLifts } from '../db/lifts'
import { deleteRoutine, saveRoutine } from '../db/routines'
import { db, type LoggedSet, type Session } from '../db/schema'
import { getSettings, updateSettings } from '../db/settings'
import {
  enqueueUnsyncedForAccount,
  resolveWorkoutCloudId,
  SYNC_ACTIVE_ACCOUNT_KEY,
  SYNC_PROFILE_KEY,
} from '../db/syncQueue'
import { makeStoredWeight } from '../lib/units'
import {
  applyRemoteWorkouts,
  clearLocalCloudState,
  computeBackoffMs,
  readSyncSummary,
  saveCachedProfile,
  splitByteBudgetedBatches,
  syncNow,
} from './sync'
import type { AccountProfile } from './types'

const PROFILE_A: AccountProfile = {
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  username: 'kelvin_lifts',
  displayName: 'Kelvin',
  memberNumber: 1,
  isFoundingMember: true,
  visibility: 'private',
  showWeightsPublic: false,
  usernameChangedAt: null,
  cloudSyncOptInAt: 1_700_000_000_000,
  profileSharingOptInAt: 1_700_000_000_000,
  plannedDaysPerWeek: 3,
  tzOffsetMin: -new Date().getTimezoneOffset(),
  privacyVersion: 1,
  audienceEpoch: 1,
  pendingIncomingCount: 0,
  createdAt: 1_700_000_000_000,
}

function makeSession(id: string, iso: string, name = 'Upper A'): Session {
  return {
    id,
    startedAt: iso,
    completedAt: iso,
    routineId: null,
    routineSnapshotName: name,
    isOffDayFrozen: false,
    notes: 'private gym note',
    source: 'live',
  }
}

function makeSet(id: string, sessionId: string, weightLb = 135, reps = 8): LoggedSet {
  return {
    id,
    sessionId,
    exerciseId: 'barbell_bench_press',
    repRangeKey: '5-8',
    setOrder: 1,
    setType: 'working',
    ...makeStoredWeight(weightLb, 'lb'),
    reps,
    isOffDayFrozen: false,
    completedAt: '2026-12-13T18:00:00.000Z',
  }
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  await seedBuiltInLifts()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  })
  vi.stubGlobal('window', {
    __CLIFTS_TEST_AUTH__: {
      getSession: async () => ({ mode: 'local', subject: 'local_tester', suggestedName: 'Kelvin' }),
      getToken: async () => 'test-bearer-token',
      signIn: async (name: string) => ({ mode: 'local', subject: 'local_tester', suggestedName: name }),
      signOut: async () => {},
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Dexie v6 syncOutbox, routine projections, backup guard & account-switch isolation', () => {
  it('writes zero outbox entries while offline-only, then queues allowlisted workout summaries & routine projections', async () => {
    const sessUuid = '11111111-1111-4111-8111-111111111111'
    const sessionId = `sess_${sessUuid}`
    await db.sessions.add(makeSession(sessionId, '2026-12-12T18:00:00.000Z'))
    await db.loggedSets.add(makeSet('set-1', sessionId, 135, 8))

    await updateLoggedSet('set-1', { reps: 9 })
    expect(await db.syncOutbox.count()).toBe(0)

    await updateSettings({ cloudSyncEnabled: true })
    await saveCachedProfile(PROFILE_A)
    const queued = await enqueueUnsyncedForAccount(PROFILE_A.userId, false, false, 1_700_000_000_000)
    expect(queued).toEqual({ workouts: 1, routines: 0, blockedByForeignOwner: false })

    const rows = await db.syncOutbox.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      entityId: sessUuid,
      sessionId,
      operation: 'upsert_workout',
      revision: 1,
      accountId: PROFILE_A.userId,
      status: 'pending',
    })
    // Allowlisted summary NEVER includes private notes or lift weights when showWeightsPublic = false!
    expect(rows[0].summaryJson).toBeTruthy()
    expect(rows[0].summaryJson).not.toContain('private gym note')
    expect(JSON.parse(rows[0].summaryJson!).weightsKg).toBeNull()

    // Routine save & delete enqueue allowlisted routine projections (zero scheduleDays / incrementOverrideKg).
    const r = await saveRoutine({
      name: 'Upper A',
      scheduleDays: [0, 3],
      slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 120 }],
    })
    const routineItems = (await db.syncOutbox.toArray()).filter((x) => x.operation === 'upsert_routine')
    expect(routineItems).toHaveLength(1)
    expect(routineItems[0].routineName).toBe('Upper A')
    expect(routineItems[0].routineSlotsJson).not.toContain('scheduleDays')
    expect(JSON.parse(routineItems[0].routineSlotsJson!)[0]).toMatchObject({
      exerciseId: 'barbell_bench_press',
      targetSets: 3,
      repMin: 6,
      repMax: 10,
    })

    await deleteRoutine(r.id)
    const delRoutineItems = (await db.syncOutbox.toArray()).filter((x) => x.operation === 'delete_routine')
    expect(delRoutineItems).toHaveLength(1)

    // Subsequent workout edit coalesces to rev 2; delete coalesces to rev 3 tombstone.
    await updateLoggedSet('set-1', { reps: 10 })
    const workoutRowsAfterEdit = (await db.syncOutbox.toArray()).filter((x) => x.entityId === sessUuid)
    expect(workoutRowsAfterEdit).toHaveLength(1)
    expect(workoutRowsAfterEdit[0].revision).toBe(2)

    await deleteSession(sessionId)
    const workoutRowsAfterDel = (await db.syncOutbox.toArray()).filter((x) => x.entityId === sessUuid)
    expect(workoutRowsAfterDel).toHaveLength(1)
    expect(workoutRowsAfterDel[0]).toMatchObject({ operation: 'delete_workout', revision: 3, privateJson: null })
  })

  it('prevents cross-account uploads on sign-out/switch (P0 #3) and strips cloudSyncEnabled on backup restore (P0 #4)', async () => {
    await updateSettings({ cloudSyncEnabled: true })
    await saveCachedProfile(PROFILE_A)
    await db.sessions.add(makeSession('sess_11111111-1111-4111-8111-111111111111', '2026-12-12T18:00:00.000Z'))
    await enqueueUnsyncedForAccount(PROFILE_A.userId, false)

    // Sign out preserves local workouts AND preserves localOwnerAccountId!
    await clearLocalCloudState()
    expect(await db.sessions.count()).toBe(1)

    // Account B signing in on the same device MUST NOT silently upload Account A's workouts!
    const acctB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const resB = await enqueueUnsyncedForAccount(acctB, false)
    expect(resB).toEqual({ workouts: 0, routines: 0, blockedByForeignOwner: true })
    expect(await db.syncOutbox.count()).toBe(0)

    // P0 Fix #4: Importing a JSON backup that had cloudSyncEnabled: true ALWAYS restores it as false!
    await updateSettings({ cloudSyncEnabled: true })
    const blob = await exportBackupJson()
    await importBackupJson(blob)
    const restored = await getSettings()
    expect(restored.cloudSyncEnabled).toBe(false)
    expect(await db.syncOutbox.count()).toBe(0)
  })

  it('drains outbox with byte budgeting (P0 #5), 429 Retry-After, 410 cursor reset, and remote merge + tombstones', async () => {
    await updateSettings({ cloudSyncEnabled: true })
    await saveCachedProfile(PROFILE_A)

    const w1Uuid = '22222222-2222-4222-8222-222222222222'
    const w2Uuid = '33333333-3333-4333-8333-333333333333'
    await db.sessions.add(makeSession(`sess_${w1Uuid}`, '2026-12-13T17:00:00.000Z', 'Push Day'))
    await db.loggedSets.add(makeSet('s1', `sess_${w1Uuid}`, 185, 6))
    await enqueueUnsyncedForAccount(PROFILE_A.userId, false, false, 1_700_000_000_000)

    // First attempt hits 429 with Retry-After: 45
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/api/m6/account') return new Response(JSON.stringify({ profile: PROFILE_A }), { status: 200 })
        if (input === '/api/m6/sync') return new Response(JSON.stringify({ error: 'Busy' }), { status: 429, headers: { 'Retry-After': '45' } })
        return new Response(JSON.stringify({}), { status: 200 })
      }),
    )
    const failed = await syncNow(1_700_000_000_000)
    expect(failed.error).toContain('Busy')
    expect(failed.pending).toBe(1)
    expect((await db.syncOutbox.toArray())[0].nextAttemptAt).toBeGreaterThanOrEqual(1_700_000_045_000)

    // Next attempt: push succeeds, first pull gets 410 CURSOR_EXPIRED -> clears cursor and retries cleanly!
    await db.syncState.put({ key: `cursor:${PROFILE_A.userId}:workout`, value: 'expired-cursor-token' })
    const remoteSession = makeSession(`sess_${w2Uuid}`, '2026-12-13T19:00:00.000Z', 'Pull Day')
    const remoteSet = makeSet('s2-remote', `sess_${w2Uuid}`, 225, 5)
    let pullCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if (input === '/api/m6/account') return new Response(JSON.stringify({ profile: PROFILE_A }), { status: 200 })
        if (input === '/api/m6/sync' && init?.method === 'POST') {
          return new Response(JSON.stringify({ results: [{ kind: 'workout', id: w1Uuid, status: 200, replayed: false }] }), { status: 200 })
        }
        if (input.startsWith('/api/m6/sync?')) {
          pullCalls++
          if (input.includes('expired-cursor-token')) {
            return new Response(JSON.stringify({ error: 'Cursor expired', code: 'CURSOR_EXPIRED' }), { status: 410 })
          }
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: w2Uuid,
                  revision: 1,
                  finishedAt: Date.parse('2026-12-13T19:00:00.000Z'),
                  updatedAt: 1_700_000_100_000,
                  privateJson: JSON.stringify({ schema: 1, session: remoteSession, sets: [remoteSet] }),
                  deletedAt: null,
                },
              ],
              hasMore: false,
              cursor: 'signed-cursor-fresh',
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({}), { status: 200 })
      }),
    )

    const ok = await syncNow(1_700_000_100_000)
    expect(ok).toEqual({ pushed: 1, pulled: 1, conflicts: 0, pending: 0, error: null })
    expect(pullCalls).toBe(2) // 410 then clean retry from null
    expect(await db.sessions.get(`sess_${w2Uuid}`)).toMatchObject({ routineSnapshotName: 'Pull Day' })

    // Remote tombstone deletes Device B's workout cleanly on Device A.
    const removed = await applyRemoteWorkouts(
      [
        {
          id: w2Uuid,
          revision: 2,
          finishedAt: Date.parse('2026-12-13T19:00:00.000Z'),
          updatedAt: 1_700_000_200_000,
          privateJson: null,
          deletedAt: 1_700_000_200_000,
        },
      ],
      PROFILE_A.userId,
    )
    expect(removed).toBe(1)
    expect(await db.sessions.get(`sess_${w2Uuid}`)).toBeUndefined()

    // Byte-budget splitting breaks large items into separate batches.
    const bigItems = [1, 2, 3].map((n) => ({
      id: `op-${n}`,
      idemKey: `idem-${n}-00000`,
      entityId: `00000000-0000-4000-8000-00000000000${n}`,
      sessionId: `s-${n}`,
      operation: 'upsert_workout' as const,
      revision: 1,
      finishedAt: 1,
      privateJson: 'x'.repeat(500),
      status: 'pending' as const,
      attempts: 0,
      nextAttemptAt: 0,
      createdAt: 0,
    }))
    const split = splitByteBudgetedBatches(bigItems, 900, 50)
    expect(split).toHaveLength(3)

    // Summary reflects state cleanly
    await db.syncState.put({ key: SYNC_ACTIVE_ACCOUNT_KEY, value: PROFILE_A.userId })
    await db.syncState.put({ key: SYNC_PROFILE_KEY, value: PROFILE_A })
    const summary = await readSyncSummary()
    expect(summary.pendingCount).toBe(0)
    expect(summary.blockedByForeignOwner).toBe(false)
  })

  it('computes randomized exponential backoff and stable account-scoped UUID mappings', async () => {
    expect(computeBackoffMs(0, null, () => 0.5)).toBe(2000)
    expect(computeBackoffMs(2, null, () => 0.5)).toBe(8000)
    expect(computeBackoffMs(0, 60, () => 0.5)).toBe(60_000)

    const legacyUuid1 = await resolveWorkoutCloudId('strong_import_42', PROFILE_A.userId)
    const legacyUuid2 = await resolveWorkoutCloudId('strong_import_42', PROFILE_A.userId)
    expect(legacyUuid1).toBe(legacyUuid2)
    expect(legacyUuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })
})
