// Framework-free Web Crypto RS256 JWKS JWT verification for Cloudflare Pages Functions & Node 24 tests.
// Rejects non-RS256 algorithms (none/HS256 confusion), validates iss/sub/exp/nbf/aud/azp, and handles kid rotation.

export interface VerifiedIdentity {
  issuer: string
  subject: string
  azp?: string
  expiresAt: number
}

export interface AuthConfig {
  /** Exact expected JWT `iss` claim (e.g. https://<clerk-fapi-host>). */
  issuer: string
  /** Optional explicit JWKS URL override; defaults to `${issuer}/.well-known/jwks.json`. */
  jwksUrl?: string
  /** Optional expected `aud` claim. */
  audience?: string
  /** Optional allowlist of `azp` (authorized party / origin) values. */
  authorizedParties?: readonly string[]
  /** Clock skew tolerance in seconds (default 30). */
  clockSkewSec?: number
  /** Current epoch milliseconds provider (for deterministic tests). */
  now?: () => number
  /** Custom fetch (defaults to globalThis.fetch). */
  fetchFn?: typeof fetch
}

export class AuthError extends Error {
  readonly status: 401 | 503
  constructor(message: string, status: 401 | 503 = 401) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

interface JwkRsa {
  kty: string
  kid?: string
  use?: string
  alg?: string
  n?: string
  e?: string
}

interface JwksCacheEntry {
  keys: JwkRsa[]
  expiresAt: number
  lastRefreshAt: number
}

const JWKS_TTL_MS = 5 * 60 * 1000
const JWKS_MIN_REFRESH_GAP_MS = 30 * 1000
const JWKS_TIMEOUT_MS = 4000
const MAX_CACHE_ISSUERS = 16

const jwksCache = new Map<string, JwksCacheEntry>()

export function resetJwksCache(): void {
  jwksCache.clear()
}

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/

export function base64UrlToBytes(input: string): Uint8Array {
  if (!input || !BASE64URL_RE.test(input)) throw new AuthError('Malformed token encoding.')
  const padLen = (4 - (input.length % 4)) % 4
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeJsonSegment(seg: string): Record<string, unknown> {
  try {
    const text = new TextDecoder().decode(base64UrlToBytes(seg))
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new AuthError('Malformed token segment.')
    }
    return parsed as Record<string, unknown>
  } catch (err) {
    if (err instanceof AuthError) throw err
    throw new AuthError('Malformed token JSON.')
  }
}

function normalizeIssuer(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

async function fetchJwks(
  jwksUrl: string,
  nowMs: number,
  forceRefresh: boolean,
  fetchFn: typeof fetch,
): Promise<JwkRsa[]> {
  const cached = jwksCache.get(jwksUrl)
  if (cached && !forceRefresh && cached.expiresAt > nowMs) return cached.keys
  if (cached && forceRefresh && nowMs - cached.lastRefreshAt < JWKS_MIN_REFRESH_GAP_MS) {
    return cached.keys
  }

  let res: Response
  try {
    res = await fetchFn(jwksUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
    })
  } catch {
    throw new AuthError('Unable to reach identity signing keys.', 503)
  }

  if (!res.ok) throw new AuthError('Identity signing keys unavailable.', 503)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new AuthError('Invalid JWKS response.', 503)
  }
  const keys = (body as { keys?: unknown })?.keys
  if (!Array.isArray(keys)) throw new AuthError('Invalid JWKS key set.', 503)

  const rsaKeys = keys.filter(
    (k): k is JwkRsa =>
      typeof k === 'object' &&
      k !== null &&
      (k as JwkRsa).kty === 'RSA' &&
      typeof (k as JwkRsa).n === 'string' &&
      typeof (k as JwkRsa).e === 'string' &&
      ((k as JwkRsa).use === undefined || (k as JwkRsa).use === 'sig'),
  )

  if (jwksCache.size >= MAX_CACHE_ISSUERS) {
    const oldestKey = jwksCache.keys().next().value
    if (oldestKey !== undefined) jwksCache.delete(oldestKey)
  }
  jwksCache.set(jwksUrl, {
    keys: rsaKeys,
    expiresAt: nowMs + JWKS_TTL_MS,
    lastRefreshAt: nowMs,
  })
  return rsaKeys
}

async function verifyWithJwk(jwk: JwkRsa, signingInput: Uint8Array, signature: Uint8Array): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      signature as BufferSource,
      signingInput as BufferSource,
    )
  } catch {
    return false
  }
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization')
  if (!header) return null
  const match = header.match(/^Bearer\s+([A-Za-z0-9._-]+)$/)
  return match ? match[1] : null
}

/** Verifies an RS256 Clerk/OIDC JWT against cached JWKS using native Web Crypto. */
export async function verifyBearerJwt(token: string, config: AuthConfig): Promise<VerifiedIdentity> {
  if (!token || token.length > 8192) throw new AuthError('Missing or oversized bearer token.')
  const parts = token.split('.')
  if (parts.length !== 3) throw new AuthError('Malformed JWT.')
  const [headerSeg, payloadSeg, sigSeg] = parts

  const header = decodeJsonSegment(headerSeg)
  if (header.alg !== 'RS256') throw new AuthError('Unsupported JWT algorithm.')
  if (header.kid !== undefined && (typeof header.kid !== 'string' || header.kid.length === 0 || header.kid.length > 128)) {
    throw new AuthError('Invalid JWT key identifier.')
  }

  const payload = decodeJsonSegment(payloadSeg)
  const expectedIssuer = normalizeIssuer(config.issuer)
  if (!expectedIssuer) throw new AuthError('Identity issuer is not configured.', 503)

  const tokenIssuer = typeof payload.iss === 'string' ? normalizeIssuer(payload.iss) : ''
  if (tokenIssuer !== expectedIssuer) throw new AuthError('Invalid token issuer.')

  const subject = typeof payload.sub === 'string' ? payload.sub.trim() : ''
  if (!subject || subject.length > 128) throw new AuthError('Invalid token subject.')

  const nowMs = (config.now ?? Date.now)()
  const nowSec = nowMs / 1000
  const skew = config.clockSkewSec ?? 30

  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    throw new AuthError('Token missing expiry.')
  }
  if (nowSec > payload.exp + skew) throw new AuthError('Token expired.')

  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || nowSec + skew < payload.nbf) {
      throw new AuthError('Token not active yet.')
    }
  }
  if (payload.iat !== undefined) {
    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + 300) {
      throw new AuthError('Token issued-at timestamp is invalid.')
    }
  }

  if (config.audience) {
    const aud = payload.aud
    const matchesAud =
      aud === config.audience || (Array.isArray(aud) && aud.some((item) => item === config.audience))
    if (!matchesAud) throw new AuthError('Invalid token audience.')
  }

  const azp = typeof payload.azp === 'string' ? payload.azp : undefined
  if (config.authorizedParties && config.authorizedParties.length > 0 && azp !== undefined) {
    if (!config.authorizedParties.includes(azp)) throw new AuthError('Token authorized party not allowed.')
  }

  const jwksUrl = config.jwksUrl ?? `${expectedIssuer}/.well-known/jwks.json`
  const fetchFn = config.fetchFn ?? fetch
  const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`)
  const signature = base64UrlToBytes(sigSeg)

  const selectKeys = (allKeys: JwkRsa[]): JwkRsa[] => {
    if (typeof header.kid === 'string') return allKeys.filter((k) => k.kid === header.kid)
    return allKeys
  }

  let keys = selectKeys(await fetchJwks(jwksUrl, nowMs, false, fetchFn))
  if (keys.length === 0) {
    // Key rotation path: refresh JWKS at most once per 30 s window.
    keys = selectKeys(await fetchJwks(jwksUrl, nowMs, true, fetchFn))
  }
  if (keys.length === 0) throw new AuthError('No matching signing key found.')

  for (const jwk of keys) {
    if (await verifyWithJwk(jwk, signingInput, signature)) {
      return {
        issuer: expectedIssuer,
        subject,
        ...(azp ? { azp } : {}),
        expiresAt: Math.trunc(payload.exp * 1000),
      }
    }
  }

  throw new AuthError('Invalid token signature.')
}
