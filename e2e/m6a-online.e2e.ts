import { expect, test, type Page, type Route } from '@playwright/test'
import { onRequest as accountRoute } from '../functions/api/m6/account.ts'
import { onRequest as friendsRoute } from '../functions/api/m6/friends.ts'
import { onRequest as invitesRoute } from '../functions/api/m6/invites.ts'
import { onRequest as rankingsRoute } from '../functions/api/m6/rankings.ts'
import { onRequest as syncRoute } from '../functions/api/m6/sync.ts'
import { resetJwksCache } from '../functions/lib/auth.ts'
import { D1CrewRepository } from '../functions/lib/d1Repo.ts'
import { hashInviteCode, type M6Env } from '../functions/lib/http.ts'
import { DEFAULT_TENANT_ID } from '../functions/lib/repo.ts'
import { generateTestRsaKey, jwksResponse, signRs256Jwt, type TestRsaKey } from '../test/functions/jwtHelper.ts'
import { createSqliteD1, type SqliteD1Handle } from '../test/functions/sqliteD1.ts'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const ISSUER = 'https://clerk.clifts.local'
const DAY_MS = 86_400_000

async function finishOneWorkout(page: Page) {
  await page.getByRole('button', { name: /^(Start|Resume) workout$/ }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  // Log first set and finish early via Finish button? Log all sets cleanly just like m5-growth.
  const done = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
}

interface LiveM6Harness {
  handle: SqliteD1Handle
  repo: D1CrewRepository
  env: M6Env
  rsaKey: TestRsaKey
  mayaId: string
  mayaInviteCode: string
  devonId: string
  userToken: string
  rankingsPayloads: string[]
  close: () => void
}

async function mountRealM6Backend(page: Page, baseUrl: string): Promise<LiveM6Harness> {
  resetJwksCache()
  const handle = createSqliteD1()
  const rsaKey = await generateTestRsaKey('e2e-kid-1')
  const origin = new URL(baseUrl).origin

  // Intercept global fetch inside Playwright's Node runner for JWKS verification.
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === `${ISSUER}/.well-known/jwks.json`) return jwksResponse([rsaKey])
    return originalFetch(input, init)
  }) as typeof fetch

  const env: M6Env = {
    CLIFTS_DB: handle.d1,
    SITE_ORIGIN: origin,
    CLERK_ISSUER: ISSUER,
    CURSOR_SECRET: 'e2e-cursor-secret-minimum-32-chars!!',
    INVITE_PEPPER: 'e2e-invite-pepper-minimum-32-chars!!',
  }
  const repo = new D1CrewRepository(handle.d1)
  const now = Date.now()

  // Seed Maya (#1, 3-week streak) and Devon (#2, 1-week streak).
  const maya = await repo.enroll(DEFAULT_TENANT_ID, ISSUER, 'user_maya_01', 'Maya', {
    cloudSyncOptIn: true,
    plannedDaysPerWeek: 3,
    tzOffsetMin: 0,
  })
  const devon = await repo.enroll(DEFAULT_TENANT_ID, ISSUER, 'user_devon_02', 'Devon', {
    cloudSyncOptIn: true,
    plannedDaysPerWeek: 3,
    tzOffsetMin: 0,
  })

  // Seed 9 consistent workouts for Maya across 3 weeks (including weights that must NEVER leak in rankings).
  const mayaOffsets = [0, 1, 2, 7, 8, 9, 14, 15, 16]
  for (let i = 0; i < mayaOffsets.length; i++) {
    await repo.sync(
      { tenantId: DEFAULT_TENANT_ID, userId: maya.userId, key: `maya-seed-${i}`, requestHash: `mh-${i}` },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: now - mayaOffsets[i] * DAY_MS - 3600_000,
        privateJson: '{"secretWeightLb":315}',
      },
    )
  }
  // Seed 2 workouts for Devon this week.
  for (let i = 0; i < 2; i++) {
    await repo.sync(
      { tenantId: DEFAULT_TENANT_ID, userId: devon.userId, key: `devon-seed-${i}`, requestHash: `dh-${i}` },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: now - i * DAY_MS - 7200_000,
        privateJson: '{"secretWeightLb":275}',
      },
    )
  }

  // Create Maya's 7-day invite code for Kelvin to redeem.
  const mayaInviteCode = 'CL-MAYA-2266'
  const mayaInviteHash = await hashInviteCode(mayaInviteCode, env)
  await repo.createInvite(
    { tenantId: DEFAULT_TENANT_ID, userId: maya.userId },
    { id: crypto.randomUUID(), codeHash: mayaInviteHash, expiresAt: now + 7 * DAY_MS, maxUses: 5 },
  )

  const userToken = await signRs256Jwt(rsaKey, {
    iss: ISSUER,
    sub: 'user_kelvin_e2e',
    exp: Math.floor(now / 1000) + 3600,
    azp: origin,
  })

  // Inject test auth bridge in browser so local preview issues real RS256 JWTs signed by our test keypair.
  await page.addInitScript(
    ({ token }) => {
      let signedIn: { mode: 'local'; subject: string; suggestedName: string } | null = null
      try {
        const saved = localStorage.getItem('clifts.e2e.signedIn')
        if (saved) signedIn = JSON.parse(saved)
      } catch {
        // ignore
      }
      ;(window as unknown as { __CLIFTS_TEST_AUTH__: unknown }).__CLIFTS_TEST_AUTH__ = {
        getSession: async () => signedIn,
        getToken: async () => (signedIn ? token : null),
        signIn: async (name: string) => {
          signedIn = { mode: 'local', subject: 'user_kelvin_e2e', suggestedName: name }
          localStorage.setItem('clifts.e2e.signedIn', JSON.stringify(signedIn))
          return signedIn
        },
        signOut: async () => {
          signedIn = null
          localStorage.removeItem('clifts.e2e.signedIn')
        },
      }
    },
    { token: userToken },
  )

  const rankingsPayloads: string[] = []

  const dispatch = async (route: Route) => {
    const req = route.request()
    const url = req.url()
    const pathname = new URL(url).pathname
    const headers = new Headers(req.headers())
    if (!headers.has('Origin')) headers.set('Origin', origin)
    const bodyText = req.postData() ?? undefined
    const webReq = new Request(url, {
      method: req.method(),
      headers,
      body: req.method() === 'GET' || req.method() === 'HEAD' ? undefined : bodyText,
    })

    let res: Response
    if (pathname === '/api/m6/account') res = await accountRoute({ request: webReq, env })
    else if (pathname === '/api/m6/sync') res = await syncRoute({ request: webReq, env })
    else if (pathname === '/api/m6/invites') res = await invitesRoute({ request: webReq, env })
    else if (pathname === '/api/m6/friends') res = await friendsRoute({ request: webReq, env })
    else if (pathname === '/api/m6/rankings') res = await rankingsRoute({ request: webReq, env })
    else res = new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })

    const resText = await res.text()
    if (pathname === '/api/m6/rankings') rankingsPayloads.push(resText)
    const outHeaders: Record<string, string> = {}
    res.headers.forEach((v, k) => {
      outHeaders[k] = v
    })
    await route.fulfill({ status: res.status, headers: outHeaders, body: resText })
  }

  await page.route('**/api/m6/**', dispatch)

  return {
    handle,
    repo,
    env,
    rsaKey,
    mayaId: maya.userId,
    mayaInviteCode,
    devonId: devon.userId,
    userToken,
    rankingsPayloads,
    close: () => {
      globalThis.fetch = originalFetch
      resetJwksCache()
      handle.close()
    },
  }
}

test('signed-out / offline lifters make zero online API requests and see zero social UI on Progress', async ({ page }) => {
  const m6Calls: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/m6/') || req.url().includes('clerk')) m6Calls.push(req.url())
  })

  await openApp(page)
  await page.getByRole('button', { name: 'Progress', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible()
  await expect(page.getByTestId('consistency-rankings-card')).toHaveCount(0)

  // Privacy Policy contains the M6a draft Clerk + Cloudflare D1 disclosures.
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('button', { name: 'Set up account & sync' })).toBeVisible()
  await settings.getByRole('link', { name: 'Privacy Policy' }).click()
  const privacy = page.getByRole('dialog', { name: 'Privacy Policy' })
  await expect(privacy.getByText('Cloudflare D1', { exact: false })).toBeVisible()
  await expect(privacy.getByText('Sign-in is handled by Clerk', { exact: false })).toBeVisible()
  await privacy.getByRole('button', { name: 'Close' }).click()

  expect(m6Calls).toEqual([])
})

test('full M6a online lifecycle against real Pages Functions + node:sqlite D1 + Web Crypto RS256', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const harness = await mountRealM6Backend(page, baseURL ?? 'http://localhost:4317')

  try {
    await openApp(page)

    // 1. Finish 1 workout locally while signed out (offline-first).
    await finishOneWorkout(page)

    // 2. Open Settings -> Set up account & sync -> confirm Cloud Sync opt-in is UNCHECKED by default.
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByRole('button', { name: 'Set up account & sync' }).click()
    const account = page.getByRole('dialog', { name: 'Account & sync' })
    await expect(account).toBeVisible()

    const optIn = account.getByTestId('cloud-sync-optin-checkbox')
    await expect(optIn).not.toBeChecked()

    await account.getByLabel('Display name').fill('Kelvin')
    await optIn.check()
    await account.getByRole('button', { name: 'Sign in (Local preview)' }).click()

    // 3. Founding Member #3 badge + workout synced to real SQLite D1.
    await expect(account.getByTestId('account-founding-badge')).toHaveText('Founding #3')
    await expect(account.getByText('Member #3 of 10,000', { exact: false })).toBeVisible()
    await expect(account.getByTestId('sync-status-text')).toHaveText('All workouts synced')

    const kelvinRow = harness.handle.raw
      .prepare('SELECT id, member_number FROM users WHERE subject = ?')
      .get('user_kelvin_e2e') as { id: string; member_number: number }
    expect(Number(kelvinRow.member_number)).toBe(3)
    const syncedCount = harness.handle.raw
      .prepare('SELECT COUNT(*) AS n FROM workouts WHERE user_id = ? AND deleted_at IS NULL')
      .get(kelvinRow.id) as { n: number }
    expect(Number(syncedCount.n)).toBe(1)

    // Seed an incoming friend request from Devon to Kelvin (Devon redeems Kelvin's invite or pending request).
    const kelvinSeedInvite = 'CL-KELV-9999'
    const kelvinSeedHash = await hashInviteCode(kelvinSeedInvite, harness.env)
    await harness.repo.createInvite(
      { tenantId: DEFAULT_TENANT_ID, userId: kelvinRow.id },
      { id: crypto.randomUUID(), codeHash: kelvinSeedHash, expiresAt: Date.now() + 7 * DAY_MS, maxUses: 5 },
    )
    await harness.repo.friendship(
      { tenantId: DEFAULT_TENANT_ID, userId: harness.devonId, key: 'devon-req-kelvin', requestHash: 'drk-1' },
      { action: 'redeem', codeHash: kelvinSeedHash },
    )

    // 4. Open Friends -> generate 7-day code -> redeem Maya's code -> accept Devon's incoming request.
    await account.getByRole('button', { name: 'Manage friends & invites' }).click()
    const friends = page.getByRole('dialog', { name: 'Friends' })
    await expect(friends).toBeVisible()

    await friends.getByRole('button', { name: 'Create invite code' }).click()
    await expect(friends.getByTestId('invite-code-value')).toHaveText(/^CL-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

    await friends.getByLabel('Friend invite code').fill(harness.mayaInviteCode)
    await friends.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(friends.getByRole('status')).toContainText('Friend request sent')

    // Maya accepts Kelvin's request server-side, while Kelvin accepts Devon's incoming request in the UI.
    await harness.repo.friendship(
      { tenantId: DEFAULT_TENANT_ID, userId: harness.mayaId, key: 'maya-accepts-kelvin', requestHash: 'mak-1' },
      { action: 'accept', otherId: kelvinRow.id },
    )
    const devonReq = friends.getByTestId(`incoming-request-${harness.devonId}`)
    await expect(devonReq).toBeVisible()
    await devonReq.getByRole('button', { name: 'Accept' }).click()
    await expect(friends.getByTestId(`friend-row-${harness.devonId}`)).toBeVisible()
    await expect(friends.getByTestId(`friend-row-${harness.mayaId}`)).toBeVisible()

    await friends.getByRole('button', { name: 'Close' }).click()
    await account.getByRole('button', { name: 'Close' }).click()
    await settings.getByRole('button', { name: 'Close' }).click()

    // 5. Progress tab shows Crew consistency card with Founding badges & zero weights leaked.
    await page.getByRole('button', { name: 'Progress', exact: true }).click()
    const rankings = page.getByTestId('consistency-rankings-card')
    await expect(rankings).toBeVisible()
    await expect(rankings.getByTestId('ranking-row-1')).toContainText('Maya')
    await expect(rankings.getByTestId('ranking-row-1')).toContainText('Founding #1')
    await expect(rankings.getByText('Kelvin')).toBeVisible()
    await expect(rankings.getByText('Devon')).toBeVisible()
    await rankings.getByRole('button', { name: 'Adherence' }).click()
    await rankings.getByRole('button', { name: '28 days' }).click()
    expect(harness.rankingsPayloads.join('')).not.toContain('secretWeightLb')

    // 6. Multi-device pull: insert a remote workout logged on Device B -> Sync now -> verify in Log tab.
    const remoteUuid = crypto.randomUUID()
    const remoteIso = new Date(Date.now() - 1800_000).toISOString()
    await harness.repo.sync(
      { tenantId: DEFAULT_TENANT_ID, userId: kelvinRow.id, key: 'device-b-push', requestHash: 'dbp-1' },
      {
        id: remoteUuid,
        revision: 1,
        finishedAt: Date.parse(remoteIso),
        privateJson: JSON.stringify({
          schema: 1,
          session: {
            id: `sess_${remoteUuid}`,
            startedAt: remoteIso,
            completedAt: remoteIso,
            routineId: null,
            routineSnapshotName: 'Device B Legs',
            isOffDayFrozen: false,
            notes: 'Synced from second phone',
            source: 'live',
          },
          sets: [
            {
              id: `set_${crypto.randomUUID()}`,
              sessionId: `sess_${remoteUuid}`,
              exerciseId: 'barbell_back_squat',
              repRangeKey: '5-8',
              setOrder: 1,
              setType: 'working',
              weightKg: 100,
              displayWeight: 225,
              loggedUnit: 'lb',
              reps: 5,
              isOffDayFrozen: false,
              completedAt: remoteIso,
            },
          ],
        }),
      },
    )

    await page.getByRole('button', { name: 'Workout', exact: true }).click()
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings.getByRole('button', { name: 'Manage account & sync' }).click()
    await account.getByRole('button', { name: 'Sync now' }).click()
    await expect(account.getByRole('status')).toContainText('1 down')
    await account.getByRole('button', { name: 'Close' }).click()
    await settings.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Log', exact: true }).click()
    await expect(page.getByText('Device B Legs')).toBeVisible()

    // 7. Delete account & cloud data -> purges SQLite rows, preserves local Log, hides Crew consistency, never reissues #3.
    await page.getByRole('button', { name: 'Workout', exact: true }).click()
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings.getByRole('button', { name: 'Manage account & sync' }).click()
    await account.getByRole('button', { name: 'Delete account & cloud data' }).click()
    await account.getByLabel(/Type DELETE to permanently erase/).fill('DELETE')
    await account.getByRole('button', { name: 'Delete account & cloud data' }).click()
    await expect(account.getByRole('status')).toContainText('Account and cloud data deleted permanently')

    const goneUser = harness.handle.raw.prepare('SELECT id FROM users WHERE id = ?').get(kelvinRow.id)
    expect(goneUser).toBeUndefined()
    const counter = harness.handle.raw
      .prepare('SELECT last_member FROM tenant_counters WHERE tenant_id = ?')
      .get(DEFAULT_TENANT_ID) as { last_member: number }
    expect(Number(counter.last_member)).toBe(3) // #3 is never reissued

    await account.getByRole('button', { name: 'Close' }).click()
    await settings.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Progress', exact: true }).click()
    await expect(page.getByTestId('consistency-rankings-card')).toHaveCount(0)
    await page.getByRole('button', { name: 'Log', exact: true }).click()
    await expect(page.getByText('Device B Legs')).toBeVisible()
  } finally {
    harness.close()
  }
})
