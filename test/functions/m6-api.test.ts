import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { onRequest as accountRoute } from '../../functions/api/m6/account'
import { onRequest as feedRoute } from '../../functions/api/m6/feed'
import { onRequest as followsRoute } from '../../functions/api/m6/follows'
import { onRequest as profileRoute } from '../../functions/api/m6/profiles/[username]'
import { onRequest as rankingsRoute } from '../../functions/api/m6/rankings'
import { onRequest as searchRoute } from '../../functions/api/m6/search'
import { onRequest as syncRoute } from '../../functions/api/m6/sync'
import { resetJwksCache } from '../../functions/lib/auth'
import { resetM6RateLimits, signCursor, type M6Env } from '../../functions/lib/http'
import { generateTestRsaKey, jwksResponse, signRs256Jwt, type TestRsaKey } from './jwtHelper'
import { createSqliteD1, type SqliteD1Handle } from './sqliteD1'

const ORIGIN = 'https://clifts.example'
const ISSUER = 'https://clerk.clifts.example'

let rsaKey: TestRsaKey
const handles: SqliteD1Handle[] = []

beforeAll(async () => {
  rsaKey = await generateTestRsaKey('api-key-1')
})

afterEach(() => {
  resetJwksCache()
  resetM6RateLimits()
  vi.unstubAllGlobals()
  while (handles.length > 0) handles.pop()!.close()
})

function setupApi(overrides: Partial<M6Env> = {}) {
  const handle = createSqliteD1()
  handles.push(handle)
  const clerkDeleteSpy = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === `${ISSUER}/.well-known/jwks.json`) return jwksResponse([rsaKey])
      if (url.startsWith('https://api.clerk.com/v1/users/') && init?.method === 'DELETE') {
        return clerkDeleteSpy(url, init)
      }
      throw new Error(`Unexpected outbound fetch: ${url}`)
    }),
  )

  const env: M6Env = {
    CLIFTS_DB: handle.d1,
    SITE_ORIGIN: ORIGIN,
    CLERK_ISSUER: ISSUER,
    CURSOR_SECRET: 'test-cursor-secret-32-chars-minimum',
    HANDLE_SECRET: 'test-handle-secret-32-chars-minimum',
    CLERK_SECRET_KEY: 'sk_test_clerk_secret',
    ...overrides,
  }
  return { env, handle, clerkDeleteSpy }
}

async function tokenFor(sub: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  return signRs256Jwt(rsaKey, { iss: ISSUER, sub, exp: nowSec + 300, azp: ORIGIN })
}

function makeReq(path: string, method: string, token: string | null, body?: unknown, origin: string | null = ORIGIN): Request {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (origin !== null) headers.Origin = origin
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

describe('M6a Pages Functions HTTP API end-to-end (@usernames + Public/Private + Feed)', () => {
  it('runs account -> Founding #1 -> checkUsername -> sync (workout+routine) -> cursor 410 -> search -> profiles -> follows -> rankings -> feed -> delete', async () => {
    const { env, clerkDeleteSpy } = setupApi()
    const aliceToken = await tokenFor('user_alice01')
    const mayaToken = await tokenFor('user_maya02')
    const devonToken = await tokenFor('user_devon03')

    // Missing auth -> 401; foreign Origin -> 403; unsupported method -> 405.
    expect((await accountRoute({ request: makeReq('/api/m6/account', 'GET', null), env })).status).toBe(401)
    expect(
      (await accountRoute({ request: makeReq('/api/m6/account', 'POST', aliceToken, { username: 'alice_fit', displayName: 'Alice' }, 'https://evil.example'), env })).status,
    ).toBe(403)
    expect((await rankingsRoute({ request: makeReq('/api/m6/rankings', 'POST', aliceToken, {}), env })).status).toBe(405)

    // Unenrolled GET returns 404 with hardened security + noindex headers.
    const missing = await accountRoute({ request: makeReq('/api/m6/account', 'GET', aliceToken), env })
    expect(missing.status).toBe(404)
    expect(missing.headers.get('Cache-Control')).toBe('no-store')
    expect(missing.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(missing.headers.get('X-Robots-Tag')).toBe('noindex')

    // Username availability check works before enrollment.
    const checkFree = await accountRoute({
      request: makeReq('/api/m6/account?checkUsername=alice_fit', 'GET', aliceToken),
      env,
    })
    expect(checkFree.status).toBe(200)
    expect(await checkFree.json()).toEqual({ available: true, normalized: 'alice_fit' })

    const checkReserved = await accountRoute({
      request: makeReq('/api/m6/account?checkUsername=admin', 'GET', aliceToken),
      env,
    })
    expect(await checkReserved.json()).toEqual({ available: false, normalized: 'admin' })

    // Enroll Alice (Private default, cloudSyncOptIn false), Maya (Public), Devon (Private).
    const enrollA = await accountRoute({
      request: makeReq('/api/m6/account', 'POST', aliceToken, {
        username: 'alice_fit',
        displayName: 'Alice',
        plannedDaysPerWeek: 3,
        tzOffsetMin: 0,
      }),
      env,
    })
    expect(enrollA.status).toBe(201)
    const bodyA = (await enrollA.json()) as {
      profile: { userId: string; username: string; memberNumber: number; isFoundingMember: boolean; visibility: string; cloudSyncOptInAt: number | null; privacyVersion: number }
    }
    expect(bodyA.profile).toMatchObject({
      username: 'alice_fit',
      memberNumber: 1,
      isFoundingMember: true,
      visibility: 'private',
      cloudSyncOptInAt: null,
    })

    const enrollM = await accountRoute({
      request: makeReq('/api/m6/account', 'POST', mayaToken, {
        username: 'maya_lifts',
        displayName: 'Maya',
        visibility: 'public',
        cloudSyncOptIn: true,
        plannedDaysPerWeek: 3,
        tzOffsetMin: 0,
      }),
      env,
    })
    expect(enrollM.status).toBe(201)

    const enrollD = await accountRoute({
      request: makeReq('/api/m6/account', 'POST', devonToken, {
        username: 'devon_k',
        displayName: 'Devon',
        visibility: 'private',
        cloudSyncOptIn: true,
        plannedDaysPerWeek: 3,
        tzOffsetMin: 0,
      }),
      env,
    })
    expect(enrollD.status).toBe(201)

    // Sync before opt-in fails with 403.
    const now = Date.now()
    const wId = crypto.randomUUID()
    const deniedSync = await syncRoute({
      request: makeReq('/api/m6/sync', 'POST', aliceToken, {
        changes: [{ kind: 'workout', id: wId, revision: 1, finishedAt: now - 5000, privateJson: '{"name":"Upper A"}', idemKey: 'idem-key-0001' }],
      }),
      env,
    })
    expect(deniedSync.status).toBe(403)

    // Alice opts into cloud sync with privacyVersion CAS.
    const patched = await accountRoute({
      request: makeReq('/api/m6/account', 'PATCH', aliceToken, {
        cloudSyncOptIn: true,
        plannedDaysPerWeek: 3,
        expectedPrivacyVersion: bodyA.profile.privacyVersion,
      }),
      env,
    })
    expect(patched.status).toBe(200)

    // Maya pushes a routine + 2 workouts (with allowlisted summaries).
    const rId = crypto.randomUUID()
    const mW1 = crypto.randomUUID()
    const mW2 = crypto.randomUUID()
    const mayaPush = await syncRoute({
      request: makeReq('/api/m6/sync', 'POST', mayaToken, {
        changes: [
          {
            kind: 'routine',
            id: rId,
            revision: 1,
            name: 'Upper A',
            slots: [{ exerciseName: 'Bench Press', exerciseId: 'bench-press', targetSets: 3, repMin: 6, repMax: 10 }],
            idemKey: 'maya-r-0001',
          },
          {
            kind: 'workout',
            id: mW1,
            revision: 1,
            finishedAt: now - 120_000,
            privateJson: '{"name":"Upper A","sets":12}',
            summary: {
              dayIso: '2026-12-13',
              routineName: 'Upper A',
              durationMin: 45,
              setsCount: 12,
              prCount: 1,
              exercises: [{ name: 'Bench Press', setsCount: 3 }],
            },
            idemKey: 'maya-w-0001',
          },
          {
            kind: 'workout',
            id: mW2,
            revision: 1,
            finishedAt: now - 60_000,
            privateJson: '{"name":"Lower A","sets":10}',
            summary: {
              dayIso: '2026-12-13',
              routineName: 'Lower A',
              durationMin: 40,
              setsCount: 10,
              prCount: 0,
              exercises: [{ name: 'Back Squat', setsCount: 3 }],
            },
            idemKey: 'maya-w-0002',
          },
        ],
      }),
      env,
    })
    expect(mayaPush.status).toBe(200)
    const mayaPushJson = (await mayaPush.json()) as { results: Array<{ kind: string; status: number }> }
    expect(mayaPushJson.results.map((r) => [r.kind, r.status])).toEqual([
      ['routine', 200],
      ['workout', 200],
      ['workout', 200],
    ])

    // Pull page 1 -> signed cursor -> cross-user cursor rejected (400) -> expired cursor rejected (410).
    const pull1 = await syncRoute({ request: makeReq('/api/m6/sync?limit=1', 'GET', mayaToken), env })
    const p1 = (await pull1.json()) as { items: Array<{ id: string }>; hasMore: boolean; cursor: string }
    expect(p1.items.map((x) => x.id)).toEqual([mW1])
    expect(p1.hasMore).toBe(true)

    expect(
      (await syncRoute({ request: makeReq(`/api/m6/sync?after=${encodeURIComponent(p1.cursor)}`, 'GET', aliceToken), env })).status,
    ).toBe(400)

    const bodyM = (await (await accountRoute({ request: makeReq('/api/m6/account', 'GET', mayaToken), env })).json()) as {
      profile: { userId: string }
    }
    const expiredCursor = await signCursor(
      env,
      'sync',
      { tenantId: '00000000-0000-4000-8000-000000000001', userId: bodyM.profile.userId },
      { timeMs: now - 200_000, id: mW1 },
      now - 48 * 60 * 60 * 1000, // signed 48h ago -> expired!
    )
    const expiredRes = await syncRoute({
      request: makeReq(`/api/m6/sync?after=${encodeURIComponent(expiredCursor)}`, 'GET', mayaToken),
      env,
    })
    expect(expiredRes.status).toBe(410)

    // --- Search API (2.A) ---
    const searchMay = await searchRoute({ request: makeReq('/api/m6/search?q=may', 'GET', aliceToken), env })
    expect(searchMay.status).toBe(200)
    expect(searchMay.headers.get('X-Robots-Tag')).toBe('noindex')
    const searchMayJson = (await searchMay.json()) as { results: Array<{ username: string; visibility: string }> }
    expect(searchMayJson.results).toHaveLength(1)
    expect(searchMayJson.results[0]).toMatchObject({ username: 'maya_lifts', visibility: 'public' })

    const searchDevPrefix = await searchRoute({ request: makeReq('/api/m6/search?q=dev', 'GET', aliceToken), env })
    expect((await searchDevPrefix.json()) as { results: unknown[] }).toEqual({ results: [] })

    const searchDevExact = await searchRoute({ request: makeReq('/api/m6/search?q=devon_k', 'GET', aliceToken), env })
    expect((await searchDevExact.json()) as { results: unknown[] }).toEqual({
      results: [{ username: 'devon_k', visibility: 'private', relationship: 'none' }],
    })

    // --- Profile API ---
    const profMaya = await profileRoute({
      request: makeReq('/api/m6/profiles/maya_lifts', 'GET', aliceToken),
      env,
      params: { username: 'maya_lifts' },
    })
    expect(profMaya.status).toBe(200)
    const profMayaJson = (await profMaya.json()) as { profile: { kind: string; routines: unknown[]; recentWorkouts: unknown[] } }
    expect(profMayaJson.profile.kind).toBe('shared')
    expect(profMayaJson.profile.routines).toHaveLength(1)
    expect(profMayaJson.profile.recentWorkouts).toHaveLength(2)

    const profDevon = await profileRoute({
      request: makeReq('/api/m6/profiles/devon_k', 'GET', aliceToken),
      env,
      params: { username: 'devon_k' },
    })
    expect(await profDevon.json()).toEqual({
      profile: { kind: 'private', username: 'devon_k', relationship: 'none', edgeId: null },
    })

    // --- Follows API (mandatory idemKey) ---
    expect(
      (await followsRoute({ request: makeReq('/api/m6/follows', 'POST', aliceToken, { action: 'follow', username: 'maya_lifts' }), env })).status,
    ).toBe(400)

    const followRes = await followsRoute({
      request: makeReq('/api/m6/follows', 'POST', aliceToken, { action: 'follow', username: 'maya_lifts', idemKey: 'follow-maya-01' }),
      env,
    })
    expect(followRes.status).toBe(200)

    // --- Rankings (3.A) & Feed Activity API ---
    const rankRes = await rankingsRoute({ request: makeReq('/api/m6/rankings', 'GET', aliceToken), env })
    expect(rankRes.status).toBe(200)
    const rankJson = (await rankRes.json()) as { entries: Array<{ username: string; workoutsTotal: number }> }
    expect(rankJson.entries.map((e) => [e.username, e.workoutsTotal])).toEqual([
      ['maya_lifts', 2],
      ['alice_fit', 0],
    ])

    const feedRes = await feedRoute({ request: makeReq('/api/m6/feed', 'GET', aliceToken), env })
    expect(feedRes.status).toBe(200)
    const feedJson = (await feedRes.json()) as { items: Array<{ username: string; routineName: string }> }
    expect(feedJson.items).toHaveLength(2)
    expect(feedJson.items[0].username).toBe('maya_lifts')

    // --- Report via /api/m6/follows ---
    const repRes = await followsRoute({
      request: makeReq('/api/m6/follows', 'POST', aliceToken, {
        action: 'report',
        username: 'devon_k',
        reasonCode: 'harassment',
        idemKey: 'report-devon-01',
      }),
      env,
    })
    expect(repRes.status).toBe(201)

    // --- Rate limit enforcement on /api/m6/search (30/min) ---
    let rateLimited = false
    for (let i = 0; i < 32; i++) {
      const r = await searchRoute({ request: makeReq('/api/m6/search?q=may', 'GET', devonToken), env })
      if (r.status === 429) {
        rateLimited = true
        break
      }
    }
    expect(rateLimited).toBe(true)

    // --- Account erasure purges D1, quarantines handle for 90d, and calls Clerk Backend API ---
    const delRes = await accountRoute({ request: makeReq('/api/m6/account', 'DELETE', aliceToken), env })
    expect(delRes.status).toBe(200)
    expect(await delRes.json()).toEqual({ deleted: true, memberNumber: 1, clerkDeleted: true })
    expect(clerkDeleteSpy).toHaveBeenCalledTimes(1)
    expect((await accountRoute({ request: makeReq('/api/m6/account', 'GET', aliceToken), env })).status).toBe(404)

    // Deleted handle is quarantined!
    const checkAfterDelete = await accountRoute({
      request: makeReq('/api/m6/account?checkUsername=alice_fit', 'GET', mayaToken),
      env,
    })
    expect(await checkAfterDelete.json()).toEqual({ available: false, normalized: 'alice_fit' })
  })
})
