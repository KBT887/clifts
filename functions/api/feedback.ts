// Cloudflare Pages Function: POST /api/feedback. Anonymous feedback relayed to a private Discord-compatible webhook.
// Framework-free: only the bits of the Workers runtime it uses are typed here. Never log the body, IP or hash.

// Cloudflare Pages Functions responses bypass `public/_headers`, so every reply carries the site's security
// headers itself (see _shared/headers.ts).
import { SECURITY_HEADERS } from '../_shared/headers'

interface KV {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export interface Env {
  FEEDBACK_WEBHOOK_URL?: string
  IP_SALT?: string
  SITE_ORIGIN?: string
  FEEDBACK_KV?: KV
}

interface Context {
  request: Request
  env: Env
}

const CATEGORIES = ['bug', 'feature', 'lift-request'] as const
const MAX_BODY_BYTES = 4096
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 3
const BURST_RESERVE_MS = 1100
const DEDUP_TTL_MS = 30_000
const MAX_MAP_ENTRIES = 1024
const WEBHOOK_TIMEOUT_MS = 4000
const DEFAULT_RETRY_SECONDS = 60
// Aggregate caps across ALL senders, so rotating or spoofed IPs cannot drain the KV free tier (1,000 writes/day).
const GLOBAL_MAX_PER_WINDOW = 20
const MAX_ISOLATE_KV_WRITES_PER_DAY = 250

const NO_STORE = { 'Cache-Control': 'no-store', ...SECURITY_HEADERS } as const

const empty = (status: number, headers?: Record<string, string>) =>
  new Response(null, { status, headers: { ...NO_STORE, ...headers } })

// Isolate-local bounded guards: protect KV free writes (1k/day) and upstream bursts without persisting PII.
interface BurstSlot {
  inFlight: boolean
  until: number
}
const burstMap = new Map<string, BurstSlot>()
const successDedup = new Map<string, number>()
let cooldownUntil = 0
// Timestamps of KV-reaching submissions in the last WINDOW_MS (never longer than GLOBAL_MAX_PER_WINDOW).
let globalHits: number[] = []
// KV-reaching submissions this UTC day in this isolate.
let isolateKvWrites = { day: '', count: 0 }

/** Clears isolate-local burst/dedup/cooldown/aggregate state (for deterministic unit tests). */
export function resetRelayState(): void {
  burstMap.clear()
  successDedup.clear()
  cooldownUntil = 0
  globalHits = []
  isolateKvWrites = { day: '', count: 0 }
}

/** Seconds until the next UTC midnight, when the daily KV write ceiling resets. */
function secondsUntilUtcMidnight(now: number): number {
  const next = new Date(now)
  next.setUTCHours(24, 0, 0, 0)
  return Math.max(1, Math.ceil((next.getTime() - now) / 1000))
}

/**
 * Reserves one aggregate slot before any KV call, or returns the Retry-After seconds when the isolate-wide
 * window or the UTC-day write ceiling is full. Reservation is synchronous, so concurrent requests cannot overshoot.
 */
function reserveAggregateSlot(now: number, day: string): number | null {
  globalHits = globalHits.filter((t) => t <= now && now - t < WINDOW_MS)
  if (isolateKvWrites.day !== day) isolateKvWrites = { day, count: 0 }
  if (isolateKvWrites.count >= MAX_ISOLATE_KV_WRITES_PER_DAY) return secondsUntilUtcMidnight(now)
  if (globalHits.length >= GLOBAL_MAX_PER_WINDOW) {
    return Math.max(1, Math.ceil((Math.min(...globalHits) + WINDOW_MS - now) / 1000))
  }
  globalHits.push(now)
  isolateKvWrites.count += 1
  return null
}

/** Gives a reserved slot back when the request ended without writing to KV. */
function releaseAggregateSlot(reservedAt: number, day: string): void {
  const i = globalHits.lastIndexOf(reservedAt)
  if (i !== -1) globalHits.splice(i, 1)
  if (isolateKvWrites.day === day && isolateKvWrites.count > 0) isolateKvWrites.count -= 1
}

function pruneMap<V>(map: Map<string, V>, isExpired: (v: V) => boolean, isEvictable: (v: V) => boolean): boolean {
  for (const [k, v] of map) {
    if (isExpired(v)) map.delete(k)
  }
  if (map.size < MAX_MAP_ENTRIES) return true
  for (const [k, v] of map) {
    if (isEvictable(v)) {
      map.delete(k)
      if (map.size < MAX_MAP_ENTRIES) return true
    }
  }
  return map.size < MAX_MAP_ENTRIES
}

/** Body as text, or null once it passes `max` bytes (read in chunks, so a huge body is never buffered). */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return new Blob(chunks as BlobPart[]).text()
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Discord-safe text: inside a code block nothing renders as a link or mention, backticks cannot close the block,
 * and a zero-width space after every @ stops @everyone even if the block were broken. allowed_mentions is the backstop.
 */
export function webhookContent(category: string, message: string, appVersion: string): string {
  const safe = message.replace(/`/g, 'ˋ').replace(/@/g, '@​')
  return `**Feedback** · ${category}${appVersion ? ` · v${appVersion}` : ''}\n\`\`\`text\n${safe}\n\`\`\``
}

const TITLE_LABEL: Record<string, string> = { bug: 'Bug', feature: 'Idea', 'lift-request': 'Missing lift' }

/** Forum post title (Discord caps it at 100). The webhook targets a forum channel, which requires one per message. */
export function threadTitle(category: string, message: string): string {
  const oneLine = message.replace(/\s+/g, ' ').trim().replace(/@/g, '@​')
  const head = `${TITLE_LABEL[category] ?? 'Feedback'}: `
  const room = 100 - head.length
  return head + (oneLine.length > room ? `${oneLine.slice(0, room - 1)}…` : oneLine)
}

function isJsonContentType(raw: string | null): boolean {
  if (!raw) return false
  return raw.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

function requestMatchesOrigin(requestUrl: string, configuredOrigin: string): boolean {
  try {
    return new URL(requestUrl).origin === new URL(configuredOrigin).origin
  } catch {
    return false
  }
}

// Capacitor native apps serve the bundle from capacitor://localhost (iOS) or http(s)://localhost (Android)
// and post to production, so those origins are accepted alongside SITE_ORIGIN in every environment.
const NATIVE_ORIGINS: readonly string[] = ['capacitor://localhost', 'http://localhost', 'https://localhost']
const isNativeOrigin = (origin: string | null): boolean => origin !== null && NATIVE_ORIGINS.includes(origin)

function allowedOrigin(requestOrigin: string | null, siteOrigin: string | undefined): string | null {
  if (!requestOrigin) return null
  return requestOrigin === siteOrigin || isNativeOrigin(requestOrigin) ? requestOrigin : null
}

function corsHeaders(requestOrigin: string | null, siteOrigin: string | undefined): Record<string, string> {
  const origin = allowedOrigin(requestOrigin, siteOrigin)
  return { Vary: 'Origin', ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}) }
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const headers = new Headers(res.headers)
  for (const [key, value] of Object.entries(extra)) headers.set(key, value)
  return new Response(res.body, { status: res.status, headers })
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const res = await handlePost(request, env)
  return withHeaders(res, corsHeaders(request.headers.get('Origin'), env.SITE_ORIGIN))
}

/** CORS preflight for the native apps (a JSON POST from capacitor://localhost always preflights). */
export function onRequestOptions({ request, env }: Context): Response {
  return empty(204, {
    ...corsHeaders(request.headers.get('Origin'), env.SITE_ORIGIN),
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '86400',
  })
}

async function handlePost(request: Request, env: Env): Promise<Response> {
  const { FEEDBACK_WEBHOOK_URL: webhook, IP_SALT: salt, SITE_ORIGIN: origin, FEEDBACK_KV: kv } = env
  if (!webhook || !salt || !origin || !kv) return empty(503)
  const requestOrigin = request.headers.get('Origin')
  if (allowedOrigin(requestOrigin, origin) === null) return empty(403)
  if (!requestMatchesOrigin(request.url, origin)) return empty(403)
  // Modern web browsers send Sec-Fetch-Site; when present it must be same-origin (the web app posts to a
  // relative URL). A native WebView posts cross-origin, so its allowlisted Origin is the boundary there.
  const secFetchSite = request.headers.get('Sec-Fetch-Site')
  if (!isNativeOrigin(requestOrigin) && secFetchSite !== null && secFetchSite !== 'same-origin') return empty(403)
  // Cloudflare always sets CF-Connecting-IP. Without it the request did not come through the edge: refuse before KV.
  const ip = request.headers.get('CF-Connecting-IP')?.trim()
  if (!ip) return empty(403)
  if (!isJsonContentType(request.headers.get('Content-Type'))) return empty(400)

  const text = await readCapped(request, MAX_BODY_BYTES)
  if (text === null) return empty(400)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return empty(400)
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return empty(400)
  const { category, message, appVersion = '', website = '' } = body as Record<string, unknown>
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return empty(400)
  if (typeof message !== 'string' || message.trim().length < 10 || message.length > 1500) return empty(400)
  if (typeof appVersion !== 'string' || !/^[\w.+-]{0,40}$/.test(appVersion)) return empty(400)
  if (typeof website !== 'string') return empty(400)
  // Honeypot: a bot filled the hidden field. Look successful, send nothing.
  if (website !== '') return empty(204)

  const now = Date.now()
  // Daily salt: the same IP maps to a new key every UTC day, so no long-lived identifier is stored.
  const day = new Date(now).toISOString().slice(0, 10)
  const key = `rl:${await sha256Hex(`${salt}:${day}:${ip}`)}`
  const dedupKey = await sha256Hex(`${key}:${category}:${appVersion}:${message.trim()}`)

  // Confirmed duplicate delivery within 30 s: return 204 without consuming KV writes or re-posting.
  const dedupExp = successDedup.get(dedupKey)
  if (dedupExp !== undefined) {
    if (dedupExp > now) return empty(204)
    successDedup.delete(dedupKey)
  }

  // Isolate-wide upstream cooldown armed by a prior Discord 429 or zero remaining bucket.
  if (cooldownUntil > now) {
    const retryAfter = Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
    return empty(429, { 'Retry-After': String(retryAfter) })
  }

  // Synchronous per-key in-flight + 1.1 s burst reservation (protects KV 1 write/s/key limit).
  const existingBurst = burstMap.get(key)
  if (existingBurst && (existingBurst.inFlight || existingBurst.until > now)) {
    const retryAfter = Math.max(1, Math.ceil((Math.max(existingBurst.until, now + BURST_RESERVE_MS) - now) / 1000))
    return empty(429, { 'Retry-After': String(retryAfter) })
  }
  if (!pruneMap(burstMap, (v) => !v.inFlight && v.until <= now, (v) => !v.inFlight)) {
    return empty(503, { 'Retry-After': String(DEFAULT_RETRY_SECONDS) })
  }
  // Isolate-wide aggregate guard across every IP, checked before any KV read or write.
  const aggregateRetry = reserveAggregateSlot(now, day)
  if (aggregateRetry !== null) return empty(429, { 'Retry-After': String(aggregateRetry) })

  const burstSlot: BurstSlot = { inFlight: true, until: now + BURST_RESERVE_MS }
  burstMap.set(key, burstSlot)

  try {
    let rawCounter: string | null
    try {
      rawCounter = await kv.get(key)
    } catch {
      releaseAggregateSlot(now, day)
      return empty(503, { 'Retry-After': String(DEFAULT_RETRY_SECONDS) })
    }

    let hits: number[] = []
    if (rawCounter !== null) {
      try {
        const parsed: unknown = JSON.parse(rawCounter)
        if (Array.isArray(parsed)) {
          hits = parsed.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t <= now && now - t < WINDOW_MS)
        }
      } catch {
        // A corrupt counter starts fresh rather than blocking the sender forever.
      }
    }

    if (hits.length >= MAX_PER_WINDOW) {
      // No KV write happened, so one sender's own limit cannot eat the shared aggregate budget.
      releaseAggregateSlot(now, day)
      const retryAfter = Math.max(1, Math.ceil((Math.min(...hits) + WINDOW_MS - now) / 1000))
      return empty(429, { 'Retry-After': String(retryAfter) })
    }

    try {
      await kv.put(key, JSON.stringify([...hits, now]), { expirationTtl: WINDOW_MS / 1000 })
    } catch {
      return empty(503, { 'Retry-After': String(DEFAULT_RETRY_SECONDS) })
    }

    try {
      const res = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        body: JSON.stringify({
          content: webhookContent(category as string, message, appVersion),
          thread_name: threadTitle(category as string, message),
          allowed_mentions: { parse: [] },
        }),
      })
      if (res.status === 429) {
        const detail = (await res.json().catch(() => null)) as { retry_after?: unknown } | null
        const delays = [res.headers.get('Retry-After'), detail?.retry_after, res.headers.get('X-RateLimit-Reset-After')]
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0)
        const seconds = Math.ceil(delays.length ? Math.max(...delays) : DEFAULT_RETRY_SECONDS)
        cooldownUntil = Math.max(cooldownUntil, Date.now() + seconds * 1000)
        return empty(429, { 'Retry-After': String(seconds) })
      }
      if (!res.ok) return empty(502)

      // Pre-arm isolate cooldown when Discord signals zero remaining calls in this webhook bucket.
      if (res.headers.get('X-RateLimit-Remaining') === '0') {
        const resetAfter = Number(res.headers.get('X-RateLimit-Reset-After'))
        if (Number.isFinite(resetAfter) && resetAfter > 0) {
          cooldownUntil = Math.max(cooldownUntil, Date.now() + Math.ceil(resetAfter * 1000))
        }
      }
    } catch {
      return empty(502)
    }

    if (pruneMap(successDedup, (exp) => exp <= Date.now(), () => true)) {
      successDedup.set(dedupKey, Date.now() + DEDUP_TTL_MS)
    }
    return empty(204)
  } finally {
    burstSlot.inFlight = false
    burstSlot.until = Date.now() + BURST_RESERVE_MS
  }
}

/** Every method: preflight OPTIONS, POST feedback, otherwise 405. */
export const onRequest = ({ request, env }: Context): Promise<Response> | Response => {
  if (request.method === 'OPTIONS') return onRequestOptions({ request, env })
  if (request.method === 'POST') return onRequestPost({ request, env })
  return withHeaders(empty(405, { Allow: 'POST' }), corsHeaders(request.headers.get('Origin'), env.SITE_ORIGIN))
}
