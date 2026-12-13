import { expect, test, type Page, type Route } from '@playwright/test'
import { onRequest as accountRoute } from '../functions/api/m6/account.ts'
import { onRequest as feedRoute } from '../functions/api/m6/feed.ts'
import { onRequest as followsRoute } from '../functions/api/m6/follows.ts'
import { onRequest as profileRoute } from '../functions/api/m6/profiles/[username].ts'
import { onRequest as rankingsRoute } from '../functions/api/m6/rankings.ts'
import { onRequest as searchRoute } from '../functions/api/m6/search.ts'
import { onRequest as syncRoute } from '../functions/api/m6/sync.ts'
import { resetJwksCache } from '../functions/lib/auth.ts'
import { D1CrewRepository } from '../functions/lib/d1Repo.ts'
import { hashUsernameForReservation, resetM6RateLimits, type M6Env } from '../functions/lib/http.ts'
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
  devonId: string
  userToken: string
  rankingsPayloads: string[]
  close: () => void
}

async function mountRealM6Backend(page: Page, baseUrl: string): Promise<LiveM6Harness> {
  resetJwksCache()
  resetM6RateLimits()
  const handle = createSqliteD1()
  const rsaKey = await generateTestRsaKey('e2e-kid-1')
  const origin = new URL(baseUrl).origin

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
    HANDLE_SECRET: 'e2e-handle-secret-minimum-32-chars!!',
  }
  const repo = new D1CrewRepository(handle.d1)
  const now = Date.now()

  // Seed Maya (#1, Public, 3-week streak) and Devon (#2, Private, 1-week streak).
  const maya = await repo.enroll(DEFAULT_TENANT_ID, ISSUER, 'user_maya_01', {
    username: 'maya_lifts',
    usernameHash: await hashUsernameForReservation(DEFAULT_TENANT_ID, 'maya_lifts', env),
    displayName: 'Maya',
    visibility: 'public',
    cloudSyncOptIn: true,
    showWeightsPublic: false,
    plannedDaysPerWeek: 3,
    tzOffsetMin: 0,
  })
  const devon = await repo.enroll(DEFAULT_TENANT_ID, ISSUER, 'user_devon_02', {
    username: 'devon_k',
    usernameHash: await hashUsernameForReservation(DEFAULT_TENANT_ID, 'devon_k', env),
    displayName: 'Devon',
    visibility: 'private',
    cloudSyncOptIn: true,
    showWeightsPublic: false,
    plannedDaysPerWeek: 3,
    tzOffsetMin: 0,
  })

  // Seed routines for Maya & Devon.
  await repo.syncRoutine(
    { tenantId: DEFAULT_TENANT_ID, userId: maya.userId, key: 'maya-routine-01', requestHash: 'mr-1' },
    {
      id: crypto.randomUUID(),
      revision: 1,
      name: 'Upper A',
      slots: [
        { exerciseName: 'Barbell Bench Press', exerciseId: 'barbell_bench_press', targetSets: 4, repMin: 6, repMax: 8 },
        { exerciseName: 'Barbell Row', exerciseId: 'barbell_row', targetSets: 3, repMin: 8, repMax: 10 },
      ],
    },
  )
  await repo.syncRoutine(
    { tenantId: DEFAULT_TENANT_ID, userId: devon.userId, key: 'devon-routine-01', requestHash: 'dr-1' },
    {
      id: crypto.randomUUID(),
      revision: 1,
      name: 'Lower Strength',
      slots: [
        { exerciseName: 'Back Squat', exerciseId: 'barbell_back_squat', targetSets: 4, repMin: 5, repMax: 6 },
      ],
    },
  )

  // Seed 9 consistent workouts for Maya across 3 weeks (with secret weights that must NEVER leak when showWeightsPublic = false).
  const mayaOffsets = [0, 1, 2, 7, 8, 9, 14, 15, 16]
  for (let i = 0; i < mayaOffsets.length; i++) {
    const ts = now - mayaOffsets[i] * DAY_MS - 3600_000
    await repo.sync(
      { tenantId: DEFAULT_TENANT_ID, userId: maya.userId, key: `maya-seed-${i}`, requestHash: `mh-${i}` },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: ts,
        privateJson: '{"secretWeightLb":315}',
        summary: {
          dayIso: new Date(ts).toISOString().slice(0, 10),
          routineName: i % 2 === 0 ? 'Upper A' : 'Lower A',
          durationMin: 48,
          setsCount: 14,
          prCount: i === 0 ? 1 : 0,
          exercises: [
            { name: 'Barbell Bench Press', setsCount: 4, topWeightKg: 100 },
            { name: 'Barbell Row', setsCount: 3, topWeightKg: 85 },
          ],
          weightsKg: [100, 85],
        },
      },
    )
  }

  // Seed 2 workouts for Devon this week.
  for (let i = 0; i < 2; i++) {
    const ts = now - i * DAY_MS - 7200_000
    await repo.sync(
      { tenantId: DEFAULT_TENANT_ID, userId: devon.userId, key: `devon-seed-${i}`, requestHash: `dh-${i}` },
      {
        id: crypto.randomUUID(),
        revision: 1,
        finishedAt: ts,
        privateJson: '{"secretWeightLb":275}',
        summary: {
          dayIso: new Date(ts).toISOString().slice(0, 10),
          routineName: 'Lower Strength',
          durationMin: 52,
          setsCount: 12,
          prCount: 0,
          exercises: [{ name: 'Back Squat', setsCount: 4 }],
        },
      },
    )
  }

  const userToken = await signRs256Jwt(rsaKey, {
    iss: ISSUER,
    sub: 'user_kelvin_e2e',
    exp: Math.floor(now / 1000) + 3600,
    azp: origin,
  })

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
    else if (pathname === '/api/m6/search') res = await searchRoute({ request: webReq, env })
    else if (pathname === '/api/m6/follows') res = await followsRoute({ request: webReq, env })
    else if (pathname === '/api/m6/rankings') res = await rankingsRoute({ request: webReq, env })
    else if (pathname === '/api/m6/feed') res = await feedRoute({ request: webReq, env })
    else if (pathname.startsWith('/api/m6/profiles/')) {
      const handle = decodeURIComponent(pathname.slice('/api/m6/profiles/'.length))
      res = await profileRoute({ request: webReq, env, params: { username: handle } })
    } else {
      res = new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
    }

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
    devonId: devon.userId,
    userToken,
    rankingsPayloads,
    close: () => {
      globalThis.fetch = originalFetch
      resetJwksCache()
      resetM6RateLimits()
      handle.close()
    },
  }
}

test('signed-out / offline lifters make zero online API requests, keep Tab 4 as Log, and see zero social UI', async ({ page }) => {
  const m6Calls: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/m6/') || req.url().includes('clerk')) m6Calls.push(req.url())
  })

  await openApp(page)
  await expect(page.getByRole('button', { name: 'Log', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Feed', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Progress', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible()
  await expect(page.getByTestId('consistency-rankings-card')).toHaveCount(0)

  // Privacy Policy contains the M6a draft Clerk + Cloudflare D1 + @username disclosures.
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('button', { name: 'Set up account & sync' })).toBeVisible()
  await settings.getByRole('link', { name: 'Privacy Policy' }).click()
  const privacy = page.getByRole('dialog', { name: 'Privacy Policy' })
  await expect(privacy.getByText('Cloudflare D1', { exact: false })).toBeVisible()
  await expect(privacy.getByText('Sign-in is handled by Clerk', { exact: false })).toBeVisible()
  await expect(privacy.getByText('New accounts default to Private', { exact: false })).toBeVisible()
  await privacy.getByRole('button', { name: 'Close' }).click()

  expect(m6Calls).toEqual([])
})

test('full M6a @username + Public/Private + Tab 4 Feed lifecycle against real Pages Functions + node:sqlite', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const harness = await mountRealM6Backend(page, baseURL ?? 'http://localhost:4317')

  try {
    await openApp(page)

    // 1. Finish 1 workout locally while signed out (offline-first).
    await finishOneWorkout(page)

    // 2. Open Settings -> Account & sync -> verify Private default + unchecked sync & weights checkboxes.
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByRole('button', { name: 'Set up account & sync' }).click()
    const account = page.getByRole('dialog', { name: 'Account & sync' })
    await expect(account).toBeVisible()

    await expect(account.getByTestId('enroll-vis-private')).toHaveAttribute('aria-pressed', 'true')
    const optIn = account.getByTestId('cloud-sync-optin-checkbox')
    const weightsOpt = account.getByTestId('show-weights-optin-checkbox')
    await expect(optIn).not.toBeChecked()
    await expect(weightsOpt).not.toBeChecked()

    await account.getByTestId('enroll-username-input').fill('kelvin_lifts')
    await account.getByLabel('Display name').fill('Kelvin')
    await optIn.check()
    await account.getByRole('button', { name: 'Sign in (Local preview)' }).click()

    // 3. Founding Member #3 badge + workout synced + ZERO friend/search UI inside AccountSheet.
    await expect(account.getByTestId('account-founding-badge')).toHaveText('Founding #3')
    await expect(account.getByText('@kelvin_lifts', { exact: true })).toBeVisible()
    await expect(account.getByTestId('sync-status-text')).toHaveText('All workouts synced')
    await expect(account.getByRole('button', { name: /Manage friends/i })).toHaveCount(0)

    const kelvinRow = harness.handle.raw
      .prepare('SELECT id, member_number, visibility FROM users WHERE subject = ?')
      .get('user_kelvin_e2e') as { id: string; member_number: number; visibility: string }
    expect(Number(kelvinRow.member_number)).toBe(3)
    expect(kelvinRow.visibility).toBe('private')

    const syncedCount = harness.handle.raw
      .prepare('SELECT COUNT(*) AS n FROM workouts WHERE user_id = ? AND deleted_at IS NULL')
      .get(kelvinRow.id) as { n: number }
    expect(Number(syncedCount.n)).toBe(1)

    await account.getByRole('button', { name: 'Close' }).click()
    await settings.getByRole('button', { name: 'Close' }).click()

    // 4. Progress tab stays strictly personal (zero Crew consistency card on Progress).
    await page.getByRole('button', { name: 'Progress', exact: true }).click()
    await expect(page.getByTestId('consistency-rankings-card')).toHaveCount(0)

    // 5. Tab 4 is now "Feed" (with Crew | My Log). Seed an incoming follow request from Devon to Kelvin.
    await harness.repo.follow(
      { tenantId: DEFAULT_TENANT_ID, userId: harness.devonId, key: 'devon-req-kelvin-01', requestHash: 'drk-1' },
      { action: 'follow', username: 'kelvin_lifts' },
    )

    await page.getByRole('button', { name: 'Feed', exact: true }).click()
    const feed = page.getByTestId('feed-screen')
    await expect(feed).toBeVisible()

    // Approve Devon's incoming request right inside Feed.
    const incomingBox = feed.getByTestId('feed-incoming-requests')
    await expect(incomingBox).toBeVisible()
    await expect(incomingBox).toContainText('@devon_k')
    await incomingBox.getByRole('button', { name: 'Approve' }).click()
    await expect(incomingBox).toHaveCount(0)

    // 6. Decision 2.A Search inside Feed: prefix "may" finds Public @maya_lifts; prefix "dev" hides Private @devon_k!
    const searchInput = feed.getByTestId('feed-username-search')
    await searchInput.fill('dev')
    await expect(feed.getByTestId('feed-search-results')).toContainText('No account matches @dev')

    // Exact handle "devon_k" reveals Private minimal stub (ZERO display name or Founding badge!).
    await searchInput.fill('devon_k')
    const devonResult = feed.getByTestId('search-result-devon_k')
    await expect(devonResult).toBeVisible()
    await expect(devonResult).toContainText('Private account')
    await expect(devonResult).not.toContainText('Founding')

    // Tap @devon_k -> opens locked Private ProfileSheet -> Request to follow.
    await devonResult.getByRole('button', { name: /@devon_k/ }).click()
    const devonSheet = page.getByRole('dialog', { name: '@devon_k' })
    await expect(devonSheet.getByTestId('profile-locked-private')).toBeVisible()
    await devonSheet.getByRole('button', { name: 'Request to follow' }).click()
    await expect(devonSheet.getByRole('button', { name: /Requested/ })).toBeVisible()
    await devonSheet.getByRole('button', { name: 'Close' }).click()

    // Devon approves Kelvin's follow request server-side!
    const pendingEdge = harness.handle.raw
      .prepare("SELECT id FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'pending'")
      .get(kelvinRow.id, harness.devonId) as { id: string }
    await harness.repo.follow(
      { tenantId: DEFAULT_TENANT_ID, userId: harness.devonId, key: 'devon-approve-kelvin', requestHash: 'dak-1' },
      { action: 'approve', edgeId: pendingEdge.id },
    )

    // Prefix search "may" finds Public @maya_lifts -> open her profile -> see routine & workouts -> Follow!
    await searchInput.fill('may')
    const mayaResult = feed.getByTestId('search-result-maya_lifts')
    await expect(mayaResult).toBeVisible()
    await expect(mayaResult).toContainText('Maya')
    await expect(mayaResult).toContainText('Founding #1')
    await mayaResult.getByRole('button', { name: /Maya/ }).click()

    const mayaSheet = page.getByRole('dialog', { name: '@maya_lifts' })
    await expect(mayaSheet.getByTestId('profile-shared')).toBeVisible()
    await expect(mayaSheet.getByTestId('profile-routines')).toContainText('Barbell Bench Press')
    await expect(mayaSheet.getByTestId('profile-recent-workouts')).toContainText('Upper A')
    await expect(mayaSheet).not.toContainText('315') // secret weights never exposed
    await mayaSheet.getByRole('button', { name: 'Follow', exact: true }).click()
    await expect(mayaSheet.getByRole('button', { name: 'Following', exact: true })).toBeVisible()
    await mayaSheet.getByRole('button', { name: 'Close' }).click()

    // Clear search and verify Crew Consistency Rankings (3.A) + Recent Crew Workouts inside Feed!
    await feed.getByRole('button', { name: 'Clear search' }).click()
    const rankings = feed.getByTestId('consistency-rankings-card')
    await expect(rankings).toBeVisible()
    await expect(rankings.getByTestId('ranking-row-1')).toContainText('Maya')
    await expect(rankings.getByTestId('ranking-row-1')).toContainText('Founding #1')
    await expect(rankings).toContainText('Devon')
    await expect(rankings).toContainText('Mutual')
    await expect(rankings).toContainText('Kelvin')
    await rankings.getByRole('button', { name: 'Adherence' }).click()
    await rankings.getByRole('button', { name: '28 days' }).click()
    expect(harness.rankingsPayloads.join('')).not.toContain('secretWeightLb')

    const recentCrew = feed.getByTestId('feed-recent-workouts')
    await expect(recentCrew).toContainText('Lower Strength')
    await expect(recentCrew).toContainText('Upper A')

    // 7. Multi-device pull: Device B pushes a workout -> Sync now -> switch Feed to "My Log" -> visible!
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

    // Test Private -> Public -> Private toggle confirmation (1.A audience_epoch increment!).
    await account.getByTestId('account-vis-public').click()
    await expect(account.getByTestId('visibility-confirm-box')).toBeVisible()
    await account.getByRole('button', { name: 'Confirm Public' }).click()
    await expect(account.getByRole('status')).toContainText('Account is now Public')

    await account.getByTestId('account-vis-private').click()
    await account.getByRole('button', { name: 'Confirm Private' }).click()
    await expect(account.getByRole('status')).toContainText('Account is now Private')
    const afterToggle = harness.handle.raw
      .prepare('SELECT visibility, audience_epoch FROM users WHERE id = ?')
      .get(kelvinRow.id) as { visibility: string; audience_epoch: number }
    expect(afterToggle.visibility).toBe('private')
    expect(Number(afterToggle.audience_epoch)).toBe(2)

    await account.getByRole('button', { name: 'Close' }).click()
    await settings.getByRole('button', { name: 'Close' }).click()

    // Switch Feed -> My Log and confirm Device B workout synced cleanly!
    await page.getByRole('button', { name: 'Feed', exact: true }).click()
    await page.getByRole('button', { name: 'My Log', exact: true }).click()
    await expect(page.getByText('Device B Legs')).toBeVisible()

    // 8. Delete account & cloud data -> purges SQLite rows, quarantines handle, preserves local Log, Tab 4 returns to "Log".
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

    await expect(page.getByRole('button', { name: 'Log', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Feed', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Log', exact: true }).click()
    await expect(page.getByText('Device B Legs')).toBeVisible()
  } finally {
    harness.close()
  }
})
