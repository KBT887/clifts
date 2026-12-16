import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isAllowedPushEndpoint,
  onRequest,
  onRequestGet,
  onRequestPost,
  type Env,
} from '../../functions/api/rest-push'
import { SECURITY_HEADERS } from '../../functions/_shared/headers'

const ORIGIN = 'https://clifts.example'
const VAPID_PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'

const VALID_P256DH = 'B'.repeat(87)
const VALID_AUTH = 'A'.repeat(22)

const APPLE_ENDPOINT = 'https://web.push.apple.com/Qabc1234567890'
const APPLE_SUBDOMAIN_ENDPOINT = 'https://us-east.push.apple.com/3/device/abc123'
const FCM_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/eXampleToken123'
const MOZILLA_ENDPOINT = 'https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB'
const WINDOWS_ENDPOINT = 'https://wns2-bl2p.notify.windows.com/?token=AwYAAAB'

interface MockDO {
  idFromName: ReturnType<typeof vi.fn>
  get: ReturnType<typeof vi.fn>
  stubFetch: ReturnType<typeof vi.fn>
}

function makeEnv(
  overrides: Partial<Env> = {},
  doFetchImpl?: (input: string, init?: RequestInit) => Promise<Response>,
): Env & { mockDO: MockDO } {
  const stubFetch = vi.fn(
    doFetchImpl ?? (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
  )
  const idFromName = vi.fn((name: string) => ({ name }))
  const get = vi.fn((_id: unknown) => ({ fetch: stubFetch }))

  const env: Env = {
    SITE_ORIGIN: ORIGIN,
    VAPID_PUBLIC_KEY,
    REST_PUSH_DO: { idFromName, get },
    ...overrides,
  }
  return { ...env, mockDO: { idFromName, get, stubFetch } }
}

function makeReq(
  body: unknown,
  opts: {
    method?: string
    origin?: string | null
    contentType?: string | null
    secFetchSite?: string | null
  } = {},
): Request {
  const method = opts.method ?? 'POST'
  const headers = new Headers()
  const origin = opts.origin === undefined ? ORIGIN : opts.origin
  if (origin !== null) headers.set('Origin', origin)
  const contentType = opts.contentType === undefined ? 'application/json' : opts.contentType
  if (contentType !== null) headers.set('Content-Type', contentType)
  if (opts.secFetchSite) headers.set('Sec-Fetch-Site', opts.secFetchSite)

  return new Request(`${ORIGIN}/api/rest-push`, {
    method,
    headers,
    body:
      method === 'POST' && body !== undefined
        ? typeof body === 'string'
          ? body
          : JSON.stringify(body)
        : undefined,
  })
}

function validScheduleBody(overrides: Record<string, unknown> = {}) {
  return {
    action: 'schedule',
    subscription: {
      endpoint: APPLE_ENDPOINT,
      keys: {
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
    },
    delaySeconds: 90,
    title: 'Rest done',
    body: 'Set 3 · Bench Press',
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/rest-push', () => {
  it('returns enabled=true with publicKey and security/no-store headers when configured', async () => {
    const env = makeEnv()
    const res = onRequestGet({ env })
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
      expect(res.headers.get(k)).toBe(v)
    }
    expect(await res.json()).toEqual({ enabled: true, publicKey: VAPID_PUBLIC_KEY })
  })

  it('returns enabled=false with publicKey=null when VAPID_PUBLIC_KEY or REST_PUSH_DO is missing', async () => {
    const noKey = onRequestGet({ env: makeEnv({ VAPID_PUBLIC_KEY: undefined }) })
    expect(noKey.status).toBe(200)
    expect(await noKey.json()).toEqual({ enabled: false, publicKey: null })

    const noDo = onRequestGet({ env: makeEnv({ REST_PUSH_DO: undefined }) })
    expect(noDo.status).toBe(200)
    expect(await noDo.json()).toEqual({ enabled: false, publicKey: null })

    const emptyEnv = onRequestGet({ env: {} })
    expect(emptyEnv.status).toBe(200)
    expect(await emptyEnv.json()).toEqual({ enabled: false, publicKey: null })
  })

  it('routes GET through onRequest', async () => {
    const env = makeEnv()
    const res = await onRequest({ request: makeReq(undefined, { method: 'GET' }), env })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ enabled: true, publicKey: VAPID_PUBLIC_KEY })
  })
})

describe('onRequest method handling', () => {
  it.each(['PUT', 'DELETE', 'PATCH', 'OPTIONS'])('rejects %s with 405 and Allow: GET, POST', async (method) => {
    const env = makeEnv()
    const res = await onRequest({ request: makeReq(undefined, { method }), env })
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, POST')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })
})

describe('POST /api/rest-push guards', () => {
  it('returns 503 when SITE_ORIGIN, VAPID_PUBLIC_KEY, or REST_PUSH_DO is missing', async () => {
    for (const overrides of [
      { SITE_ORIGIN: undefined },
      { VAPID_PUBLIC_KEY: undefined },
      { REST_PUSH_DO: undefined },
    ]) {
      const env = makeEnv(overrides)
      const res = await onRequestPost({ request: makeReq(validScheduleBody()), env })
      expect(res.status).toBe(503)
      expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
    }
  })

  it('returns 403 when Origin is missing, mismatched, or Sec-Fetch-Site is cross-site', async () => {
    const env = makeEnv()

    const missingOrigin = await onRequestPost({
      request: makeReq(validScheduleBody(), { origin: null }),
      env,
    })
    expect(missingOrigin.status).toBe(403)

    const wrongOrigin = await onRequestPost({
      request: makeReq(validScheduleBody(), { origin: 'https://evil.example' }),
      env,
    })
    expect(wrongOrigin.status).toBe(403)

    const crossSite = await onRequestPost({
      request: makeReq(validScheduleBody(), { secFetchSite: 'cross-site' }),
      env,
    })
    expect(crossSite.status).toBe(403)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it('returns 415 when Content-Type is missing or not application/json', async () => {
    const env = makeEnv()
    const textPlain = await onRequestPost({
      request: makeReq(validScheduleBody(), { contentType: 'text/plain' }),
      env,
    })
    expect(textPlain.status).toBe(415)

    const missingCt = await onRequestPost({
      request: makeReq(validScheduleBody(), { contentType: null }),
      env,
    })
    expect(missingCt.status).toBe(415)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it('returns 413 when body exceeds 2048 bytes', async () => {
    const env = makeEnv()
    const oversized = JSON.stringify({
      ...validScheduleBody(),
      padding: 'x'.repeat(2100),
    })
    const res = await onRequestPost({ request: makeReq(oversized), env })
    expect(res.status).toBe(413)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it('returns 400 on malformed JSON, non-object JSON, or unknown action', async () => {
    const env = makeEnv()
    expect((await onRequestPost({ request: makeReq('{"action":'), env })).status).toBe(400)
    expect((await onRequestPost({ request: makeReq('[1,2,3]'), env })).status).toBe(400)
    expect(
      (await onRequestPost({ request: makeReq(validScheduleBody({ action: 'ping' })), env })).status,
    ).toBe(400)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })
})

describe('POST /api/rest-push SSRF & payload validation', () => {
  it.each([
    ['http scheme', 'http://web.push.apple.com/Qabc'],
    ['loopback IP', 'https://127.0.0.1/push'],
    ['evil domain', 'https://evil.com/push'],
    ['subdomain spoof suffix', 'https://web.push.apple.com.evil.com/push'],
    ['bare wildcard parent', 'https://push.apple.com/push'],
    ['partial label spoof', 'https://evil-push.apple.com/push'],
    ['embedded credentials', 'https://user:pass@web.push.apple.com/push'],
    ['non-default port', 'https://web.push.apple.com:8443/push'],
    ['not a URL', 'not-a-url'],
  ])('rejects SSRF/invalid endpoint (%s) with 400', async (_label, endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false)
    const env = makeEnv()
    const body = validScheduleBody({
      subscription: { endpoint, keys: { p256dh: VALID_P256DH, auth: VALID_AUTH } },
    })
    const res = await onRequestPost({ request: makeReq(body), env })
    expect(res.status).toBe(400)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it.each([
    ['0', 0],
    ['negative', -5],
    ['901', 901],
    ['string', '60'],
    ['null', null],
  ])('rejects invalid delaySeconds (%s) with 400', async (_label, delaySeconds) => {
    const env = makeEnv()
    const res = await onRequestPost({
      request: makeReq(validScheduleBody({ delaySeconds })),
      env,
    })
    expect(res.status).toBe(400)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it('rejects NaN delaySeconds (serialized as null in JSON) with 400', async () => {
    const env = makeEnv()
    const res = await onRequestPost({
      request: makeReq(validScheduleBody({ delaySeconds: Number.NaN })),
      env,
    })
    expect(res.status).toBe(400)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })

  it.each([
    ['missing keys object', { endpoint: APPLE_ENDPOINT }],
    ['missing p256dh', { endpoint: APPLE_ENDPOINT, keys: { auth: VALID_AUTH } }],
    ['short p256dh', { endpoint: APPLE_ENDPOINT, keys: { p256dh: 'B'.repeat(79), auth: VALID_AUTH } }],
    ['long p256dh', { endpoint: APPLE_ENDPOINT, keys: { p256dh: 'B'.repeat(101), auth: VALID_AUTH } }],
    ['non-base64url p256dh', { endpoint: APPLE_ENDPOINT, keys: { p256dh: `${'B'.repeat(86)}+`, auth: VALID_AUTH } }],
    ['missing auth', { endpoint: APPLE_ENDPOINT, keys: { p256dh: VALID_P256DH } }],
    ['short auth', { endpoint: APPLE_ENDPOINT, keys: { p256dh: VALID_P256DH, auth: 'A'.repeat(15) } }],
    ['long auth', { endpoint: APPLE_ENDPOINT, keys: { p256dh: VALID_P256DH, auth: 'A'.repeat(33) } }],
    ['non-base64url auth', { endpoint: APPLE_ENDPOINT, keys: { p256dh: VALID_P256DH, auth: `${'A'.repeat(21)}/` } }],
  ])('rejects invalid subscription keys (%s) with 400', async (_label, subscription) => {
    const env = makeEnv()
    const res = await onRequestPost({
      request: makeReq(validScheduleBody({ subscription })),
      env,
    })
    expect(res.status).toBe(400)
    expect(env.mockDO.stubFetch).not.toHaveBeenCalled()
  })
})

describe('POST /api/rest-push schedule & cancel forwarding', () => {
  it.each([
    ['Apple web.push', APPLE_ENDPOINT],
    ['Apple wildcard subdomain', APPLE_SUBDOMAIN_ENDPOINT],
    ['FCM', FCM_ENDPOINT],
    ['Mozilla', MOZILLA_ENDPOINT],
    ['Windows WNS', WINDOWS_ENDPOINT],
  ])('forwards valid %s schedule to mock DO with sanitized fields and returns 202', async (_provider, endpoint) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = Date.parse('2026-12-16T12:00:00Z')
    vi.setSystemTime(now)

    const env = makeEnv()
    const dirtyTitle = `  \u0000\u0007${'T'.repeat(75)}\n  `
    const dirtyBody = `  \u001fSet 4\r\n${'B'.repeat(160)}  `
    const res = await onRequestPost({
      request: makeReq(
        validScheduleBody({
          subscription: { endpoint, keys: { p256dh: VALID_P256DH, auth: VALID_AUTH } },
          delaySeconds: 120,
          title: dirtyTitle,
          body: dirtyBody,
        }),
        { contentType: 'application/json; charset=utf-8' },
      ),
      env,
    })

    const expectedFireAt = now + 120_000
    expect(res.status).toBe(202)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await res.json()).toEqual({ ok: true, fireAtMs: expectedFireAt })

    expect(env.mockDO.idFromName).toHaveBeenCalledTimes(1)
    const hashedId = env.mockDO.idFromName.mock.calls[0][0] as string
    expect(hashedId).toMatch(/^[0-9a-f]{64}$/)
    expect(hashedId).not.toContain(endpoint)

    expect(env.mockDO.stubFetch).toHaveBeenCalledTimes(1)
    const [doUrl, doInit] = env.mockDO.stubFetch.mock.calls[0] as [string, RequestInit]
    expect(doUrl).toBe('https://do/schedule')
    expect(doInit.method).toBe('POST')
    const forwarded = JSON.parse(doInit.body as string)
    expect(forwarded).toEqual({
      subscription: {
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      },
      title: 'T'.repeat(60),
      body: `Set 4${'B'.repeat(135)}`,
      tag: 'clifts-rest',
      url: '/',
      fireAtMs: expectedFireAt,
    })
  })

  it('clamps delaySeconds between 1 and 4 up to 5 seconds and applies default title/body', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = Date.parse('2026-12-16T12:00:00Z')
    vi.setSystemTime(now)

    const env = makeEnv()
    const res = await onRequestPost({
      request: makeReq({
        action: 'schedule',
        subscription: {
          endpoint: FCM_ENDPOINT,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
        delaySeconds: 2,
        title: '\u0000   ',
        body: '',
      }),
      env,
    })

    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ ok: true, fireAtMs: now + 5000 })
    const [, doInit] = env.mockDO.stubFetch.mock.calls[0] as [string, RequestInit]
    const forwarded = JSON.parse(doInit.body as string)
    expect(forwarded.title).toBe('Rest done')
    expect(forwarded.body).toBe('Time for your next set.')
    expect(forwarded.fireAtMs).toBe(now + 5000)
  })

  it('forwards valid cancel to mock DO and returns 200 without requiring subscription keys', async () => {
    const env = makeEnv()
    const res = await onRequestPost({
      request: makeReq({
        action: 'cancel',
        subscription: { endpoint: APPLE_ENDPOINT },
      }),
      env,
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(env.mockDO.idFromName).toHaveBeenCalledTimes(1)
    expect(env.mockDO.idFromName.mock.calls[0][0]).toMatch(/^[0-9a-f]{64}$/)
    expect(env.mockDO.stubFetch).toHaveBeenCalledWith('https://do/cancel', { method: 'POST' })
  })

  it('returns 502 when the Durable Object stub fails', async () => {
    const env = makeEnv({}, async () => new Response('err', { status: 500 }))
    const res = await onRequestPost({ request: makeReq(validScheduleBody()), env })
    expect(res.status).toBe(502)
  })
})
