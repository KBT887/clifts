// Cloudflare Pages Function: GET & POST /api/rest-push.
// Relays Web Push rest-timer schedule/cancel requests to the external Durable Object (`clifts-rest-push`).
// Zero-dependency: only the Workers runtime surface it uses is typed here. Never log endpoints, keys, or bodies.

import { SECURITY_HEADERS } from '../_shared/headers'

export interface RestPushDOStub {
  fetch(input: string, init?: RequestInit): Promise<Response>
}

export interface RestPushDONamespace {
  idFromName(name: string): unknown
  get(id: unknown): RestPushDOStub
}

export interface Env {
  SITE_ORIGIN?: string
  VAPID_PUBLIC_KEY?: string
  REST_PUSH_DO?: RestPushDONamespace
}

interface Context {
  request: Request
  env: Env
}

const MAX_BODY_BYTES = 2048
const MIN_DELAY_SECONDS = 1
const CLAMP_MIN_DELAY_SECONDS = 5
const MAX_DELAY_SECONDS = 900
const MAX_TITLE_LEN = 60
const MAX_BODY_LEN = 140
const DEFAULT_TITLE = 'Rest done'
const DEFAULT_BODY = 'Time for your next set.'
const NOTIFICATION_TAG = 'clifts-rest'
const NOTIFICATION_URL = '/'

const EXACT_PUSH_HOSTS = new Set([
  'web.push.apple.com',
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
])

const WILDCARD_PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com'] as const
const DNS_PREFIX_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/

const NO_STORE: Record<string, string> = {
  'Cache-Control': 'no-store',
  ...SECURITY_HEADERS,
}

const empty = (status: number, headers?: Record<string, string>): Response =>
  new Response(null, { status, headers: { ...NO_STORE, ...headers } })

const json = (status: number, data: unknown, headers?: Record<string, string>): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...NO_STORE,
      ...headers,
    },
  })

function isJsonContentType(raw: string | null): boolean {
  if (!raw) return false
  return raw.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

/** Body as text, or null once it passes `max` bytes (streamed so huge payloads are never buffered). */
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

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Strict push-endpoint allowlist to prevent SSRF via the Durable Object outbound fetch. */
export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > 1024) return false
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '' || url.port !== '') return false
  const host = url.hostname.toLowerCase()
  if (EXACT_PUSH_HOSTS.has(host)) return true
  for (const suffix of WILDCARD_PUSH_SUFFIXES) {
    if (host.endsWith(suffix) && host.length > suffix.length) {
      const prefix = host.slice(0, -suffix.length)
      if (DNS_PREFIX_RE.test(prefix)) return true
    }
  }
  return false
}

function isBase64UrlLength(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max && BASE64URL_RE.test(value)
}

function stripControlChars(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f)) {
      out += input[i]
    }
  }
  return out
}

function sanitizeText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = stripControlChars(raw).trim().slice(0, maxLen).trim()
  return cleaned.length > 0 ? cleaned : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function onRequestGet({ env }: { request?: Request; env: Env }): Response {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() || null
  const enabled = Boolean(publicKey && env.REST_PUSH_DO)
  return json(200, {
    enabled,
    publicKey: enabled ? publicKey : null,
  })
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const siteOrigin = env.SITE_ORIGIN?.trim()
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const ns = env.REST_PUSH_DO
  if (!siteOrigin || !publicKey || !ns) return json(503, { ok: false, error: 'unconfigured' })

  const requestOrigin = request.headers.get('Origin')
  if (!requestOrigin || requestOrigin !== siteOrigin) return json(403, { ok: false, error: 'forbidden' })

  const secFetchSite = request.headers.get('Sec-Fetch-Site')
  if (secFetchSite !== null && secFetchSite !== 'same-origin') return json(403, { ok: false, error: 'forbidden' })

  if (!isJsonContentType(request.headers.get('Content-Type'))) {
    return json(415, { ok: false, error: 'unsupported_media_type' })
  }

  const rawText = await readCapped(request, MAX_BODY_BYTES)
  if (rawText === null) return json(413, { ok: false, error: 'payload_too_large' })

  let payload: unknown
  try {
    payload = JSON.parse(rawText)
  } catch {
    return json(400, { ok: false, error: 'invalid_json' })
  }
  if (!isRecord(payload)) return json(400, { ok: false, error: 'invalid_payload' })

  const { action, subscription } = payload
  if (action !== 'schedule' && action !== 'cancel') {
    return json(400, { ok: false, error: 'invalid_action' })
  }
  if (!isRecord(subscription) || !isAllowedPushEndpoint(subscription.endpoint)) {
    return json(400, { ok: false, error: 'invalid_endpoint' })
  }

  const id = await sha256Hex(subscription.endpoint)
  const stub = ns.get(ns.idFromName(id))

  if (action === 'cancel') {
    try {
      const upstream = await stub.fetch('https://do/cancel', { method: 'POST' })
      if (!upstream.ok) return json(502, { ok: false, error: 'upstream_failed' })
    } catch {
      return json(502, { ok: false, error: 'upstream_failed' })
    }
    return json(200, { ok: true })
  }

  const keys = subscription.keys
  if (
    !isRecord(keys) ||
    !isBase64UrlLength(keys.p256dh, 80, 100) ||
    !isBase64UrlLength(keys.auth, 16, 32)
  ) {
    return json(400, { ok: false, error: 'invalid_keys' })
  }

  const rawDelay = payload.delaySeconds
  if (
    typeof rawDelay !== 'number' ||
    !Number.isFinite(rawDelay) ||
    rawDelay < MIN_DELAY_SECONDS ||
    rawDelay > MAX_DELAY_SECONDS
  ) {
    return json(400, { ok: false, error: 'invalid_delay' })
  }

  const delaySeconds = Math.max(CLAMP_MIN_DELAY_SECONDS, rawDelay)
  const title = sanitizeText(payload.title, MAX_TITLE_LEN, DEFAULT_TITLE)
  const body = sanitizeText(payload.body, MAX_BODY_LEN, DEFAULT_BODY)
  const fireAtMs = Date.now() + Math.round(delaySeconds * 1000)

  try {
    const upstream = await stub.fetch('https://do/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: keys.p256dh,
            auth: keys.auth,
          },
        },
        title,
        body,
        tag: NOTIFICATION_TAG,
        url: NOTIFICATION_URL,
        fireAtMs,
      }),
    })
    if (!upstream.ok) return json(502, { ok: false, error: 'upstream_failed' })
  } catch {
    return json(502, { ok: false, error: 'upstream_failed' })
  }

  return json(202, { ok: true, fireAtMs })
}

export const onRequest = ({ request, env }: Context): Promise<Response> | Response => {
  if (request.method === 'GET') return onRequestGet({ request, env })
  if (request.method === 'POST') return onRequestPost({ request, env })
  return empty(405, { Allow: 'GET, POST' })
}
