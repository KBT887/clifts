import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequest, onRequestPost, threadTitle, webhookContent, type Env } from '../../functions/api/feedback'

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
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const fetch = stubFetch()
    const env = makeEnv()
    for (let i = 0; i < 3; i++) expect((await onRequestPost({ request: req(valid), env })).status).toBe(204)
    const blocked = await onRequestPost({ request: req(valid), env })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBe(600)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect((await onRequestPost({ request: req(valid, { ip: '198.51.100.1' }), env })).status).toBe(204)
    vi.setSystemTime(new Date('2026-12-11T12:10:01Z'))
    expect((await onRequestPost({ request: req(valid), env })).status).toBe(204)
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
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))))
    expect((await onRequestPost({ request: req(valid), env: makeEnv() })).status).toBe(502)
  })

  it('answers other methods with 405 and routes POST through', async () => {
    stubFetch()
    const get = onRequest({ request: req(null, { method: 'GET' }), env: makeEnv() }) as Response
    expect(get.status).toBe(405)
    expect(get.headers.get('Allow')).toBe('POST')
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
