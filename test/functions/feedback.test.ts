import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequest, onRequestPost, resetRelayState, threadTitle, webhookContent, type Env } from '../../functions/api/feedback'

const ORIGIN = 'https://clifts.example'

function makeEnv(overrides: Partial<Env> = {}): Env & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    FEEDBACK_WEBHOOK_URL: 'https://hooks.example/webhook',
    IP_SALT: 'test-salt',
    SITE_ORIGIN: ORIGIN,
    FEEDBACK_KV: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => void store.set(k, v),
    },
    ...overrides,
  }
}

function req(body: unknown, { origin = ORIGIN, ip = '203.0.113.7', type = 'application/json', method = 'POST' } = {}) {
  return new Request('https://clifts.example/api/feedback', {
    method,
    headers: { Origin: origin, 'Content-Type': type, 'CF-Connecting-IP': ip },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  })
}

const valid = { category: 'bug', message: 'The rest timer did not ring.', appVersion: '0.5.0', website: '' }

function stubFetch(status = 204) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status }))
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => {
  resetRelayState()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('POST /api/feedback', () => {
  it('forwards a valid message once, with mentions disabled and no IP', async () => {
    const fetch = stubFetch()
    const env = makeEnv()
    const res = await onRequestPost({ request: req(valid), env })
    expect(res.status).toBe(204)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(env.FEEDBACK_WEBHOOK_URL)
    const sent = JSON.parse(init.body as string)
    expect(sent.allowed_mentions).toEqual({ parse: [] })
    expect(sent.content).toContain('The rest timer did not ring.')
    expect(sent.content).toContain('bug')
    // The webhook posts into a Discord forum channel, which needs a post title.
    expect(sent.thread_name).toBe('Bug: The rest timer did not ring.')
    // No username override: posts carry the name set on the webhook in Discord (Casper).
    expect(sent).not.toHaveProperty('username')
    expect(init.body).not.toContain('203.0.113.7')
    // The KV key is a hash, never the raw IP.
    expect([...env.store.keys()].join()).not.toContain('203.0.113.7')
  })

  it('rejects a foreign or missing Origin with 403', async () => {
    const fetch = stubFetch()
    expect((await onRequestPost({ request: req(valid, { origin: 'https://evil.example' }), env: makeEnv() })).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['bad category', { ...valid, category: 'spam' }],
    ['short message', { ...valid, message: 'too short' }],
    ['blank padded message', { ...valid, message: '          x' }],
    ['long message', { ...valid, message: 'x'.repeat(1501) }],
    ['non-string message', { ...valid, message: 12345678901 }],
    ['long appVersion', { ...valid, appVersion: '1'.repeat(41) }],
    ['odd appVersion', { ...valid, appVersion: '1.0 @everyone' }],
    ['array body', [valid]],
    ['bad JSON', '{"category":'],
    ['oversize body', { ...valid, padding: 'x'.repeat(5000) }],
  ])('rejects %s with 400', async (_name, body) => {
    const fetch = stubFetch()
    expect((await onRequestPost({ request: req(body), env: makeEnv() })).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects a non-JSON content type with 400', async () => {
    stubFetch()
    expect((await onRequestPost({ request: req(valid, { type: 'text/plain' }), env: makeEnv() })).status).toBe(400)
  })

  it('accepts a missing appVersion', async () => {
    stubFetch()
    expect((await onRequestPost({ request: req({ category: 'feature', message: 'Please add supersets.' }), env: makeEnv() })).status).toBe(204)
  })

  it('pretends success on a filled honeypot and forwards nothing', async () => {
    const fetch = stubFetch()
    const env = makeEnv()
    expect((await onRequestPost({ request: req({ ...valid, website: 'http://spam.example' }), env })).status).toBe(204)
    expect(fetch).not.toHaveBeenCalled()
    expect(env.store.size).toBe(0)
  })

  it('allows 3 per 10 minutes per IP, then 429 with Retry-After; other IPs are unaffected; the window reopens', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-12-11T12:00:00Z')
    vi.setSystemTime(start)
    const fetch = stubFetch()
    const env = makeEnv()
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(start + i * 2000)
      expect((await onRequestPost({ request: req({ ...valid, message: `${valid.message} #${i}` }), env })).status).toBe(204)
    }
    vi.setSystemTime(start + 6000)
    const blocked = await onRequestPost({ request: req({ ...valid, message: `${valid.message} #4` }), env })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBe(594)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect((await onRequestPost({ request: req(valid, { ip: '198.51.100.1' }), env })).status).toBe(204)
    vi.setSystemTime(Date.parse('2026-12-11T12:10:01Z'))
    expect((await onRequestPost({ request: req({ ...valid, message: `${valid.message} #5` }), env })).status).toBe(204)
  })

  it('deduplicates identical confirmed deliveries within 30 s without extra KV writes or webhook posts', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const fetch = stubFetch()
    const put = vi.fn(async () => {})
    const env = makeEnv({ FEEDBACK_KV: { get: async () => null, put } })
    expect((await onRequestPost({ request: req(valid), env })).status).toBe(204)
    expect((await onRequestPost({ request: req(valid), env })).status).toBe(204)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('rejects concurrent / rapid per-key bursts with 429 without extra KV writes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const fetch = stubFetch()
    const put = vi.fn(async () => {})
    const env = makeEnv({ FEEDBACK_KV: { get: async () => null, put } })
    expect((await onRequestPost({ request: req({ ...valid, message: 'First distinct feedback item.' }), env })).status).toBe(204)
    const burst = await onRequestPost({ request: req({ ...valid, message: 'Second distinct feedback item.' }), env })
    expect(burst.status).toBe(429)
    expect(Number(burst.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('fails closed with 503 and zero webhook calls when KV get or put throws (e.g. free-tier exhaustion)', async () => {
    const fetch = stubFetch()
    const envGetFail = makeEnv({
      FEEDBACK_KV: {
        get: async () => {
          throw new Error('KV read error')
        },
        put: async () => {},
      },
    })
    const resGet = await onRequestPost({ request: req(valid), env: envGetFail })
    expect(resGet.status).toBe(503)
    expect(resGet.headers.get('Retry-After')).toBe('60')

    resetRelayState()
    const envPutFail = makeEnv({
      FEEDBACK_KV: {
        get: async () => null,
        put: async () => {
          throw new Error('KV put limit exceeded')
        },
      },
    })
    const resPut = await onRequestPost({ request: req(valid), env: envPutFail })
    expect(resPut.status).toBe(503)
    expect(resPut.headers.get('Retry-After')).toBe('60')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('propagates Discord 429 Retry-After and arms isolate cooldown before hitting KV on the next request', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-12-11T12:00:00Z')
    vi.setSystemTime(start)
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ retry_after: 12.4 }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '10' },
        }),
    )
    vi.stubGlobal('fetch', fetch)
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const env = makeEnv({ FEEDBACK_KV: { get, put } })

    const first = await onRequestPost({ request: req(valid), env })
    expect(first.status).toBe(429)
    expect(first.headers.get('Retry-After')).toBe('13')
    expect(first.headers.get('Cache-Control')).toBe('no-store')

    // Subsequent caller on a different IP hits isolate cooldown immediately (0 KV reads/writes, 0 upstream fetch).
    vi.setSystemTime(start + 2000)
    const cooled = await onRequestPost({ request: req({ ...valid, message: 'Another user feedback text.' }, { ip: '198.51.100.9' }), env })
    expect(cooled.status).toBe(429)
    expect(Number(cooled.headers.get('Retry-After'))).toBe(11)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('rejects alternate request hostnames that do not match SITE_ORIGIN with 403', async () => {
    const fetch = stubFetch()
    const badHostReq = new Request('https://other-preview.pages.dev/api/feedback', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
      body: JSON.stringify(valid),
    })
    expect((await onRequestPost({ request: badHostReq, env: makeEnv() })).status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects non-exact MIME prefixes like application/json-evil with 400 and recovers from corrupt KV JSON', async () => {
    const fetch = stubFetch()
    const env = makeEnv()
    expect((await onRequestPost({ request: req(valid, { type: 'application/json-evil' }), env })).status).toBe(400)
    // Corrupt stored counter resets gracefully rather than bricking the sender.
    const corruptEnv = makeEnv({
      FEEDBACK_KV: {
        get: async () => '{not-valid-json',
        put: async () => {},
      },
    })
    expect((await onRequestPost({ request: req(valid, { type: 'application/json; charset=utf-8' }), env: corruptEnv })).status).toBe(204)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('stores the counter with a TTL of at least 60 s (the KV minimum)', async () => {
    stubFetch()
    const put = vi.fn(async () => {})
    await onRequestPost({ request: req(valid), env: makeEnv({ FEEDBACK_KV: { get: async () => null, put } }) })
    expect(put).toHaveBeenCalledWith(expect.stringMatching(/^rl:[0-9a-f]{64}$/), expect.any(String), { expirationTtl: 600 })
  })

  it.each(['FEEDBACK_WEBHOOK_URL', 'IP_SALT', 'SITE_ORIGIN', 'FEEDBACK_KV'] as const)('answers 503 when %s is missing', async (name) => {
    const fetch = stubFetch()
    expect((await onRequestPost({ request: req(valid), env: makeEnv({ [name]: undefined }) })).status).toBe(503)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('answers 502 when the webhook fails or cannot be reached', async () => {
    stubFetch(500)
    expect((await onRequestPost({ request: req(valid), env: makeEnv() })).status).toBe(502)
    resetRelayState()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))))
    expect((await onRequestPost({ request: req(valid), env: makeEnv() })).status).toBe(502)
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('rejects a %s CF-Connecting-IP with 403 before any KV call', async (_name, ip) => {
    const fetch = stubFetch()
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const headers: Record<string, string> = { Origin: ORIGIN, 'Content-Type': 'application/json' }
    if (ip !== undefined) headers['CF-Connecting-IP'] = ip
    const request = new Request('https://clifts.example/api/feedback', { method: 'POST', headers, body: JSON.stringify(valid) })
    expect((await onRequestPost({ request, env: makeEnv({ FEEDBACK_KV: { get, put } }) })).status).toBe(403)
    expect(get).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['cross-site', 'same-site', 'none'])('rejects Sec-Fetch-Site: %s with 403 before any KV call', async (site) => {
    const fetch = stubFetch()
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const request = new Request('https://clifts.example/api/feedback', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', 'Sec-Fetch-Site': site },
      body: JSON.stringify(valid),
    })
    expect((await onRequestPost({ request, env: makeEnv({ FEEDBACK_KV: { get, put } }) })).status).toBe(403)
    expect(get).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('accepts Sec-Fetch-Site: same-origin', async () => {
    stubFetch()
    const request = new Request('https://clifts.example/api/feedback', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify(valid),
    })
    expect((await onRequestPost({ request, env: makeEnv() })).status).toBe(204)
  })

  it.each(['capacitor://localhost', 'http://localhost', 'https://localhost'])(
    'accepts the Capacitor native Origin %s, skips the web Sec-Fetch-Site rule, and echoes CORS headers',
    async (origin) => {
      const fetch = stubFetch()
      const request = new Request('https://clifts.example/api/feedback', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', 'Sec-Fetch-Site': 'cross-site' },
        body: JSON.stringify(valid),
      })
      const res = await onRequestPost({ request, env: makeEnv() })
      expect(res.status).toBe(204)
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(res.headers.get('Vary')).toBe('Origin')
      expect(fetch).toHaveBeenCalledTimes(1)
    },
  )

  it('adds CORS headers only for allowlisted origins, and still rejects a foreign Origin', async () => {
    stubFetch()
    const own = await onRequestPost({ request: req(valid), env: makeEnv() })
    expect(own.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(own.headers.get('Vary')).toBe('Origin')

    const foreign = await onRequestPost({ request: req(valid, { origin: 'https://evil.example' }), env: makeEnv() })
    expect(foreign.status).toBe(403)
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(foreign.headers.get('Vary')).toBe('Origin')
  })

  it.each(['capacitor://localhost', 'http://localhost', 'https://localhost', ORIGIN])(
    'answers an OPTIONS preflight from %s with 204 and CORS headers',
    (origin) => {
      const request = new Request('https://clifts.example/api/feedback', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
      })
      const res = onRequest({ request, env: makeEnv() }) as Response
      expect(res.status).toBe(204)
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST')
      expect(res.headers.get('Access-Control-Allow-Headers')).toBe('content-type')
      expect(res.headers.get('Access-Control-Max-Age')).toBe('86400')
      expect(res.headers.get('Vary')).toBe('Origin')
    },
  )

  it('answers an OPTIONS preflight from a foreign origin with 204 but no Allow-Origin', () => {
    const request = new Request('https://clifts.example/api/feedback', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
    const res = onRequest({ request, env: makeEnv() }) as Response
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it('caps rotating spoofed IPs at 20 per 10 minutes isolate-wide with 429 + Retry-After before touching KV', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-12-11T12:00:00Z')
    vi.setSystemTime(start)
    const fetch = stubFetch()
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const env = makeEnv({ FEEDBACK_KV: { get, put } })
    for (let i = 0; i < 20; i++) {
      const res = await onRequestPost({ request: req({ ...valid, message: `${valid.message} #${i}` }, { ip: `198.51.100.${i + 1}` }), env })
      expect(res.status).toBe(204)
    }
    vi.setSystemTime(start + 60_000)
    const blocked = await onRequestPost({ request: req({ ...valid, message: `${valid.message} #20` }, { ip: '198.51.100.200' }), env })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBe(540)
    expect(get).toHaveBeenCalledTimes(20)
    expect(put).toHaveBeenCalledTimes(20)
    expect(fetch).toHaveBeenCalledTimes(20)
    // The aggregate window slides: once the first burst ages out, new senders get through again.
    vi.setSystemTime(start + 10 * 60_000 + 1)
    expect((await onRequestPost({ request: req({ ...valid, message: `${valid.message} #21` }, { ip: '198.51.100.201' }), env })).status).toBe(204)
  })

  it('does not let one sender\'s per-IP 429s consume the shared aggregate budget', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-12-11T12:00:00Z')
    stubFetch()
    const env = makeEnv()
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(start + i * 2000)
      await onRequestPost({ request: req({ ...valid, message: `${valid.message} #${i}` }), env })
    }
    // 3 accepted from 203.0.113.7, 27 refused by its own per-IP limit: 17 aggregate slots remain for everyone else.
    for (let i = 0; i < 17; i++) {
      vi.setSystemTime(start + 60_000 + i * 2000)
      const res = await onRequestPost({ request: req({ ...valid, message: `Other sender ${i}.` }, { ip: `192.0.2.${i + 1}` }), env })
      expect(res.status).toBe(204)
    }
    expect((await onRequestPost({ request: req({ ...valid, message: 'One too many.' }, { ip: '192.0.2.99' }), env })).status).toBe(429)
  })

  it('stops at 250 KV-reaching submissions per UTC day in one isolate, with Retry-After until midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2026-12-11T12:00:00Z')
    stubFetch()
    const get = vi.fn(async () => null)
    const put = vi.fn(async () => {})
    const env = makeEnv({ FEEDBACK_KV: { get, put } })
    // 31 s apart keeps every 10-minute window under the aggregate cap, so only the daily ceiling applies.
    for (let i = 0; i < 250; i++) {
      vi.setSystemTime(start + i * 31_000)
      const res = await onRequestPost({ request: req({ ...valid, message: `${valid.message} #${i}` }, { ip: `10.0.${i >> 8}.${i & 255}` }), env })
      expect(res.status).toBe(204)
    }
    const at = start + 250 * 31_000
    vi.setSystemTime(at)
    const blocked = await onRequestPost({ request: req({ ...valid, message: 'Past the daily ceiling.' }, { ip: '10.9.9.9' }), env })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBe(Math.ceil((Date.parse('2026-12-12T00:00:00Z') - at) / 1000))
    expect(get).toHaveBeenCalledTimes(250)
    expect(put).toHaveBeenCalledTimes(250)
    // A new UTC day resets the ceiling.
    vi.setSystemTime(Date.parse('2026-12-12T00:00:01Z'))
    expect((await onRequestPost({ request: req({ ...valid, message: 'A brand new day.' }, { ip: '10.9.9.9' }), env })).status).toBe(204)
  })

  it('answers other methods with 405 and routes POST through', async () => {
    stubFetch()
    const get = onRequest({ request: req(null, { method: 'GET' }), env: makeEnv() }) as Response
    expect(get.status).toBe(405)
    expect(get.headers.get('Allow')).toBe('POST')
    // Function responses bypass public/_headers, so they must carry the site's security headers themselves.
    expect(get.headers.get('Strict-Transport-Security')).toContain('max-age=')
    expect(get.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'")
    expect(get.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect((await onRequest({ request: req(valid), env: makeEnv() })).status).toBe(204)
  })
})

describe('webhookContent', () => {
  it('cannot ping anyone or render a link', () => {
    const msg = '@everyone @here <@123> <@&456> [free](https://phish.example) ```\n**bold**'
    const out = webhookContent('bug', msg, '0.5.0')
    expect(out).not.toMatch(/@(everyone|here)/)
    expect(out).not.toContain('<@123>')
    expect(out).toContain('@​everyone')
    // Exactly one code block: the message's own backticks cannot close it.
    expect(out.match(/```/g)).toHaveLength(2)
    expect(out.endsWith('\n```')).toBe(true)
  })
})

describe('threadTitle', () => {
  it('labels the category, flattens whitespace and stays within 100 characters', () => {
    expect(threadTitle('feature', 'Add  a\nplate   calculator')).toBe('Idea: Add a plate calculator')
    expect(threadTitle('lift-request', 'Landmine press please')).toBe('Missing lift: Landmine press please')
    const long = threadTitle('bug', 'x'.repeat(1500))
    expect(long).toHaveLength(100)
    expect(long.endsWith('…')).toBe(true)
  })
  it('cannot ping from the title', () => {
    expect(threadTitle('bug', '@everyone look')).not.toMatch(/@everyone/)
  })
})
