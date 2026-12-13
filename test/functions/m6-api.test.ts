import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { onRequest as accountRoute } from '../../functions/api/m6/account'
import { onRequest as friendsRoute } from '../../functions/api/m6/friends'
import { onRequest as invitesRoute } from '../../functions/api/m6/invites'
import { onRequest as rankingsRoute } from '../../functions/api/m6/rankings'
import { onRequest as syncRoute } from '../../functions/api/m6/sync'
import { resetJwksCache } from '../../functions/lib/auth'
import type { M6Env } from '../../functions/lib/http'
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
    INVITE_PEPPER: 'test-invite-pepper-32-chars-minimum',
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

describe('M6a Pages Functions HTTP API end-to-end', () => {
  it('runs full account -> Founding #1 -> opt-in -> sync + cursor -> invite -> mutual friend -> rankings -> full account delete', async () => {
    const { env, clerkDeleteSpy } = setupApi()
    const aliceToken = await tokenFor('user_alice01')
    const bobToken = await tokenFor('user_bob02')

    // Missing auth -> 401; foreign Origin -> 403; unsupported method -> 405.
    expect((await accountRoute({ request: makeReq('/api/m6/account', 'GET', null), env })).status).toBe(401)
    expect((await accountRoute({ request: makeReq('/api/m6/account', 'POST', aliceToken, { displayName: 'Alice' }, 'https://evil.example'), env })).status).toBe(403)
    expect((await rankingsRoute({ request: makeReq('/api/m6/rankings', 'POST', aliceToken, {}), env })).status).toBe(405)

    // Unenrolled GET returns 404.
    const missing = await accountRoute({ request: makeReq('/api/m6/account', 'GET', aliceToken), env })
    expect(missing.status).toBe(404)
    expect(missing.headers.get('Cache-Control')).toBe('no-store')
    expect(missing.headers.get('X-Content-Type-Options')).toBe('nosniff')

    // Enroll Alice (opt-in defaults to false) & Bob (opt-in true).
    const enrollA = await accountRoute({
      request: makeReq('/api/m6/account', 'POST', aliceToken, { displayName: 'Alice', plannedDaysPerWeek: 3, tzOffsetMin: 0 }),
      env,
    })
    expect(enrollA.status).toBe(201)
    const bodyA = (await enrollA.json()) as { profile: { userId: string; memberNumber: number; isFoundingMember: boolean; cloudSyncOptInAt: number | null } }
    expect(bodyA.profile.memberNumber).toBe(1)
    expect(bodyA.profile.isFoundingMember).toBe(true)
    expect(bodyA.profile.cloudSyncOptInAt).toBeNull()

    const enrollB = await accountRoute({
      request: makeReq('/api/m6/account', 'POST', bobToken, { displayName: 'Bob', cloudSyncOptIn: true, plannedDaysPerWeek: 3, tzOffsetMin: 0 }),
      env,
    })
    expect(enrollB.status).toBe(201)
    const bodyB = (await enrollB.json()) as { profile: { userId: string; memberNumber: number } }
    expect(bodyB.profile.memberNumber).toBe(2)

    // Sync before opt-in fails with 403.
    const now = Date.now()
    const wId = crypto.randomUUID()
    const deniedSync = await syncRoute({
      request: makeReq('/api/m6/sync', 'POST', aliceToken, {
        changes: [{ id: wId, revision: 1, finishedAt: now - 5000, privateJson: '{"name":"Upper A"}', idemKey: 'idem-key-0001' }],
      }),
      env,
    })
    expect(deniedSync.status).toBe(403)

    // Alice explicitly opts into cloud sync via PATCH.
    const patched = await accountRoute({
      request: makeReq('/api/m6/account', 'PATCH', aliceToken, { cloudSyncOptIn: true, plannedDaysPerWeek: 3 }),
      env,
    })
    expect(patched.status).toBe(200)

    // Alice pushes 2 workouts in one batch.
    const w2Id = crypto.randomUUID()
    const pushRes = await syncRoute({
      request: makeReq('/api/m6/sync', 'POST', aliceToken, {
        changes: [
          { id: wId, revision: 1, finishedAt: now - 120_000, privateJson: '{"name":"Upper A","sets":12}', idemKey: 'idem-key-0001' },
          { id: w2Id, revision: 1, finishedAt: now - 60_000, privateJson: '{"name":"Lower A","sets":10}', idemKey: 'idem-key-0002' },
        ],
      }),
      env,
    })
    expect(pushRes.status).toBe(200)
    const pushJson = (await pushRes.json()) as { results: Array<{ status: number; replayed: boolean }> }
    expect(pushJson.results.map((r) => [r.status, r.replayed])).toEqual([
      [200, false],
      [200, false],
    ])

    // Pull page 1 (limit=1) -> signed cursor -> pull page 2 -> no more.
    const pull1 = await syncRoute({ request: makeReq('/api/m6/sync?limit=1', 'GET', aliceToken), env })
    expect(pull1.status).toBe(200)
    const p1 = (await pull1.json()) as { items: Array<{ id: string }>; hasMore: boolean; cursor: string }
    expect(p1.items.map((x) => x.id)).toEqual([wId])
    expect(p1.hasMore).toBe(true)
    expect(typeof p1.cursor).toBe('string')

    // Bob cannot reuse Alice's signed cursor (400 validation error)!
    const stolenCursor = await syncRoute({
      request: makeReq(`/api/m6/sync?after=${encodeURIComponent(p1.cursor)}`, 'GET', bobToken),
      env,
    })
    expect(stolenCursor.status).toBe(400)

    // Tampered cursor rejected (400).
    const tamperedCursor = await syncRoute({
      request: makeReq(`/api/m6/sync?after=${encodeURIComponent(p1.cursor + 'x')}`, 'GET', aliceToken),
      env,
    })
    expect(tamperedCursor.status).toBe(400)

    const pull2 = await syncRoute({
      request: makeReq(`/api/m6/sync?limit=1&after=${encodeURIComponent(p1.cursor)}`, 'GET', aliceToken),
      env,
    })
    const p2 = (await pull2.json()) as { items: Array<{ id: string }>; hasMore: boolean }
    expect(p2.items.map((x) => x.id)).toEqual([w2Id])
    expect(p2.hasMore).toBe(false)

    // Alice creates an invite -> Bob redeems -> Alice accepts -> Rankings show both lifters.
    const invRes = await invitesRoute({ request: makeReq('/api/m6/invites', 'POST', aliceToken, { maxUses: 3 }), env })
    expect(invRes.status).toBe(201)
    const inv = (await invRes.json()) as { code: string; usesLeft: number }
    expect(inv.code).toMatch(/^CL-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

    const redeemRes = await friendsRoute({
      request: makeReq('/api/m6/friends', 'POST', bobToken, { action: 'redeem', code: inv.code, idemKey: 'redeem-bob-1' }),
      env,
    })
    expect(redeemRes.status).toBe(201)

    const acceptRes = await friendsRoute({
      request: makeReq('/api/m6/friends', 'POST', aliceToken, { action: 'accept', otherId: bodyB.profile.userId, idemKey: 'accept-alice-1' }),
      env,
    })
    expect(acceptRes.status).toBe(200)

    const rankRes = await rankingsRoute({ request: makeReq('/api/m6/rankings', 'GET', aliceToken), env })
    expect(rankRes.status).toBe(200)
    const rankJson = (await rankRes.json()) as { entries: Array<{ displayName: string; workoutsTotal: number; memberNumber: number }> }
    expect(rankJson.entries).toHaveLength(2)
    expect(rankJson.entries[0]).toMatchObject({ displayName: 'Alice', workoutsTotal: 2, memberNumber: 1 })
    expect(rankJson.entries[1]).toMatchObject({ displayName: 'Bob', workoutsTotal: 0, memberNumber: 2 })

    // Alice deletes her account & cloud data -> purges D1 + invokes Clerk Backend API DELETE hook.
    const delRes = await accountRoute({ request: makeReq('/api/m6/account', 'DELETE', aliceToken), env })
    expect(delRes.status).toBe(200)
    expect(await delRes.json()).toEqual({ deleted: true, memberNumber: 1, clerkDeleted: true })
    expect(clerkDeleteSpy).toHaveBeenCalledTimes(1)

    // Subsequent GET /api/m6/account for Alice returns 404.
    expect((await accountRoute({ request: makeReq('/api/m6/account', 'GET', aliceToken), env })).status).toBe(404)
  })
})
