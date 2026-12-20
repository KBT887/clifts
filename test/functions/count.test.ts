import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  onRequest,
  onRequestOptions,
  onRequestPost,
  resetCountState,
  utcPeriodKeys,
  type D1Database,
  type D1PreparedStatement,
  type Env,
} from '../../functions/api/count'

const SITE_ORIGIN = 'https://clifts.ghostaistudio.dev'
const LANDING_ORIGIN = 'https://get.clifts.ghostaistudio.dev'

interface RecordedStatement {
  query: string
  params: unknown[]
}

function makeFakeDb(options?: { fail?: boolean }): { db: D1Database; batches: RecordedStatement[][] } {
  const batches: RecordedStatement[][] = []
  const db: D1Database = {
    prepare(query: string): D1PreparedStatement {
      return {
        bind(...params: unknown[]): D1PreparedStatement {
          return { query, params } as unknown as D1PreparedStatement
        },
      }
    },
    async batch(statements: D1PreparedStatement[]) {
      if (options?.fail) throw new Error('D1 unavailable')
      batches.push(statements as unknown as RecordedStatement[])
      return statements.map(() => ({ success: true }))
    },
  }
  return { db, batches }
}

function makeEnv(db?: D1Database): Env {
  return {
    SITE_ORIGIN,
    LANDING_ORIGIN,
    ...(db ? { METRICS_DB: db } : {}),
  }
}

const VALID_APP = {
  surface: 'app',
  platform: 'pwa',
  newInstall: true,
  day: true,
  week: true,
  month: true,
}

function makePost(
  body: unknown = VALID_APP,
  headers?: Record<string, string>,
  url = `${SITE_ORIGIN}/api/count`,
): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      Origin: SITE_ORIGIN,
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.10',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function expectSecurityHeaders(res: Response): void {
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
  expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=63072000')
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(res.headers.get('Permissions-Policy')).toContain('camera=()')
}

describe('utcPeriodKeys', () => {
  it('computes UTC day, month, hour, and ISO 8601 week keys across year boundaries', () => {
    expect(utcPeriodKeys(Date.UTC(2025, 0, 1, 9, 30))).toEqual({
      day: '2025-01-01',
      week: '2025-W01',
      month: '2025-01',
      hour: '2025-01-01T09',
    })
    // 2027-01-01 is Friday -> ISO Thursday is 2026-12-31 (week 53 of 2026).
    expect(utcPeriodKeys(Date.UTC(2027, 0, 1, 0, 5))).toEqual({
      day: '2027-01-01',
      week: '2026-W53',
      month: '2027-01',
      hour: '2027-01-01T00',
    })
    // 2024-12-30 is Monday -> ISO Thursday is 2025-01-02 (week 1 of 2025).
    expect(utcPeriodKeys(Date.UTC(2024, 11, 30, 23, 59))).toEqual({
      day: '2024-12-30',
      week: '2025-W01',
      month: '2024-12',
      hour: '2024-12-30T23',
    })
  })
})

describe('POST /api/count', () => {
  beforeEach(() => {
    resetCountState()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T04:15:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    resetCountState()
  })

  it('batches parameterized upserts for a first-time PWA install', async () => {
    const { db, batches } = makeFakeDb()
    const res = await onRequestPost({ request: makePost(VALID_APP), env: makeEnv(db) })
    expect(res.status).toBe(204)
    expectSecurityHeaders(res)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN)
    expect(res.headers.get('Vary')).toBe('Origin')

    expect(batches).toHaveLength(1)
    expect(batches[0].map((s) => s.params)).toEqual([
      ['app', 'total', 'all', 1, 0, 0, 0],
      ['app', 'new_day', '2026-12-20', 1, 0, 0, 0],
      ['app', 'day', '2026-12-20', 1, 0, 0, 0],
      ['app', 'hour', '2026-12-20T04', 1, 0, 0, 0],
      ['app', 'week', '2026-W51', 1, 0, 0, 0],
      ['app', 'month', '2026-12', 1, 0, 0, 0],
    ])
    for (const stmt of batches[0]) {
      expect(stmt.query).toContain('INSERT INTO usage_counters')
      expect(stmt.query).toContain('ON CONFLICT(surface, period_type, period_key) DO UPDATE SET')
    }
  })

  it('records browser, native ios/android, and landing payloads with correct platform columns', async () => {
    const { db, batches } = makeFakeDb()
    const env = makeEnv(db)

    const rBrowser = await onRequestPost({
      request: makePost({ surface: 'app', platform: 'browser', newInstall: false, day: true, week: false, month: false }),
      env,
    })
    expect(rBrowser.status).toBe(204)

    const rIos = await onRequestPost({
      request: makePost(
        { surface: 'app', platform: 'ios', newInstall: false, day: false, week: true, month: false },
        { Origin: 'capacitor://localhost' },
      ),
      env,
    })
    expect(rIos.status).toBe(204)
    expect(rIos.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost')

    const rAndroid = await onRequestPost({
      request: makePost(
        { surface: 'app', platform: 'android', newInstall: false, day: false, week: false, month: true },
        { Origin: 'https://localhost' },
      ),
      env,
    })
    expect(rAndroid.status).toBe(204)

    const rLanding = await onRequestPost({
      request: makePost(
        { surface: 'landing', platform: 'browser', newInstall: true, day: true, week: false, month: false },
        { Origin: LANDING_ORIGIN },
      ),
      env,
    })
    expect(rLanding.status).toBe(204)
    expect(rLanding.headers.get('Access-Control-Allow-Origin')).toBe(LANDING_ORIGIN)

    expect(batches[0].map((s) => s.params)).toEqual([
      ['app', 'day', '2026-12-20', 0, 1, 0, 0],
      ['app', 'hour', '2026-12-20T04', 0, 1, 0, 0],
    ])
    expect(batches[1].map((s) => s.params)).toEqual([['app', 'week', '2026-W51', 0, 0, 1, 0]])
    expect(batches[2].map((s) => s.params)).toEqual([['app', 'month', '2026-12', 0, 0, 0, 1]])
    expect(batches[3].map((s) => s.params)).toEqual([
      ['landing', 'total', 'all', 0, 1, 0, 0],
      ['landing', 'new_day', '2026-12-20', 0, 1, 0, 0],
      ['landing', 'day', '2026-12-20', 0, 1, 0, 0],
      ['landing', 'hour', '2026-12-20T04', 0, 1, 0, 0],
    ])
  })

  it('handles OPTIONS preflight for allowed and disallowed origins and rejects GET with 405', async () => {
    const { db } = makeFakeDb()
    const env = makeEnv(db)

    const okPreflight = onRequestOptions({
      request: new Request(`${SITE_ORIGIN}/api/count`, { method: 'OPTIONS', headers: { Origin: LANDING_ORIGIN } }),
      env,
    })
    expect(okPreflight.status).toBe(204)
    expectSecurityHeaders(okPreflight)
    expect(okPreflight.headers.get('Access-Control-Allow-Origin')).toBe(LANDING_ORIGIN)
    expect(okPreflight.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(okPreflight.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type')
    expect(okPreflight.headers.get('Vary')).toBe('Origin')

    const badPreflight = onRequestOptions({
      request: new Request(`${SITE_ORIGIN}/api/count`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }),
      env,
    })
    expect(badPreflight.status).toBe(403)
    expect(badPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const getRes = await onRequest({
      request: new Request(`${SITE_ORIGIN}/api/count`, { method: 'GET', headers: { Origin: SITE_ORIGIN } }),
      env,
    })
    expect(getRes.status).toBe(405)
    expect(getRes.headers.get('Allow')).toBe('POST, OPTIONS')
    expectSecurityHeaders(getRes)
  })

  it('rejects bad origins, mismatched surface/origin combos, and unlisted hosts with 403', async () => {
    const { db, batches } = makeFakeDb()
    const env = makeEnv(db)

    const noOrigin = new Request(`${SITE_ORIGIN}/api/count`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify(VALID_APP),
    })
    expect((await onRequestPost({ request: noOrigin, env })).status).toBe(403)
    expect((await onRequestPost({ request: makePost(VALID_APP, { Origin: 'https://evil.example' }), env })).status).toBe(403)
    expect((await onRequestPost({ request: makePost(VALID_APP, {}, 'https://preview-123.clifts.pages.dev/api/count'), env })).status).toBe(403)
    expect((await onRequestPost({ request: makePost(VALID_APP, { Origin: LANDING_ORIGIN }), env })).status).toBe(403)
    expect(
      (
        await onRequestPost({
          request: makePost({ surface: 'landing', platform: 'browser', newInstall: false, day: true, week: false, month: false }, { Origin: SITE_ORIGIN }),
          env,
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await onRequestPost({
          request: makePost({ surface: 'app', platform: 'ios', newInstall: false, day: true, week: false, month: false }, { Origin: SITE_ORIGIN }),
          env,
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await onRequestPost({
          request: makePost({ surface: 'app', platform: 'pwa', newInstall: false, day: true, week: false, month: false }, { Origin: 'capacitor://localhost' }),
          env,
        })
      ).status,
    ).toBe(403)
    expect((await onRequestPost({ request: makePost(VALID_APP, { 'CF-Connecting-IP': '' }), env })).status).toBe(403)
    expect(batches).toHaveLength(0)
  })

  it('rejects malformed, oversized, unknown-key, invalid-combo, and all-false payloads with 400', async () => {
    const { db, batches } = makeFakeDb()
    const env = makeEnv(db)

    expect((await onRequestPost({ request: makePost(VALID_APP, { 'Content-Type': 'text/plain' }), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost('{' + ' '.repeat(600) + '}'), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost('not-json'), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost({ ...VALID_APP, extra: 1 }), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost({ surface: 'app', platform: 'pwa', newInstall: false, day: false, week: false, month: false }), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost({ ...VALID_APP, surface: 'landing', platform: 'pwa' }), env })).status).toBe(400)
    expect((await onRequestPost({ request: makePost({ ...VALID_APP, day: 'yes' }), env })).status).toBe(400)
    expect(batches).toHaveLength(0)
  })

  it('accepts application/json with charset parameter', async () => {
    const { db } = makeFakeDb()
    const res = await onRequestPost({
      request: makePost(VALID_APP, { 'Content-Type': 'application/json; charset=utf-8' }),
      env: makeEnv(db),
    })
    expect(res.status).toBe(204)
  })

  it('rate-limits a single IP past 30 requests in 10 minutes with 429 and Retry-After', async () => {
    const { db, batches } = makeFakeDb()
    const env = makeEnv(db)

    for (let i = 0; i < 30; i += 1) {
      const r = await onRequestPost({ request: makePost(VALID_APP), env })
      expect(r.status).toBe(204)
    }
    const blocked = await onRequestPost({ request: makePost(VALID_APP), env })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0)
    expectSecurityHeaders(blocked)
    expect(batches).toHaveLength(30)

    // Another IP is unaffected.
    const otherIp = await onRequestPost({ request: makePost(VALID_APP, { 'CF-Connecting-IP': '198.51.100.7' }), env })
    expect(otherIp.status).toBe(204)
  })

  it('returns 503 when METRICS_DB is missing or throws', async () => {
    const missing = await onRequestPost({ request: makePost(VALID_APP), env: makeEnv(undefined) })
    expect(missing.status).toBe(503)
    expectSecurityHeaders(missing)

    const { db } = makeFakeDb({ fail: true })
    const failed = await onRequestPost({ request: makePost(VALID_APP), env: makeEnv(db) })
    expect(failed.status).toBe(503)
    expect(failed.headers.get('Retry-After')).toBe('60')
    expectSecurityHeaders(failed)
  })
})
