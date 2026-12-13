import { afterEach, describe, expect, it } from 'vitest'
import { D1CrewRepository } from '../../functions/lib/d1Repo'
import { FOUNDING_MEMBER_LIMIT, RepoError, type UUID } from '../../functions/lib/repo'
import {
  USERNAME_CHANGE_COOLDOWN_MS,
  USERNAME_RESERVATION_TTL_MS,
  containsBlockedLanguage,
  isReservedUsername,
  parseUsernameSyntax,
} from '../../functions/lib/usernames'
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

const hashHandle = (lower: string) => `hmac_v1_handle_${lower.toLowerCase().padEnd(16, '0')}`

afterEach(() => {
  while (handles.length > 0) handles.pop()!.close()
})

describe('usernames validation rules', () => {
  it('enforces ASCII syntax, reserved names, and leetspeak profanity filtering', () => {
    expect(parseUsernameSyntax('Maya_Lifts01')).toEqual({ username: 'Maya_Lifts01', lower: 'maya_lifts01' })
    expect(parseUsernameSyntax('@Maya_Lifts01')).toEqual({ username: 'Maya_Lifts01', lower: 'maya_lifts01' })
    expect(parseUsernameSyntax('ab')).toBeNull()
    expect(parseUsernameSyntax('1maya')).toBeNull()
    expect(parseUsernameSyntax('maya.lifts')).toBeNull()
    expect(parseUsernameSyntax('a'.repeat(21))).toBeNull()
    expect(parseUsernameSyntax('maya\u202elifts')).toBeNull()

    expect(isReservedUsername('admin')).toBe(true)
    expect(isReservedUsername('clifts')).toBe(true)
    expect(isReservedUsername('clifts_official')).toBe(true)
    expect(isReservedUsername('maya_lifts')).toBe(false)

    expect(containsBlockedLanguage('f_u_c_k_99')).toBe(true)
    expect(containsBlockedLanguage('sh111t_lifter')).toBe(true)
    expect(containsBlockedLanguage('maya_lifts')).toBe(false)
  })
})

describe('D1CrewRepository — Founding #1-#10,000 counter, usernames & erasure invariants', () => {
  it('handles 9,999 -> 10,000 -> 10,001 boundary, zero wasted numbers on taken handle, 90d quarantine, and non-reissued deletions', async () => {
    let clock = Date.parse('2026-12-13T18:00:00Z')
    const { handle, repo } = makeRepo(() => clock)

    handle.raw.prepare('INSERT INTO tenants (id) VALUES (?)').run(TENANT_A)
    handle.raw
      .prepare('INSERT INTO tenant_counters (id, tenant_id, last_member) VALUES (?, ?, ?)')
      .run(crypto.randomUUID(), TENANT_A, FOUNDING_MEMBER_LIMIT - 2)

    const [u9999, u10000, u10001] = await Promise.all([
      repo.enroll(TENANT_A, ISSUER, 'sub_9999', {
        username: 'maya_9999',
        usernameHash: hashHandle('maya_9999'),
        displayName: 'Maya',
        cloudSyncOptIn: true,
      }),
      repo.enroll(TENANT_A, ISSUER, 'sub_10000', {
        username: 'devon_10k',
        usernameHash: hashHandle('devon_10k'),
        displayName: 'Devon',
        cloudSyncOptIn: true,
      }),
      repo.enroll(TENANT_A, ISSUER, 'sub_10001', {
        username: 'chris_10k1',
        usernameHash: hashHandle('chris_10k1'),
        displayName: 'Chris',
        cloudSyncOptIn: true,
      }),
    ])

    const ordered = [u9999, u10000, u10001].sort((a, b) => a.memberNumber - b.memberNumber)
    expect(ordered.map((u) => u.memberNumber)).toEqual([9999, 10000, 10001])
    expect(ordered.map((u) => u.isFoundingMember)).toEqual([true, true, false])
    expect(ordered.map((u) => u.visibility)).toEqual(['private', 'private', 'private']) // Quebec Law 25 default
    expect(ordered.map((u) => u.showWeightsPublic)).toEqual([false, false, false])

    // Failed enrollment on an already-taken handle MUST NOT increment tenant_counters.last_member!
    await expect(
      repo.enroll(TENANT_A, ISSUER, 'sub_dup_handle', {
        username: 'MAYA_9999',
        usernameHash: hashHandle('maya_9999'),
        displayName: 'Copycat',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    // Re-login is idempotent and does not consume a new number.
    const relogin = await repo.enroll(TENANT_A, ISSUER, 'sub_10000', {
      username: 'ignored_handle',
      usernameHash: hashHandle('ignored_handle'),
      displayName: 'Ignored',
    })
    expect(relogin.userId).toBe(u10000.userId)
    expect(relogin.memberNumber).toBe(u10000.memberNumber)
    expect(relogin.username).toBe('devon_10k')

    const counterBeforeDelete = handle.raw
      .prepare('SELECT last_member FROM tenant_counters WHERE tenant_id = ?')
      .get(TENANT_A) as { last_member: number }
    expect(Number(counterBeforeDelete.last_member)).toBe(10001)

    // Deleting member #9,999 purges their user row, quarantines their username hash for 90 days, and never decrements counter.
    clock += 1000
    const delTarget = ordered[0]
    const del = await repo.deleteAccount(
      { tenantId: TENANT_A, userId: delTarget.userId },
      'sha256-anon-subject-hash',
      hashHandle(delTarget.username.toLowerCase()),
      clock,
    )
    expect(del).toEqual({ deleted: true, memberNumber: 9999 })
    expect(await repo.getProfile({ tenantId: TENANT_A, userId: delTarget.userId })).toBeNull()

    // Quarantined handle cannot be claimed during the 90-day cooldown and does NOT waste a founding number.
    expect(
      await repo.checkUsernameAvailable(TENANT_A, delTarget.username.toLowerCase(), hashHandle(delTarget.username.toLowerCase()), clock),
    ).toBe(false)
    await expect(
      repo.enroll(TENANT_A, ISSUER, 'sub_squatter', {
        username: delTarget.username,
        usernameHash: hashHandle(delTarget.username.toLowerCase()),
        displayName: 'Squatter',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    // Next fresh signup receives #10,002 (never #9,999, never skipped).
    const u10002 = await repo.enroll(TENANT_A, ISSUER, 'sub_10002', {
      username: 'nadia_lifts',
      usernameHash: hashHandle('nadia_lifts'),
      displayName: 'Nadia',
    })
    expect(u10002.memberNumber).toBe(10002)
    expect(u10002.isFoundingMember).toBe(false)
    expect(u10002.cloudSyncOptInAt).toBeNull()

    // After 90 days expire, the quarantined handle becomes claimable again.
    clock += USERNAME_RESERVATION_TTL_MS + 1000
    expect(
      await repo.checkUsernameAvailable(TENANT_A, delTarget.username.toLowerCase(), hashHandle(delTarget.username.toLowerCase()), clock),
    ).toBe(true)
  })

  it('enforces 30-day rename cooldown, 90-day old handle quarantine, field-specific PATCH CAS, and weight scrubbing', async () => {
    let clock = Date.parse('2026-12-13T18:00:00Z')
    const { handle, repo } = makeRepo(() => clock)

    const alice = await repo.enroll(TENANT_A, ISSUER, 'sub_a', {
      username: 'alice_orig',
      usernameHash: hashHandle('alice_orig'),
      displayName: 'Alice',
      visibility: 'public',
      cloudSyncOptIn: true,
      showWeightsPublic: true,
    })
    const vAlice = { tenantId: TENANT_A, userId: alice.userId }

    // Sync a workout with public weights while showWeightsPublic = true.
    await repo.sync(
      { ...vAlice, key: 'w-weights-1', requestHash: 'hw-1' },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: clock - 10_000,
        privateJson: '{"notes":"secret gym note"}',
        summary: {
          dayIso: '2026-12-13',
          routineName: 'Upper A',
          durationMin: 45,
          setsCount: 12,
          prCount: 1,
          exercises: [{ name: 'Bench Press', setsCount: 4, topWeightKg: 80 }],
          weightsKg: [80],
        },
      },
    )

    // Field-specific PATCH of plannedDaysPerWeek does NOT clobber privacy fields or privacyVersion.
    const vBefore = alice.privacyVersion
    const p1 = await repo.updateProfile(vAlice, { plannedDaysPerWeek: 4 })
    expect(p1.plannedDaysPerWeek).toBe(4)
    expect(p1.visibility).toBe('public')
    expect(p1.showWeightsPublic).toBe(true)
    expect(p1.privacyVersion).toBe(vBefore)

    // Stale expectedPrivacyVersion rejects with 409 and does NOT scrub weights or reserve handles.
    await expect(
      repo.updateProfile(vAlice, {
        showWeightsPublic: false,
        expectedPrivacyVersion: vBefore + 99,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })
    const rowAfterFailedCas = handle.raw
      .prepare('SELECT weights_json FROM workout_summaries WHERE user_id = ?')
      .get(alice.userId) as { weights_json: string | null }
    expect(rowAfterFailedCas.weights_json).toBe('[80]')

    // Valid CAS turns showWeightsPublic off and immediately scrubs weights_json from workout_summaries!
    const p2 = await repo.updateProfile(vAlice, {
      showWeightsPublic: false,
      expectedPrivacyVersion: vBefore,
    })
    expect(p2.showWeightsPublic).toBe(false)
    expect(p2.privacyVersion).toBe(vBefore + 1)
    const rowAfterScrub = handle.raw
      .prepare('SELECT weights_json FROM workout_summaries WHERE user_id = ?')
      .get(alice.userId) as { weights_json: string | null }
    expect(rowAfterScrub.weights_json).toBeNull()

    // Rename succeeds and quarantines old handle for 90 days; second rename inside 30 days rejects with 409.
    const renamed = await repo.updateProfile(vAlice, {
      username: 'alice_new',
      newUsernameHash: hashHandle('alice_new'),
      oldUsernameHash: hashHandle('alice_orig'),
      expectedPrivacyVersion: p2.privacyVersion,
    })
    expect(renamed.username).toBe('alice_new')
    expect(await repo.checkUsernameAvailable(TENANT_A, 'alice_orig', hashHandle('alice_orig'), clock)).toBe(false)

    clock += USERNAME_CHANGE_COOLDOWN_MS - 10_000
    await expect(
      repo.updateProfile(vAlice, {
        username: 'alice_third',
        newUsernameHash: hashHandle('alice_third'),
        oldUsernameHash: hashHandle('alice_new'),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    clock += 20_000
    const renamed2 = await repo.updateProfile(vAlice, {
      username: 'alice_third',
      newUsernameHash: hashHandle('alice_third'),
      oldUsernameHash: hashHandle('alice_new'),
    })
    expect(renamed2.username).toBe('alice_third')
  })
})

describe('D1CrewRepository — Multi-device workout & routine sync, receipts & pagination', () => {
  it('enforces cloudSyncOptIn, idempotency replay, 409 conflicts, tombstones, routine sync, and keyset cursor paging', async () => {
    const fixedClock = Date.parse('2026-12-13T18:00:00Z')
    const { repo } = makeRepo(() => fixedClock)

    const alice = await repo.enroll(TENANT_A, ISSUER, 'sub_alice', {
      username: 'alice_sync',
      usernameHash: hashHandle('alice_sync'),
      displayName: 'Alice',
    })
    const bob = await repo.enroll(TENANT_A, ISSUER, 'sub_bob', {
      username: 'bob_sync',
      usernameHash: hashHandle('bob_sync'),
      displayName: 'Bob',
      cloudSyncOptIn: true,
    })
    const vAlice = { tenantId: TENANT_A, userId: alice.userId }
    const vBob = { tenantId: TENANT_A, userId: bob.userId }

    const wId = crypto.randomUUID()
    // Rejected until explicit opt-in.
    await expect(
      repo.sync(
        { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
        { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 })

    await repo.updateProfile(vAlice, { cloudSyncOptIn: true })

    const r1 = await repo.sync(
      { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
      { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
    )
    expect(r1).toEqual({ id: wId, status: 200, replayed: false })

    // Exact replay
    expect(
      await repo.sync(
        { ...vAlice, key: 'idem-0001', requestHash: 'hash-1' },
        { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":5}' },
      ),
    ).toEqual({ id: wId, status: 200, replayed: true })

    // Altered hash with same key -> 409
    await expect(
      repo.sync(
        { ...vAlice, key: 'idem-0001', requestHash: 'hash-DIFFERENT' },
        { id: wId, revision: 1, finishedAt: fixedClock - 1000, privateJson: '{"sets":99}' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })

    // Revision 2 succeeds; stale revision 2 with new key -> 409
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

    // Bob trying to overwrite Alice's workout UUID -> 404
    await expect(
      repo.sync(
        { ...vBob, key: 'idem-bob-steal', requestHash: 'hash-steal' },
        { id: wId, revision: 99, finishedAt: fixedClock, privateJson: '{"hacked":true}' },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Routine sync upsert + revision check + tombstone
    const routineId = crypto.randomUUID()
    expect(
      await repo.syncRoutine(
        { ...vAlice, key: 'r-idem-1', requestHash: 'rh-1' },
        {
          id: routineId,
          revision: 1,
          name: 'Upper A',
          slots: [{ exerciseName: 'Bench Press', exerciseId: 'bench-press', targetSets: 3, repMin: 6, repMax: 10 }],
        },
      ),
    ).toEqual({ id: routineId, status: 200, replayed: false })

    // Bob cannot hijack Alice's routine UUID (404).
    await expect(
      repo.syncRoutine(
        { ...vBob, key: 'r-bob-hijack', requestHash: 'rh-bob' },
        { id: routineId, revision: 2, name: 'Stolen', slots: [] },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Tombstone scrubs privateJson
    await repo.sync(
      { ...vAlice, key: 'idem-0004-del', requestHash: 'hash-del' },
      { id: wId, revision: 3, finishedAt: fixedClock - 1000, privateJson: '{"scrub":"me"}', deleted: true },
    )
    const pulled = await repo.changes(vAlice, null, 10)
    expect(pulled.items).toHaveLength(1)
    expect(pulled.items[0].privateJson).toBeNull()
    expect(pulled.items[0].deletedAt).toBe(fixedClock)

    // Keyset pagination across 45 equal-clock workouts -> 20 / 20 / 5 strictly increasing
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

describe('D1CrewRepository — Decisions 1.A, 2.A, 3.A: @username search, Public/Private follows, audience_epoch, profiles & rankings', () => {
  it('verifies 2.A covering-index search, 1.A audience_epoch revocation, 3.A rankings, crewActivity, blocks & reports', async () => {
    // Fixed Wednesday 2026-12-16 18:00 UTC (week start = Mon 2026-12-14 00:00 UTC).
    const nowMs = Date.parse('2026-12-16T18:00:00Z')
    let clock = nowMs
    const { handle, repo } = makeRepo(() => clock)

    const alice = await repo.enroll(TENANT_A, ISSUER, 'sub_a', {
      username: 'alice_fit',
      usernameHash: hashHandle('alice_fit'),
      displayName: 'Alice',
      visibility: 'private',
      cloudSyncOptIn: true,
      plannedDaysPerWeek: 3,
      tzOffsetMin: 0,
    })
    const maya = await repo.enroll(TENANT_A, ISSUER, 'sub_m', {
      username: 'maya_lifts',
      usernameHash: hashHandle('maya_lifts'),
      displayName: 'Maya',
      visibility: 'public',
      cloudSyncOptIn: true,
      showWeightsPublic: false,
      plannedDaysPerWeek: 3,
      tzOffsetMin: 0,
    })
    const devon = await repo.enroll(TENANT_A, ISSUER, 'sub_d', {
      username: 'devon_k',
      usernameHash: hashHandle('devon_k'),
      displayName: 'Devon Secret Name',
      visibility: 'private',
      cloudSyncOptIn: true,
      plannedDaysPerWeek: 3,
      tzOffsetMin: 0,
    })
    const outsider = await repo.enroll(TENANT_B, ISSUER, 'sub_other', {
      username: 'maya_other_tenant',
      usernameHash: hashHandle('maya_other_tenant'),
      displayName: 'Outsider',
      visibility: 'public',
      cloudSyncOptIn: true,
    })

    const vAlice = { tenantId: TENANT_A, userId: alice.userId }
    const vMaya = { tenantId: TENANT_A, userId: maya.userId }
    const vDevon = { tenantId: TENANT_A, userId: devon.userId }
    const vOutsider = { tenantId: TENANT_B, userId: outsider.userId }

    // --- Verify covering index plan on users_search ---
    const planRows = handle.raw
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT u.id, u.username, u.visibility
         FROM users u
         WHERE u.tenant_id = ? AND u.deleted_at IS NULL
           AND u.username_lower >= ? AND u.username_lower < ?
         ORDER BY u.username_lower ASC
         LIMIT 10`,
      )
      .all(TENANT_A, 'may', 'may{') as Array<{ detail: string }>
    expect(planRows.map((r) => r.detail).join(' ')).toContain('users_search')

    // --- Decision 2.A: Prefix search finds Public accounts, NEVER reveals Private accounts on prefix ---
    const prefixMay = await repo.searchUsers(vAlice, 'may')
    expect(prefixMay).toEqual([
      {
        username: 'maya_lifts',
        visibility: 'public',
        displayName: 'Maya',
        memberNumber: maya.memberNumber,
        isFoundingMember: true,
        relationship: 'none',
      },
    ])
    // Cross-tenant Public account with matching prefix is invisible.
    expect(prefixMay.some((r) => r.username === 'maya_other_tenant')).toBe(false)

    // Private account does NOT appear on prefix ('dev'), ONLY on exact full username ('devon_k') as strict minimal stub!
    expect(await repo.searchUsers(vAlice, 'dev')).toEqual([])
    const exactDevon = await repo.searchUsers(vAlice, 'devon_k')
    expect(exactDevon).toEqual([
      {
        username: 'devon_k',
        visibility: 'private',
        relationship: 'none',
      },
    ])
    expect(JSON.stringify(exactDevon)).not.toContain('Devon Secret Name')
    expect(JSON.stringify(exactDevon)).not.toContain('memberNumber')

    // Seed routines & workouts for Maya (Public) and Devon (Private).
    await repo.syncRoutine(
      { ...vMaya, key: 'm-r-1', requestHash: 'mr1' },
      {
        id: crypto.randomUUID(),
        revision: 1,
        name: 'Upper A',
        slots: [{ exerciseName: 'Bench Press', exerciseId: 'bench-press', targetSets: 4, repMin: 6, repMax: 8 }],
      },
    )
    await repo.syncRoutine(
      { ...vDevon, key: 'd-r-1', requestHash: 'dr1' },
      {
        id: crypto.randomUUID(),
        revision: 1,
        name: 'Secret Split',
        slots: [{ exerciseName: 'Deadlift', exerciseId: 'deadlift', targetSets: 3, repMin: 3, repMax: 5 }],
      },
    )

    const mayaDates = [
      Date.parse('2026-11-30T17:00:00Z'),
      Date.parse('2026-12-02T17:00:00Z'),
      Date.parse('2026-12-04T17:00:00Z'),
      Date.parse('2026-12-07T17:00:00Z'),
      Date.parse('2026-12-09T17:00:00Z'),
      Date.parse('2026-12-11T17:00:00Z'),
      Date.parse('2026-12-14T17:00:00Z'),
      Date.parse('2026-12-15T17:00:00Z'),
      Date.parse('2026-12-16T17:00:00Z'),
    ]
    for (let i = 0; i < mayaDates.length; i++) {
      await repo.sync(
        { ...vMaya, key: `m-w-${i}`, requestHash: `hm-${i}` },
        {
          id: crypto.randomUUID(),
          revision: 1,
          finishedAt: mayaDates[i],
          privateJson: '{"benchKg":115,"notes":"private"}',
          summary: {
            dayIso: new Date(mayaDates[i]).toISOString().slice(0, 10),
            routineName: 'Upper A',
            durationMin: 48,
            setsCount: 14,
            prCount: i === 8 ? 2 : 0,
            exercises: [{ name: 'Bench Press', setsCount: 4, topWeightKg: 115 }],
            weightsKg: [115],
          },
        },
      )
    }

    await repo.sync(
      { ...vDevon, key: 'd-w-1', requestHash: 'hd-1' },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: Date.parse('2026-12-15T12:00:00Z'),
        privateJson: '{"deadliftKg":220}',
        summary: {
          dayIso: '2026-12-15',
          routineName: 'Secret Split',
          durationMin: 55,
          setsCount: 12,
          prCount: 1,
          exercises: [{ name: 'Deadlift', setsCount: 3 }],
        },
      },
    )

    // --- Profile visibility checks ---
    // Any signed-in tenant member sees Public Maya's full profile (with weights masked because showWeightsPublic = false).
    const mayaProfile = await repo.viewProfile(vAlice, 'maya_lifts')
    expect(mayaProfile?.kind).toBe('shared')
    if (mayaProfile?.kind === 'shared') {
      expect(mayaProfile.routines).toHaveLength(1)
      expect(mayaProfile.recentWorkouts).toHaveLength(9)
      expect(mayaProfile.recentWorkouts[0].weightsKg).toBeNull()
      expect(mayaProfile.consistency?.streakWeeks).toBe(3)
      expect(mayaProfile.consistency?.adherencePct).toBe(100)
    }
    expect(JSON.stringify(mayaProfile)).not.toContain('private') // private notes never exposed
    expect(JSON.stringify(mayaProfile)).not.toContain('115') // weights masked when off

    // Cross-tenant outsider gets null (404).
    expect(await repo.viewProfile(vOutsider, 'maya_lifts')).toBeNull()

    // Unauthorized viewer of Private Devon gets strict minimal stub (zero routines, zero workouts, zero displayName).
    const lockedDevon = await repo.viewProfile(vAlice, 'devon_k')
    expect(lockedDevon).toEqual({
      kind: 'private',
      username: 'devon_k',
      relationship: 'none',
      edgeId: null,
    })

    // Self preview as others: Private Alice previewing herself sees the locked private stub!
    const aliceSelf = await repo.viewProfile(vAlice, 'alice_fit')
    expect(aliceSelf?.kind).toBe('shared')
    const aliceAsOther = await repo.viewProfile(vAlice, 'alice_fit', true)
    expect(aliceAsOther).toMatchObject({ kind: 'private', username: 'alice_fit' })

    // --- Directed follows ---
    // Alice follows Public Maya -> instant 200 accepted (grant_epoch = maya.audience_epoch = 1).
    const followMaya = await repo.follow({ ...vAlice, key: 'a-follow-m', requestHash: 'afm' }, { action: 'follow', username: 'maya_lifts' })
    expect(followMaya.status).toBe(200)

    // Re-following already-active Maya returns the EXACT same edgeId (never corrupts client handle).
    const followMayaAgain = await repo.follow(
      { ...vAlice, key: 'a-follow-m-2', requestHash: 'afm2' },
      { action: 'follow', username: 'maya_lifts' },
    )
    expect(followMayaAgain.id).toBe(followMaya.id)
    expect(followMayaAgain.status).toBe(200)

    // Alice requests to follow Private Devon -> 201 pending.
    const reqDevon1 = await repo.follow({ ...vAlice, key: 'a-req-d-1', requestHash: 'ard1' }, { action: 'follow', username: 'devon_k' })
    expect(reqDevon1.status).toBe(201)

    // Alice withdraws and re-requests -> fresh edgeId so old edgeId cannot approve the newer request!
    await repo.follow({ ...vAlice, key: 'a-cancel-d', requestHash: 'acd' }, { action: 'unfollow', edgeId: reqDevon1.id })
    const reqDevon2 = await repo.follow({ ...vAlice, key: 'a-req-d-2', requestHash: 'ard2' }, { action: 'follow', username: 'devon_k' })
    expect(reqDevon2.id).not.toBe(reqDevon1.id)
    await expect(
      repo.follow({ ...vDevon, key: 'd-approve-old', requestHash: 'dao' }, { action: 'approve', edgeId: reqDevon1.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Alice CANNOT approve her own request to Devon (404).
    await expect(
      repo.follow({ ...vAlice, key: 'a-self-approve', requestHash: 'asa' }, { action: 'approve', edgeId: reqDevon2.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })

    // Devon approves Alice -> explicit Private approval (grant_epoch = 0) unlocks full profile!
    const approvedDevon = await repo.follow({ ...vDevon, key: 'd-approve-2', requestHash: 'da2' }, { action: 'approve', edgeId: reqDevon2.id })
    expect(approvedDevon.status).toBe(200)
    const unlockedDevon = await repo.viewProfile(vAlice, 'devon_k')
    expect(unlockedDevon?.kind).toBe('shared')
    if (unlockedDevon?.kind === 'shared') {
      expect(unlockedDevon.routines[0].name).toBe('Secret Split')
      expect(unlockedDevon.recentWorkouts).toHaveLength(1)
    }

    // Devon follows Alice (Private) -> pending; then Alice switches Private -> Public -> pending auto-promoted!
    const devonReqAlice = await repo.follow({ ...vDevon, key: 'd-req-alice-01', requestHash: 'dra' }, { action: 'follow', username: 'alice_fit' })
    expect(devonReqAlice.status).toBe(201)
    await repo.updateProfile(vAlice, { visibility: 'public' })
    const aliceFollowersAfterPublic = await repo.listFollows(vAlice, 'followers', null, 20)
    expect(aliceFollowersAfterPublic.items.map((x) => x.username)).toEqual(['devon_k'])

    // --- Decision 3.A: Consistency Rankings (self + followed) & M6a Crew Activity ---
    const ranks = await repo.rankings(vAlice, nowMs)
    expect(ranks.entries.map((e) => e.username)).toEqual(['maya_lifts', 'devon_k', 'alice_fit'])
    expect(ranks.entries.find((e) => e.username === 'devon_k')?.isMutual).toBe(true)
    expect(ranks.entries.find((e) => e.username === 'maya_lifts')?.isMutual).toBe(false)
    expect(JSON.stringify(ranks)).not.toContain('benchKg')
    expect(JSON.stringify(ranks)).not.toContain('deadliftKg')

    const activity = await repo.crewActivity(vAlice, 20)
    expect(activity.length).toBe(10) // 9 from Maya + 1 from Devon
    expect(activity.every((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.dayIso))).toBe(true)
    expect(activity.every((item) => item.weightsKg === null)).toBe(true)

    // --- Decision 1.A: Maya switches Public -> Private -> audience_epoch increments, revoking Alice's public follow! ---
    const mayaPrivate = await repo.updateProfile(vMaya, { visibility: 'private' })
    expect(mayaPrivate.audienceEpoch).toBe(2)

    // Alice immediately loses access to Maya's profile, rankings, and crew activity!
    expect(await repo.viewProfile(vAlice, 'maya_lifts')).toEqual({
      kind: 'private',
      username: 'maya_lifts',
      relationship: 'none',
      edgeId: null,
    })
    const ranksAfterMayaPrivate = await repo.rankings(vAlice, nowMs)
    expect(ranksAfterMayaPrivate.entries.map((e) => e.username)).toEqual(['devon_k', 'alice_fit'])
    const activityAfterMayaPrivate = await repo.crewActivity(vAlice, 20)
    expect(activityAfterMayaPrivate.every((x) => x.username === 'devon_k')).toBe(true)

    // Meanwhile, Devon toggles Public -> Private -> Alice's EXPLICIT approval (grant_epoch = 0) survives!
    await repo.updateProfile(vDevon, { visibility: 'public' })
    await repo.updateProfile(vDevon, { visibility: 'private' })
    expect((await repo.viewProfile(vAlice, 'devon_k'))?.kind).toBe('shared')

    // --- Block severs follows in BOTH directions and conceals profile as 404 (not found) ---
    const blk = await repo.follow({ ...vAlice, key: 'a-block-d', requestHash: 'abd' }, { action: 'block', username: 'devon_k' })
    expect(blk.status).toBe(200)
    expect(await repo.viewProfile(vAlice, 'devon_k')).toBeNull()
    expect(await repo.viewProfile(vDevon, 'alice_fit')).toBeNull()
    expect(await repo.searchUsers(vAlice, 'devon_k')).toEqual([])
    expect(await repo.searchUsers(vDevon, 'alice_fit')).toEqual([])
    expect((await repo.rankings(vAlice, nowMs)).entries.map((e) => e.username)).toEqual(['alice_fit'])

    // Unblock restores NOTHING.
    const blockedList = await repo.listBlocked(vAlice)
    expect(blockedList.map((b) => b.username)).toEqual(['devon_k'])
    await repo.follow({ ...vAlice, key: 'a-unblock-d', requestHash: 'aud' }, { action: 'unblock', blockId: blockedList[0].blockId })
    expect((await repo.rankings(vAlice, nowMs)).entries.map((e) => e.username)).toEqual(['alice_fit'])

    // Report account (reason-code only, no free text)
    const report = await repo.reportAccount({ ...vAlice, key: 'report-maya-01', requestHash: 'hr1' }, 'maya_lifts', 'impersonation')
    expect(report.status).toBe(201)

    // Full deletion of Alice cleans up all tables cleanly with PRAGMA foreign_keys = ON.
    const erased = await repo.deleteAccount(vAlice, 'sha256-alice', hashHandle('alice_fit'), nowMs + 1000)
    expect(erased).toEqual({ deleted: true, memberNumber: alice.memberNumber })

    // M6b writes remain locked with UNAVAILABLE until lawyer review.
    await expect(
      repo.checkIn({ ...vMaya, key: 'm6b-lock', requestHash: 'hm' }, { workoutId: crypto.randomUUID(), caption: 'hi', showWeights: false }),
    ).rejects.toBeInstanceOf(RepoError)
  })
})
