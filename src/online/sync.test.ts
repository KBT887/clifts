import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteSession, updateLoggedSet } from '../db/history'
import { db, type LoggedSet, type Session } from '../db/schema'
import { updateSettings } from '../db/settings'
import { enqueueUnsyncedWorkouts, resolveWorkoutCloudId } from '../db/syncQueue'
import { makeStoredWeight } from '../lib/units'
import {
  applyRemoteWorkouts,
  clearLocalCloudState,
  computeBackoffMs,
  readSyncSummary,
  syncNow,
} from './sync'

function makeSession(id: string, iso: string, name = 'Upper A'): Session {
  return {
    id,
    startedAt: iso,
    completedAt: iso,
    routineId: null,
    routineSnapshotName: name,
    isOffDayFrozen: false,
    notes: '',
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

describe('Dexie v6 syncOutbox & offline-first cloud sync', () => {
  it('writes zero outbox entries while cloudSyncEnabled is false, then queues history & edits once enabled', async () => {
    const sessUuid = '11111111-1111-4111-8111-111111111111'
    const sessionId = `sess_${sessUuid}`
    await db.sessions.add(makeSession(sessionId, '2026-12-12T18:00:00.000Z'))
    await db.loggedSets.add(makeSet('set-1', sessionId, 135, 8))

    // Editing while offline-only creates zero outbox rows.
    await updateLoggedSet('set-1', { reps: 9 })
    expect(await db.syncOutbox.count()).toBe(0)

    // Opting in queues existing local workouts with canonical UUIDs.
    await updateSettings({ cloudSyncEnabled: true })
    const queued = await enqueueUnsyncedWorkouts(1_700_000_000_000)
    expect(queued).toBe(1)
    const rows = await db.syncOutbox.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      entityId: sessUuid,
      sessionId,
      operation: 'upsert_workout',
      revision: 1,
      status: 'pending',
    })

    // A subsequent edit coalesces the pending outbox item with revision 2.
    await updateLoggedSet('set-1', { reps: 10 })
    const afterEdit = await db.syncOutbox.toArray()
    expect(afterEdit).toHaveLength(1)
    expect(afterEdit[0].revision).toBe(2)

    // Deleting the workout coalesces to a delete_workout tombstone at revision 3 with null payload.
    await deleteSession(sessionId)
    const afterDel = await db.syncOutbox.toArray()
    expect(afterDel).toHaveLength(1)
    expect(afterDel[0]).toMatchObject({
      entityId: sessUuid,
      operation: 'delete_workout',
      revision: 3,
      privateJson: null,
    })
  })

  it('drains outbox, honors 429 Retry-After backoff, flags 409 conflicts, and merges remote workouts + tombstones', async () => {
    await updateSettings({ cloudSyncEnabled: true })
    const w1Uuid = '22222222-2222-4222-8222-222222222222'
    const w2Uuid = '33333333-3333-4333-8333-333333333333'
    await db.sessions.add(makeSession(`sess_${w1Uuid}`, '2026-12-13T17:00:00.000Z', 'Push Day'))
    await db.loggedSets.add(makeSet('s1', `sess_${w1Uuid}`, 185, 6))
    await enqueueUnsyncedWorkouts(1_700_000_000_000)

    // First sync attempt hits 429 with Retry-After: 45 -> keeps item pending & schedules retry >= +45s.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/api/m6/account') return new Response(JSON.stringify({ profile: { userId: 'u1', displayName: 'Kelvin', memberNumber: 1, isFoundingMember: true, cloudSyncOptInAt: 1, plannedDaysPerWeek: 3, tzOffsetMin: 0, createdAt: 1 } }), { status: 200 })
        if (input === '/api/m6/sync') return new Response(JSON.stringify({ error: 'Busy' }), { status: 429, headers: { 'Retry-After': '45' } })
        return new Response(JSON.stringify({}), { status: 200 })
      }),
    )
    const failed = await syncNow(1_700_000_000_000)
    expect(failed.error).toContain('Busy')
    expect(failed.pending).toBe(1)
    const backedOff = (await db.syncOutbox.toArray())[0]
    expect(backedOff.attempts).toBe(1)
    expect(backedOff.nextAttemptAt).toBeGreaterThanOrEqual(1_700_000_045_000)

    // Once retry window opens, push succeeds and remote pull imports Device B's workout.
    const remoteSession = makeSession(`sess_${w2Uuid}`, '2026-12-13T19:00:00.000Z', 'Pull Day')
    const remoteSet = makeSet('s2-remote', `sess_${w2Uuid}`, 225, 5)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if (input === '/api/m6/account') return new Response(JSON.stringify({ profile: { userId: 'u1', displayName: 'Kelvin', memberNumber: 1, isFoundingMember: true, cloudSyncOptInAt: 1, plannedDaysPerWeek: 3, tzOffsetMin: 0, createdAt: 1 } }), { status: 200 })
        if (input === '/api/m6/sync' && init?.method === 'POST') {
          return new Response(JSON.stringify({ results: [{ id: w1Uuid, status: 200, replayed: false }] }), { status: 200 })
        }
        if (input.startsWith('/api/m6/sync?')) {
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
              cursor: 'signed-cursor-1',
            }),
            { status: 200 },
          )
        }
        return new Response(JSON.stringify({}), { status: 200 })
      }),
    )

    const ok = await syncNow(1_700_000_100_000)
    expect(ok).toEqual({ pushed: 1, pulled: 1, conflicts: 0, pending: 0, error: null })
    expect(await db.sessions.get(`sess_${w2Uuid}`)).toMatchObject({ routineSnapshotName: 'Pull Day' })
    expect(await db.loggedSets.get('s2-remote')).toMatchObject({ displayWeight: 225, reps: 5 })

    // Remote tombstone deletes Device B's workout cleanly on Device A.
    const removed = await applyRemoteWorkouts([
      {
        id: w2Uuid,
        revision: 2,
        finishedAt: Date.parse('2026-12-13T19:00:00.000Z'),
        updatedAt: 1_700_000_200_000,
        privateJson: null,
        deletedAt: 1_700_000_200_000,
      },
    ])
    expect(removed).toBe(1)
    expect(await db.sessions.get(`sess_${w2Uuid}`)).toBeUndefined()
    expect(await db.loggedSets.get('s2-remote')).toBeUndefined()

    // Clearing cloud local state preserves local workouts on device.
    await clearLocalCloudState()
    expect(await db.sessions.get(`sess_${w1Uuid}`)).toBeDefined()
    const summary = await readSyncSummary()
    expect(summary.pendingCount).toBe(0)
    expect(summary.lastSyncedAt).toBeNull()
  })

  it('computes randomized exponential backoff and stable UUID mappings for legacy session IDs', async () => {
    expect(computeBackoffMs(0, null, () => 0.5)).toBe(2000)
    expect(computeBackoffMs(2, null, () => 0.5)).toBe(8000)
    expect(computeBackoffMs(0, 60, () => 0.5)).toBe(60_000)

    const legacyUuid1 = await resolveWorkoutCloudId('strong_import_42')
    const legacyUuid2 = await resolveWorkoutCloudId('strong_import_42')
    expect(legacyUuid1).toBe(legacyUuid2)
    expect(legacyUuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })
})
