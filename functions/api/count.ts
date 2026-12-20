// Cloudflare Pages Function: POST /api/count.
// First-party anonymous aggregate usage counter backed by Cloudflare D1 (`METRICS_DB`).
// Zero-PII: stores integer totals only. Never stores user IDs, device IDs, cookies, or IPs.
// Zero-dependency: only the Workers runtime surface used here is typed inline.

import { SECURITY_HEADERS } from '../_shared/headers'

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}

export interface Env {
  METRICS_DB?: D1Database
  SITE_ORIGIN?: string
  LANDING_ORIGIN?: string
}

interface Context {
  request: Request
  env: Env
}

type Surface = 'app' | 'landing'
type Platform = 'pwa' | 'browser' | 'ios' | 'android'

interface CountPayload {
  surface: Surface
  platform: Platform
  newInstall: boolean
  day: boolean
  week: boolean
  month: boolean
}

export interface UtcPeriodKeys {
  day: string
  week: string
  month: string
  hour: string
}

const ALLOWED_KEYS = new Set(['surface', 'platform', 'newInstall', 'day', 'week', 'month'])
const SURFACES = new Set<Surface>(['app', 'landing'])
const PLATFORMS = new Set<Platform>(['pwa', 'browser', 'ios', 'android'])
// Capacitor native apps serve from capacitor://localhost (iOS) or http(s)://localhost (Android).
const NATIVE_ORIGINS: readonly string[] = ['capacitor://localhost', 'http://localhost', 'https://localhost']

const MAX_BODY_BYTES = 512
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_IP_WINDOW = 30
const MAX_IP_ENTRIES = 2048
const MAX_ISOLATE_WRITES_PER_DAY = 25_000
const DEFAULT_RETRY_SECONDS = 60

const UPSERT_SQL = `INSERT INTO usage_counters (surface, period_type, period_key, users, pwa_users, browser_users, native_ios_users, native_android_users)
VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7)
ON CONFLICT(surface, period_type, period_key) DO UPDATE SET
  users = users + 1,
  pwa_users = pwa_users + excluded.pwa_users,
  browser_users = browser_users + excluded.browser_users,
  native_ios_users = native_ios_users + excluded.native_ios_users,
  native_android_users = native_android_users + excluded.native_android_users`

const NO_STORE: Record<string, string> = {
  'Cache-Control': 'no-store',
  ...SECURITY_HEADERS,
}

const empty = (status: number, headers?: Record<string, string>): Response =>
  new Response(null, { status, headers: { ...NO_STORE, ...headers } })

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const headers = new Headers(res.headers)
  for (const [key, value] of Object.entries(extra)) headers.set(key, value)
  return new Response(res.body, { status: res.status, headers })
}

// Ephemeral per-isolate RAM-only abuse guards (never persisted or logged).
let isolateNonce: string | null = null
const ipHits = new Map<string, number[]>()
let isolateWrites = { day: '', count: 0 }

/** Clears isolate-local ephemeral abuse-guard state (for deterministic unit tests). */
export function resetCountState(): void {
  isolateNonce = null
  ipHits.clear()
  isolateWrites = { day: '', count: 0 }
}

function getIsolateNonce(): string {
  if (isolateNonce !== null) return isolateNonce
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  isolateNonce = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return isolateNonce
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function secondsUntilUtcMidnight(now: number): number {
  const next = new Date(now)
  next.setUTCHours(24, 0, 0, 0)
  return Math.max(1, Math.ceil((next.getTime() - now) / 1000))
}

function pruneIpMap(now: number): boolean {
  for (const [key, hits] of ipHits) {
    const active = hits.filter((t) => t <= now && now - t < WINDOW_MS)
    if (active.length === 0) ipHits.delete(key)
    else if (active.length !== hits.length) ipHits.set(key, active)
  }
  return ipHits.size < MAX_IP_ENTRIES
}

/** Pure UTC period-key helper using ISO 8601 weeks (Monday start, Thursday determines ISO year). */
export function utcPeriodKeys(nowMs: number): UtcPeriodKeys {
  const d = new Date(nowMs)
  const iso = d.toISOString()
  const day = iso.slice(0, 10)
  const month = day.slice(0, 7)
  const hour = iso.slice(0, 13)
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dow = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - dow)
  const isoYear = target.getUTCFullYear()
  const yearStart = Date.UTC(isoYear, 0, 1)
  const weekNum = Math.ceil(((target.getTime() - yearStart) / 86_400_000 + 1) / 7)
  const week = `${isoYear}-W${String(weekNum).padStart(2, '0')}`
  return { day, week, month, hour }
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

const isNativeOrigin = (origin: string | null): boolean => origin !== null && NATIVE_ORIGINS.includes(origin)

function isAllowedAnyOrigin(requestOrigin: string | null, env: Env): string | null {
  if (!requestOrigin) return null
  if (requestOrigin === env.SITE_ORIGIN) return requestOrigin
  if (env.LANDING_ORIGIN && requestOrigin === env.LANDING_ORIGIN) return requestOrigin
  if (isNativeOrigin(requestOrigin)) return requestOrigin
  return null
}

function corsHeaders(requestOrigin: string | null, env: Env): Record<string, string> {
  const origin = isAllowedAnyOrigin(requestOrigin, env)
  return { Vary: 'Origin', ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}) }
}

function isOriginAllowedForPayload(requestOrigin: string, payload: CountPayload, env: Env): boolean {
  if (payload.surface === 'landing') {
    return Boolean(env.LANDING_ORIGIN && requestOrigin === env.LANDING_ORIGIN)
  }
  if (payload.platform === 'ios' || payload.platform === 'android') {
    return isNativeOrigin(requestOrigin)
  }
  return Boolean(env.SITE_ORIGIN && requestOrigin === env.SITE_ORIGIN)
}

/** Streamed capped body read so oversized payloads are never buffered. */
async function readCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(declared) && declared > max) return null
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

function parsePayload(raw: unknown): CountPayload | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const keys = Object.keys(rec)
  if (keys.length !== ALLOWED_KEYS.size || keys.some((k) => !ALLOWED_KEYS.has(k))) return null

  const { surface, platform, newInstall, day, week, month } = rec
  if (typeof surface !== 'string' || !SURFACES.has(surface as Surface)) return null
  if (typeof platform !== 'string' || !PLATFORMS.has(platform as Platform)) return null
  if (typeof newInstall !== 'boolean' || typeof day !== 'boolean' || typeof week !== 'boolean' || typeof month !== 'boolean') {
    return null
  }
  if (surface === 'landing' && platform !== 'browser') return null
  if (!newInstall && !day && !week && !month) return null

  return {
    surface: surface as Surface,
    platform: platform as Platform,
    newInstall,
    day,
    week,
    month,
  }
}

function platformFlags(platform: Platform): [number, number, number, number] {
  return [
    platform === 'pwa' ? 1 : 0,
    platform === 'browser' ? 1 : 0,
    platform === 'ios' ? 1 : 0,
    platform === 'android' ? 1 : 0,
  ]
}

/** CORS preflight for landing page and Capacitor native apps. */
export function onRequestOptions({ request, env }: Context): Response {
  const requestOrigin = request.headers.get('Origin')
  if (env.SITE_ORIGIN && !requestMatchesOrigin(request.url, env.SITE_ORIGIN)) {
    return empty(403, { Vary: 'Origin' })
  }
  const allowed = isAllowedAnyOrigin(requestOrigin, env)
  if (!allowed) return empty(403, { Vary: 'Origin' })
  return empty(204, {
    Vary: 'Origin',
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  })
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const res = await handlePost(request, env)
  return withHeaders(res, corsHeaders(request.headers.get('Origin'), env))
}

async function handlePost(request: Request, env: Env): Promise<Response> {
  const { METRICS_DB: db, SITE_ORIGIN: siteOrigin } = env
  if (!db || !siteOrigin) return empty(503)
  if (!requestMatchesOrigin(request.url, siteOrigin)) return empty(403)

  const requestOrigin = request.headers.get('Origin')
  if (!requestOrigin || isAllowedAnyOrigin(requestOrigin, env) === null) return empty(403)

  // Cloudflare always sets CF-Connecting-IP at the edge; refuse unproxied calls before D1.
  const ip = request.headers.get('CF-Connecting-IP')?.trim()
  if (!ip) return empty(403)

  if (!isJsonContentType(request.headers.get('Content-Type'))) return empty(400)
  const text = await readCapped(request, MAX_BODY_BYTES)
  if (text === null) return empty(400)

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return empty(400)
  }
  const payload = parsePayload(parsed)
  if (!payload) return empty(400)
  if (!isOriginAllowedForPayload(requestOrigin, payload, env)) return empty(403)

  const now = Date.now()
  const keys = utcPeriodKeys(now)
  const [pwa, browser, ios, android] = platformFlags(payload.platform)
  const periods: [string, string][] = []
  if (payload.newInstall) {
    periods.push(['total', 'all'], ['new_day', keys.day])
  }
  if (payload.day) {
    periods.push(['day', keys.day], ['hour', keys.hour])
  }
  if (payload.week) {
    periods.push(['week', keys.week])
  }
  if (payload.month) {
    periods.push(['month', keys.month])
  }

  // Per-isolate ephemeral IP hash rate limit (never stored outside RAM, random salt per isolate).
  const ipHash = await sha256Hex(`${getIsolateNonce()}:${ip}`)
  const existingHits = (ipHits.get(ipHash) ?? []).filter((t) => t <= now && now - t < WINDOW_MS)
  if (existingHits.length >= MAX_PER_IP_WINDOW) {
    const retryAfter = Math.max(1, Math.ceil((Math.min(...existingHits) + WINDOW_MS - now) / 1000))
    return empty(429, { 'Retry-After': String(retryAfter) })
  }
  if (!ipHits.has(ipHash) && !pruneIpMap(now)) {
    return empty(503, { 'Retry-After': String(DEFAULT_RETRY_SECONDS) })
  }

  // Per-isolate daily row-write ceiling protects D1's 100k writes/day free tier.
  if (isolateWrites.day !== keys.day) isolateWrites = { day: keys.day, count: 0 }
  if (isolateWrites.count + periods.length > MAX_ISOLATE_WRITES_PER_DAY) {
    return empty(429, { 'Retry-After': String(secondsUntilUtcMidnight(now)) })
  }

  // Reserve synchronously before awaiting D1 so concurrent calls cannot overshoot.
  existingHits.push(now)
  ipHits.set(ipHash, existingHits)
  isolateWrites.count += periods.length

  const statements = periods.map(([periodType, periodKey]) =>
    db.prepare(UPSERT_SQL).bind(payload.surface, periodType, periodKey, pwa, browser, ios, android),
  )

  try {
    await db.batch(statements)
    return empty(204)
  } catch {
    return empty(503, { 'Retry-After': String(DEFAULT_RETRY_SECONDS) })
  }
}

/** Every method: preflight OPTIONS, POST count, otherwise 405. */
export const onRequest = ({ request, env }: Context): Promise<Response> | Response => {
  if (request.method === 'OPTIONS') return onRequestOptions({ request, env })
  if (request.method === 'POST') return onRequestPost({ request, env })
  return withHeaders(empty(405, { Allow: 'POST, OPTIONS' }), corsHeaders(request.headers.get('Origin'), env))
}
