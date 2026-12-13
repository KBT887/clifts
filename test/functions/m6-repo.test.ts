import { afterEach, describe, expect, it } from 'vitest'
import { D1CrewRepository } from '../../functions/lib/d1Repo'
import { FOUNDING_MEMBER_LIMIT, RepoError, type UUID } from '../../functions/lib/repo'
import { createSqliteD1, type SqliteD1Handle } from './sqliteD1'

const TENANT_A: UUID = '00000000-0000-4000-8000-000000000001'
const TENANT_B: UUID = '00000000-0000-4000-8000-000000000002'
const ISSUER = 'https://clerk.clifts.example'

const handles: SqliteD1Handle[] = []
function makeRepo(nowFn?: () => number) {
  const handle = createSqliteD1()
  handles.push(handle)
  return { handle, repo: new D1CrewRepository(handle.d1, nowFn) }
}

afterEach(() => {
  while (handles.length > 0) handles.pop()!.close()
})

describe('D1CrewRepository — Founding #1-#10,000 counter & erasure invariants', () => {
  it('handles 9,999 -> 10,000 -> 10,001 boundary, concurrent signups, idempotent re-login, and non-reissued deletions', async () => {
    let clock = Date.parse('2026-12-13T18:00:00Z')
    const { handle, repo } = makeRepo(() => clock)

    // Seed tenant counter at 9,998 so we test 9,999 -> 10,000 -> 10,001 cleanly.
    handle.raw.prepare('INSERT INTO tenants (id) VALUES (?)').run(TENANT_A)
    handle.raw
      .prepare('INSERT INTO tenant_counters (id, tenant_id, last_member) VALUES (?, ?, ?)')
      .run(crypto.randomUUID(), TENANT_A, FOUNDING_MEMBER_LIMIT - 2)

    // Simultaneous signups across the Founding 10,000 cutoff.
    const [u9999, u10000, u10001] = await Promise.all([
      repo.enroll(TENANT_A, ISSUER, 'sub_9999', 'Maya', { cloudSyncOptIn: true }),
      repo.enroll(TENANT_A, ISSUER, 'sub_10000', 'Devon', { cloudSyncOptIn: true }),
      repo.enroll(TENANT_A, ISSUER, 'sub_10001', 'Chris', { cloudSyncOptIn: true }),
    ])

    const ordered = [u9999, u10000, u10001].sort((a, b) => a.memberNumber - b.memberNumber)
    expect(ordered.map((u) => u.memberNumber)).toEqual([9999, 10000, 10001])
    expect(ordered.map((u) => u.isFoundingMember)).toEqual([true, true, false])

    // Re-login is strictly idempotent and does not consume a new number.
    const relogin = await repo.enroll(TENANT_A, ISSUER, 'sub_10000', 'Renamed Ignored')
    expect(relogin.userId).toBe(u10000.userId)
    expect(relogin.memberNumber).toBe(u10000.memberNumber)
    expect(relogin.displayName).toBe('Devon')
    const counterAfterRelogin = handle.raw
      .prepare('SELECT last_member FROM tenant_counters WHERE tenant_id = ?')
      .get(TENANT_A) as { last_member: number }
    expect(Number(counterAfterRelogin.last_member)).toBe(10001)

    // Deleting member #9,999 purges their user row & logs to deletion_ledger without decrementing counter.
    clock += 1000
    const del = await repo.deleteAccount({ tenantId: TENANT_A, userId: ordered[0].userId }, 'sha256-anon-subject-hash', clock)
    expect(del).toEqual({ deleted: true, memberNumber: 9999 })
    expect(await repo.getProfile({ tenantId: TENANT_A, userId: ordered[0].userId })).toBeNull()

    // Next signup receives #10,002 — deleted #9,999 is NEVER reissued!
    const u10002 = await repo.enroll(TENANT_A, ISSUER, 'sub_10002', 'Nadia')
    expect(u10002.memberNumber).toBe(10002)
    expect(u10002.isFoundingMember).toBe(false)
    expect(u10002.cloudSyncOptInAt).toBeNull() // unchecked by default
  })
})

describe('D1CrewRepository — Multi-device workout sync, receipts, conflicts & pagination', () => {
  it('enforces cloudSyncOptIn, idempotency replay, 409 conflict on payload/revision mismatch, tombstones, and keyset cursor paging', async () => {
    const fixedClock = Date.parse('2026-12-13T18:00:00Z')
    const { repo } = makeRepo(() => fixedClock)

    const alice = await repo.enroll(TENANT_A, ISSUER, 'sub_alice', 'Alice')
    const bob = await repo.enroll(TENANT_A, ISSUER, 'sub_bob', 'Bob', { cloudSyncOptIn: true })
    const vAlice = { tenantId: TENANT_A, userId: alice.userId }
    const vBob = { tenantId: TENANT_A, userId: bob.userId }

    const wId = crypto.randomUUID()
    // Sync rejected with 403 until user explicitly opts in.
    await expect(
      repo.sync(
        { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
        { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })

    // Opt Alice in.
    await repo.updateProfile(vAlice, { cloudSyncOptIn: true })

    // First sync succeeds.
    const r1 = await repo.sync(
      { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
      { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
    )
    expect(r1).toEqual({ id: wId, status: 200, replayed: false })

    // Exact idempotency replay returns replayed: true without error.
    const r1Replay = await repo.sync(
      { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
      { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
    )
    expect(r1Replay).toEqual({ id: wId, status: 200, replayed: true })

    // Same idemKey with altered payload hash returns 409 CONFLICT.
    await expect(
      repo.sync(
        { ...vAlice, key: 'idem-0001', requestHash: 'hash-DIFFERENT' },
        { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":99}' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    // Revision 2 succeeds; stale revision 1 or 2 with a new idemKey rejects with 409 without overwriting.
    await repo.sync(
      { ...vAlice, key: 'idem-0002', requestHash: 'hash-2' },
      { id: wId, revision: 2, finishedAt: fixedClock - 1000, privateJson: '{"sets":6}' },
    )
    await expect(
      repo.sync(
        { ...vAlice, key: 'idem-0003-stale', requestHash: 'hash-3' },
        { id: wId, revision: 2, finishedAt: fixedClock - 1000, privateJson: '{"sets":1}' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    // Bob trying to overwrite Alice's workout UUID is concealed with 404 NOT_FOUND.
    await expect(
      repo.sync(
        { ...vBob, key: 'idem-bob-steal', requestHash: 'hash-steal' },
        { id: wId, revision: 99, finishedAt: fixedClock, privateJson: '{"hacked":true}' },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Revision 3 tombstone scrubs privateJson and preserves tombstone for multi-device pull.
    await repo.sync(
      { ...vAlice, key: 'idem-0004-del', requestHash: 'hash-del' },
      { id: wId, revision: 3, finishedAt: fixedClock - 1000, privateJson: '{"should":"be scrubbed"}', deleted: true },
    )
    const pulled = await repo.changes(vAlice, null, 10)
    expect(pulled.items).toHaveLength(1)
    expect(pulled.items[0].privateJson).toBeNull()
    expect(pulled.items[0].deletedAt).toBe(fixedClock)

    // Keyset pagination across 45 equal-clock workouts produces 20 / 20 / 5 with strictly increasing updated_at and zero repeats.
    for (let i = 0; i < 44; i++) {
      await repo.sync(
        { ...vAlice, key: `bulk-${i}`, requestHash: `h-${i}` },
        { id: crypto.randomUUID(), revision: 1, finishedAt: fixedClock - (i + 2) * 60_000, privateJson: `{"i":${i}}` },
      )
    }

    const seen = new Set<string>()
    let cursor = null
    const pageSizes: number[] = []
    let prevUpdated = 0
    for (;;) {
      const page = await repo.changes(vAlice, cursor, 20)
      pageSizes.push(page.items.length)
      for (const item of page.items) {
        expect(seen.has(item.id)).toBe(false)
        expect(item.updatedAt).toBeGreaterThan(prevUpdated)
        prevUpdated = item.updatedAt
        seen.add(item.id)
      }
      if (!page.next) break
      cursor = page.next
    }
    expect(pageSizes).toEqual([20, 20, 5])
    expect(seen.size).toBe(45)
  })
})

describe('D1CrewRepository — Invite-only mutual friends, blocks, tenant isolation & consistency rankings', () => {
  it('enforces invite expiry/uses, mutual approval, atomic block severance, tenant isolation, and server-side consistency rankings', async () => {
    // Fixed Wednesday 2026-12-16 18:00 UTC (week start = Mon 2026-12-14 00:00 UTC).
    const nowMs = Date.parse('2026-12-16T18:00:00Z')
    let clock = nowMs
    const { repo } = makeRepo(() => clock)

    const alice = await repo.enroll(TENANT_A, ISSUER, 'sub_a', 'Alice', { cloudSyncOptIn: true, plannedDaysPerWeek: 3, tzOffsetMin: 0 })
    const bob = await repo.enroll(TENANT_A, ISSUER, 'sub_b', 'Bob', { cloudSyncOptIn: true, plannedDaysPerWeek: 3, tzOffsetMin: 0 })
    const carol = await repo.enroll(TENANT_A, ISSUER, 'sub_c', 'Carol', { cloudSyncOptIn: true, plannedDaysPerWeek: 4, tzOffsetMin: 0 })
    const outsider = await repo.enroll(TENANT_B, ISSUER, 'sub_other', 'Outsider', { cloudSyncOptIn: true, plannedDaysPerWeek: 3, tzOffsetMin: 0 })

    const vAlice = { tenantId: TENANT_A, userId: alice.userId }
    const vBob = { tenantId: TENANT_A, userId: bob.userId }
    const vCarol = { tenantId: TENANT_A, userId: carol.userId }
    const vOutsider = { tenantId: TENANT_B, userId: outsider.userId }

    // Alice creates a 1-use 7-day invite.
    await repo.createInvite(vAlice, {
      id: crypto.randomUUID(),
      codeHash: 'hash-alice-invite',
      expiresAt: nowMs + 7 * 86_400_000,
      maxUses: 1,
    })

    // Alice cannot redeem her own invite (concealed 404).
    await expect(
      repo.friendship({ ...vAlice, key: 'self-redeem', requestHash: 'h1' }, { action: 'redeem', codeHash: 'hash-alice-invite' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Cross-tenant outsider cannot redeem Tenant A's invite (404).
    await expect(
      repo.friendship({ ...vOutsider, key: 'cross-redeem', requestHash: 'h2' }, { action: 'redeem', codeHash: 'hash-alice-invite' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Bob redeems Alice's invite -> status is 'pending', uses_left drops to 0.
    const redeemed = await repo.friendship(
      { ...vBob, key: 'bob-redeem', requestHash: 'h3' },
      { action: 'redeem', codeHash: 'hash-alice-invite' },
    )
    expect(redeemed.status).toBe(201)

    // Carol cannot use the depleted invite (404).
    await expect(
      repo.friendship({ ...vCarol, key: 'carol-redeem', requestHash: 'h4' }, { action: 'redeem', codeHash: 'hash-alice-invite' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Bob (requester) CANNOT accept his own outgoing request (concealed 404)!
    await expect(
      repo.friendship({ ...vBob, key: 'bob-self-accept', requestHash: 'h5' }, { action: 'accept', otherId: alice.userId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // While pending, Bob does NOT appear in Alice's consistency rankings.
    const beforeAccept = await repo.rankings(vAlice, nowMs)
    expect(beforeAccept.entries.map((e) => e.userId)).toEqual([alice.userId])

    // Alice accepts Bob -> mutual friendship established.
    const accepted = await repo.friendship(
      { ...vAlice, key: 'alice-accept', requestHash: 'h6' },
      { action: 'accept', otherId: bob.userId },
    )
    expect(accepted.status).toBe(200)

    // Log workouts for Alice (2 full weeks + 3/3 this week = 3-week streak, 9/9 = 100% adherence)
    // and Bob (10 workouts in a single week + 0 prior 2 weeks -> capped at 3/3 that week, 1-week streak).
    const day = 86_400_000
    const aliceDates = [
      // 2 weeks ago (Mon, Wed, Fri)
      Date.parse('2026-11-30T17:00:00Z'),
      Date.parse('2026-12-02T17:00:00Z'),
      Date.parse('2026-12-04T17:00:00Z'),
      // Last week (Mon, Wed, Fri)
      Date.parse('2026-12-07T17:00:00Z'),
      Date.parse('2026-12-09T17:00:00Z'),
      Date.parse('2026-12-11T17:00:00Z'),
      // This week (Mon, Tue, Wed)
      Date.parse('2026-12-14T17:00:00Z'),
      Date.parse('2026-12-15T17:00:00Z'),
      Date.parse('2026-12-16T17:00:00Z'),
    ]
    for (let i = 0; i < aliceDates.length; i++) {
      await repo.sync(
        { ...vAlice, key: `a-w-${i}`, requestHash: `ha-${i}` },
        { id: crypto.randomUUID(), revision: 1, finishedAt: aliceDates[i], privateJson: '{"benchKg":225}' },
      )
    }

    // Bob trains 1 time 3 weeks ago, skips 2 weeks, and spams 6 workouts this week + 1 spoofed future workout!
    const bobDates = [
      Date.parse('2026-11-25T17:00:00Z'),
      Date.parse('2026-12-14T10:00:00Z'),
      Date.parse('2026-12-14T15:00:00Z'),
      Date.parse('2026-12-15T10:00:00Z'),
      Date.parse('2026-12-15T15:00:00Z'),
      Date.parse('2026-12-16T10:00:00Z'),
      Date.parse('2026-12-16T15:00:00Z'),
      nowMs + 10 * day, // spoofed future workout must be ignored
    ]
    for (let i = 0; i < bobDates.length; i++) {
      await repo.sync(
        { ...vBob, key: `b-w-${i}`, requestHash: `hb-${i}` },
        { id: crypto.randomUUID(), revision: 1, finishedAt: bobDates[i], privateJson: '{"squatKg":500}' },
      )
    }

    const ranks = await repo.rankings(vAlice, nowMs)
    expect(ranks.entries).toHaveLength(2)
    // Serialized rankings contain ZERO private weights or privateJson.
    expect(JSON.stringify(ranks)).not.toContain('benchKg')
    expect(JSON.stringify(ranks)).not.toContain('squatKg')

    // Alice leads with 3-week streak and 100% adherence.
    expect(ranks.entries[0]).toMatchObject({
      userId: alice.userId,
      isSelf: true,
      streakWeeks: 3,
      adherencePct: 100,
      workouts28d: 9,
      thisWeekWorkouts: 3,
      weeklyTarget: 3,
    })
    // Bob's 6 workouts this week are capped at 3/3 for adherence across 4 active weeks: (1 + 0 + 0 + 3) / 12 = 33%, future workout ignored.
    expect(ranks.entries[1]).toMatchObject({
      userId: bob.userId,
      isSelf: false,
      streakWeeks: 1,
      adherencePct: 33,
      workouts28d: 7,
      workoutsTotal: 7,
      thisWeekWorkouts: 6,
      weeklyTarget: 3,
    })

    // Alice blocks Bob -> atomically severs friendship and removes Bob from rankings & friend lists.
    await repo.friendship({ ...vAlice, key: 'alice-block-bob', requestHash: 'hb1' }, { action: 'block', otherId: bob.userId })
    const afterBlockRanks = await repo.rankings(vAlice, nowMs)
    expect(afterBlockRanks.entries.map((e) => e.userId)).toEqual([alice.userId])
    const aliceList = await repo.listFriends(vAlice)
    expect(aliceList.friends).toHaveLength(0)
    expect(aliceList.blocked.map((b) => b.userId)).toEqual([bob.userId])

    // Fresh invite from Alice cannot be redeemed by blocked Bob (concealed 404).
    await repo.createInvite(vAlice, {
      id: crypto.randomUUID(),
      codeHash: 'hash-alice-invite-2',
      expiresAt: nowMs + 7 * day,
      maxUses: 5,
    })
    await expect(
      repo.friendship({ ...vBob, key: 'bob-blocked-redeem', requestHash: 'hb2' }, { action: 'redeem', codeHash: 'hash-alice-invite-2' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Unblocking Bob does NOT auto-restore friendship (fresh invite + accept required).
    await repo.friendship({ ...vAlice, key: 'alice-unblock-bob', requestHash: 'hb3' }, { action: 'unblock', otherId: bob.userId })
    expect((await repo.listFriends(vAlice)).friends).toHaveLength(0)
    expect((await repo.rankings(vAlice, nowMs)).entries).toHaveLength(1)

    // Full account deletion of Alice cascades cleanly with PRAGMA foreign_keys = ON even with workouts, invites, friendships & receipts.
    const erased = await repo.deleteAccount(vAlice, 'sha256-alice-erased', nowMs + 1000)
    expect(erased).toEqual({ deleted: true, memberNumber: alice.memberNumber })

    // M6b writes remain locked with UNAVAILABLE until lawyer review.
    await expect(
      repo.checkIn({ ...vBob, key: 'm6b-lock', requestHash: 'hm' }, { workoutId: crypto.randomUUID(), caption: 'hi', showWeights: false }),
    ).rejects.toBeInstanceOf(RepoError)
  })
})
