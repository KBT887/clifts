// Shared HTTP layer for M6a Cloudflare Pages Functions.
// Handles Origin/host checks, strict JSON body capping, JWT auth, HMAC-signed cursors,
// canonical request hashing, invite code generation, and error-to-HTTP mapping.

import { AuthError, base64UrlToBytes, bytesToBase64Url, extractBearerToken, verifyBearerJwt, type VerifiedIdentity } from './auth.ts'
import type { D1Database } from './d1Types.ts'
import { D1CrewRepository } from './d1Repo.ts'
import { DEFAULT_TENANT_ID, isValidUuid, RepoError, type Cursor, type CrewRepository, type UUID, type Viewer } from './repo.ts'

export interface M6Env {
  CLIFTS_DB?: D1Database
  SITE_ORIGIN?: string
  CLERK_ISSUER?: string
  CLERK_JWKS_URL?: string
  CLERK_AUDIENCE?: string
  CLERK_SECRET_KEY?: string
  CURSOR_SECRET?: string
  INVITE_PEPPER?: string
  TENANT_ID?: string
}

export interface M6Context {
  request: Request
  env: M6Env
}

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

export function jsonResponse(status: number, body: unknown, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  })
}

export function emptyResponse(status: number, extraHeaders?: Record<string, string>): Response {
  return new Response(null, { status, headers: { ...SECURITY_HEADERS, ...extraHeaders } })
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AuthError) return jsonResponse(err.status, { error: err.message })
  if (err instanceof RepoError) return jsonResponse(err.status, { error: err.message, code: err.code })
  return jsonResponse(500, { error: 'Internal server error.' })
}

function isJsonContentType(raw: string | null): boolean {
  if (!raw) return false
  return raw.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

export function validateOrigin(request: Request, env: M6Env, requireOriginHeader: boolean): Response | null {
  const configured = env.SITE_ORIGIN?.trim()
  if (!configured) return jsonResponse(503, { error: 'Service origin is not configured.' })
  let expectedOrigin: string
  let requestOrigin: string
  try {
    expectedOrigin = new URL(configured).origin
    requestOrigin = new URL(request.url).origin
  } catch {
    return jsonResponse(503, { error: 'Invalid configured origin.' })
  }
  if (requestOrigin !== expectedOrigin) return jsonResponse(403, { error: 'Forbidden host.' })

  const originHeader = request.headers.get('Origin')
  if (requireOriginHeader) {
    if (originHeader !== expectedOrigin) return jsonResponse(403, { error: 'Forbidden origin.' })
  } else if (originHeader !== null && originHeader !== expectedOrigin) {
    return jsonResponse(403, { error: 'Forbidden origin.' })
  }
  return null
}

/** Reads a JSON object body with a hard streaming byte limit so oversized payloads are never buffered. */
export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (!isJsonContentType(request.headers.get('Content-Type'))) {
    throw new RepoError('VALIDATION', 'Content-Type must be application/json.')
  }
  if (!request.body) throw new RepoError('VALIDATION', 'Request body is required.')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new RepoError('VALIDATION', 'Request body exceeds maximum size.')
    }
    chunks.push(value)
  }
  const text = await new Blob(chunks as BlobPart[]).text()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new RepoError('VALIDATION', 'Malformed JSON body.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RepoError('VALIDATION', 'JSON body must be an object.')
  }
  return parsed as Record<string, unknown>
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Deterministic canonical JSON serialization (sorted object keys) for idempotency request hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
}

export async function hashRequestPayload(scope: string, payload: unknown): Promise<string> {
  return sha256Hex(`${scope}:${canonicalJson(payload)}`)
}

export function resolveTenantId(env: M6Env): UUID {
  const raw = env.TENANT_ID?.trim()
  if (raw) {
    if (!isValidUuid(raw)) throw new RepoError('UNAVAILABLE', 'Invalid server tenant configuration.')
    return raw
  }
  return DEFAULT_TENANT_ID
}

export function createRepository(env: M6Env, now?: () => number): CrewRepository {
  if (!env.CLIFTS_DB) throw new RepoError('UNAVAILABLE', 'Database binding is not configured.')
  return new D1CrewRepository(env.CLIFTS_DB, now)
}

export async function authenticateRequest(request: Request, env: M6Env, now?: () => number): Promise<VerifiedIdentity> {
  const token = extractBearerToken(request)
  if (!token) throw new AuthError('Authentication required.')
  const issuer = env.CLERK_ISSUER?.trim()
  if (!issuer) throw new AuthError('Identity provider is not configured.', 503)

  return verifyBearerJwt(token, {
    issuer,
    jwksUrl: env.CLERK_JWKS_URL?.trim() || undefined,
    audience: env.CLERK_AUDIENCE?.trim() || undefined,
    authorizedParties: env.SITE_ORIGIN ? [new URL(env.SITE_ORIGIN).origin] : undefined,
    now,
  })
}

export async function resolveViewer(
  repo: CrewRepository,
  env: M6Env,
  identity: VerifiedIdentity,
): Promise<{ viewer: Viewer; profile: NonNullable<Awaited<ReturnType<CrewRepository['findUserByIdentity']>>> }> {
  const tenantId = resolveTenantId(env)
  const profile = await repo.findUserByIdentity(tenantId, identity.issuer, identity.subject)
  if (!profile) throw new RepoError('NOT_FOUND', 'Account not enrolled.')
  return { viewer: { tenantId, userId: profile.userId }, profile }
}

// --- HMAC-signed opaque cursors (prevents cursor tampering & cross-viewer replay) ---

const CURSOR_TTL_MS = 24 * 60 * 60 * 1000

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

function requireCursorSecret(env: M6Env): string {
  const secret = env.CURSOR_SECRET?.trim()
  if (!secret || secret.length < 16) throw new RepoError('UNAVAILABLE', 'Cursor signing secret is not configured.')
  return secret
}

export async function signCursor(
  env: M6Env,
  scope: string,
  viewer: Viewer,
  cursor: Cursor,
  nowMs: number = Date.now(),
): Promise<string> {
  const secret = requireCursorSecret(env)
  const payload = JSON.stringify({
    v: 1,
    s: scope,
    t: viewer.tenantId,
    u: viewer.userId,
    ms: cursor.timeMs,
    id: cursor.id,
    exp: nowMs + CURSOR_TTL_MS,
  })
  const payloadSeg = bytesToBase64Url(new TextEncoder().encode(payload))
  const key = await importHmacKey(secret)
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadSeg))
  return `${payloadSeg}.${bytesToBase64Url(new Uint8Array(sig))}`
}

export async function verifyCursor(
  env: M6Env,
  scope: string,
  viewer: Viewer,
  rawToken: string,
  nowMs: number = Date.now(),
): Promise<Cursor> {
  const secret = requireCursorSecret(env)
  const parts = rawToken.split('.')
  if (parts.length !== 2) throw new RepoError('VALIDATION', 'Invalid cursor.')
  const [payloadSeg, sigSeg] = parts
  let sigBytes: Uint8Array
  try {
    sigBytes = base64UrlToBytes(sigSeg)
  } catch {
    throw new RepoError('VALIDATION', 'Invalid cursor.')
  }

  const key = await importHmacKey(secret)
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes as BufferSource, new TextEncoder().encode(payloadSeg))
  if (!valid) throw new RepoError('VALIDATION', 'Invalid cursor signature.')

  let parsed: Record<string, unknown>
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(payloadSeg))
    parsed = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new RepoError('VALIDATION', 'Malformed cursor.')
  }

  if (
    parsed.v !== 1 ||
    parsed.s !== scope ||
    parsed.t !== viewer.tenantId ||
    parsed.u !== viewer.userId ||
    typeof parsed.ms !== 'number' ||
    !Number.isFinite(parsed.ms) ||
    !isValidUuid(parsed.id) ||
    typeof parsed.exp !== 'number' ||
    parsed.exp < nowMs
  ) {
    throw new RepoError('VALIDATION', 'Cursor is expired or does not match viewer.')
  }

  return { timeMs: parsed.ms, id: parsed.id }
}

// --- Invite code generation & hashing (Crockford-style unambiguous alphabet, 40-bit entropy) ---

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateInviteCode(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  let raw = ''
  for (let i = 0; i < 8; i++) raw += INVITE_ALPHABET[bytes[i] & 31]
  return `CL-${raw.slice(0, 4)}-${raw.slice(4)}`
}

export function normalizeInviteCode(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const stripped = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const body = stripped.startsWith('CL') && stripped.length === 10 ? stripped.slice(2) : stripped
  if (body.length !== 8) return null
  for (const ch of body) {
    if (!INVITE_ALPHABET.includes(ch)) return null
  }
  return `CL-${body.slice(0, 4)}-${body.slice(4)}`
}

export async function hashInviteCode(canonicalCode: string, env: M6Env): Promise<string> {
  const pepper = env.INVITE_PEPPER?.trim() || env.CURSOR_SECRET?.trim()
  if (!pepper) throw new RepoError('UNAVAILABLE', 'Invite pepper is not configured.')
  return sha256Hex(`invite:v1:${pepper}:${canonicalCode}`)
}

export async function hashIdentitySubject(tenantId: UUID, issuer: string, subject: string, env: M6Env): Promise<string> {
  const pepper = env.CURSOR_SECRET?.trim() || env.INVITE_PEPPER?.trim() || 'erasure-v1'
  return sha256Hex(`erase:v1:${pepper}:${tenantId}:${issuer}:${subject}`)
}

/**
 * Deletes the user from Clerk when CLERK_SECRET_KEY is configured and subject looks like a Clerk user ID.
 * Returns { attempted, ok } so callers can audit deletion completion without ever exposing credentials.
 */
export async function deleteClerkUserIfConfigured(
  subject: string,
  env: M6Env,
  fetchFn: typeof fetch = fetch,
): Promise<{ attempted: boolean; ok: boolean }> {
  const secret = env.CLERK_SECRET_KEY?.trim()
  if (!secret || !/^user_[A-Za-z0-9]+$/.test(subject)) {
    return { attempted: false, ok: true }
  }
  try {
    const res = await fetchFn(`https://api.clerk.com/v1/users/${encodeURIComponent(subject)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secret}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    return { attempted: true, ok: res.ok || res.status === 404 }
  } catch {
    return { attempted: true, ok: false }
  }
}
