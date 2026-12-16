// Pure Web Crypto API implementation of Web Push:
// - Endpoint allowlist (blocks SSRF)
// - RFC 8292 VAPID ES256 JWT Authorization header
// - RFC 8291 / RFC 8188 aes128gcm payload encryption
// Zero external dependencies; runs identically in Cloudflare Workers and Node (Web Crypto).

const textEncoder = new TextEncoder()

const P256_UNCOMPRESSED_KEY_BYTES = 65
const P256_PRIVATE_KEY_BYTES = 32
const AUTH_SECRET_BYTES = 16
const SALT_BYTES = 16
const RECORD_SIZE = 4096
const AES_GCM_TAG_BYTES = 16
const MAX_SINGLE_RECORD_PLAINTEXT_BYTES = RECORD_SIZE - 1 - AES_GCM_TAG_BYTES
const MAX_ENDPOINT_URL_LENGTH = 2048
const DEFAULT_PUSH_TIMEOUT_MS = 10_000

const WEBPUSH_INFO_PREFIX = textEncoder.encode('WebPush: info\0')
const CEK_INFO = textEncoder.encode('Content-Encoding: aes128gcm\0\x01')
const NONCE_INFO = textEncoder.encode('Content-Encoding: nonce\0\x01')

export interface PushSubscriptionData {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

export interface VapidConfig {
  subject: string
  publicKey: string
  privateKey: string
}

export interface VapidAuthHeaderParams {
  endpoint: string
  subject: string
  publicKeyB64: string
  privateKeyB64: string
  nowSec?: number
}

export interface EncryptWebPushParams {
  payloadBytes: Uint8Array
  p256dhB64: string
  authB64: string
}

export interface SendWebPushParams {
  subscription: PushSubscriptionData
  payload: Record<string, unknown>
  vapid: VapidConfig
  fetchImpl?: typeof fetch
  ttlSeconds?: number
  urgency?: 'very-low' | 'low' | 'normal' | 'high'
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.trim().replace(/=+$/, '')
  if (cleaned.length === 0 || cleaned.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(cleaned)) {
    throw new Error('Invalid base64url encoding')
  }
  const padded = cleaned.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (cleaned.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function concatBytes(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0
  for (const part of parts) total += part.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

async function hmacSha256(keyBytes: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, data)
  return new Uint8Array(sig)
}

const DNS_PREFIX_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/

function hasValidSubdomain(hostname: string, suffix: string): boolean {
  if (!hostname.endsWith(suffix) || hostname.length <= suffix.length) return false
  return DNS_PREFIX_RE.test(hostname.slice(0, -suffix.length))
}

function hasWhitespaceOrControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Strict SSRF guard: only HTTPS push endpoints on Apple, FCM, Mozilla, or Windows push hosts,
 * with no embedded credentials or non-default ports.
 */
export function isAllowedPushEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_ENDPOINT_URL_LENGTH) {
    return false
  }
  if (hasWhitespaceOrControlChar(rawUrl)) return false

  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }

  if (url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '') return false
  if (url.port !== '') return false

  const host = url.hostname.toLowerCase()
  if (host === 'web.push.apple.com' || hasValidSubdomain(host, '.push.apple.com')) return true
  if (host === 'fcm.googleapis.com') return true
  if (host === 'updates.push.services.mozilla.com') return true
  if (hasValidSubdomain(host, '.notify.windows.com')) return true
  return false
}

/**
 * Builds the RFC 8292 VAPID Authorization header value: `vapid t=<jwt>, k=<publicKeyB64>`.
 */
export async function buildVapidAuthHeader({
  endpoint,
  subject,
  publicKeyB64,
  privateKeyB64,
  nowSec = Math.floor(Date.now() / 1000),
}: VapidAuthHeaderParams): Promise<string> {
  const pubBytes = base64UrlDecode(publicKeyB64)
  if (pubBytes.byteLength !== P256_UNCOMPRESSED_KEY_BYTES || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key: expected 65-byte uncompressed P-256 point')
  }
  const privBytes = base64UrlDecode(privateKeyB64)
  if (privBytes.byteLength !== P256_PRIVATE_KEY_BYTES) {
    throw new Error('Invalid VAPID private key: expected 32-byte P-256 scalar')
  }

  const x = base64UrlEncode(pubBytes.subarray(1, 33))
  const y = base64UrlEncode(pubBytes.subarray(33, 65))
  const d = base64UrlEncode(privBytes)

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )

  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(nowSec) + 12 * 3600,
        sub: subject,
      }),
    ),
  )
  const signingInput = `${headerB64}.${payloadB64}`

  // Web Crypto ECDSA returns raw 64-byte IEEE P1363 (r || s), which matches JWS ES256 directly.
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    textEncoder.encode(signingInput),
  )
  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sigBuf))}`
  return `vapid t=${jwt}, k=${base64UrlEncode(pubBytes)}`
}

/**
 * Encrypts a Web Push payload per RFC 8291 + RFC 8188 (`aes128gcm`) using Web Crypto only.
 */
export async function encryptWebPushPayload({
  payloadBytes,
  p256dhB64,
  authB64,
}: EncryptWebPushParams): Promise<Uint8Array<ArrayBuffer>> {
  if (payloadBytes.byteLength > MAX_SINGLE_RECORD_PLAINTEXT_BYTES) {
    throw new Error(`Web Push payload exceeds single-record limit (${MAX_SINGLE_RECORD_PLAINTEXT_BYTES} bytes)`)
  }

  const uaPublic = base64UrlDecode(p256dhB64)
  if (uaPublic.byteLength !== P256_UNCOMPRESSED_KEY_BYTES || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key: expected 65-byte uncompressed P-256 point')
  }
  const authSecret = base64UrlDecode(authB64)
  if (authSecret.byteLength !== AUTH_SECRET_BYTES) {
    throw new Error('Invalid subscriber auth secret: expected 16 bytes')
  }

  // 1. Ephemeral P-256 ECDH keypair + 16-byte random salt.
  const localKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))

  // 2. Export ephemeral public key (65 bytes uncompressed 0x04 || x || y).
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', localKeyPair.publicKey))

  // 3. Derive 32-byte ECDH shared secret with subscriber's p256dh public key.
  const uaPublicKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, localKeyPair.privateKey, 256),
  )

  // 4. RFC 8291 HKDF-SHA256: PRK_key = HMAC(auth, ecdhSecret); IKM = HMAC(PRK_key, key_info || 0x01).
  const prkKey = await hmacSha256(authSecret, ecdhSecret)
  const keyInfo = concatBytes(WEBPUSH_INFO_PREFIX, uaPublic, asPublic, new Uint8Array([0x01]))
  const ikm = await hmacSha256(prkKey, keyInfo)

  // 5. RFC 8188 CEK (16 bytes) and Nonce (12 bytes).
  const prk = await hmacSha256(salt, ikm)
  const cek = (await hmacSha256(prk, CEK_INFO)).slice(0, 16)
  const nonce = (await hmacSha256(prk, NONCE_INFO)).slice(0, 12)

  // 6. Final plaintext record: payloadBytes || 0x02 delimiter.
  const plaintext = concatBytes(payloadBytes, new Uint8Array([0x02]))

  // 7. AES-128-GCM encrypt.
  const cekKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt'])
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, plaintext),
  )

  // 8. RFC 8188 body: salt (16) || rs (uint32be 4096) || idlen (65) || asPublic (65) || ciphertext.
  const header = new Uint8Array(SALT_BYTES + 4 + 1 + asPublic.byteLength)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(SALT_BYTES, RECORD_SIZE, false)
  header[SALT_BYTES + 4] = asPublic.byteLength
  header.set(asPublic, SALT_BYTES + 5)

  return concatBytes(header, ciphertext)
}

/**
 * Validates endpoint, encrypts JSON payload, signs VAPID header, and sends the Web Push HTTP POST.
 */
export async function sendWebPush({
  subscription,
  payload,
  vapid,
  fetchImpl = fetch,
  ttlSeconds = 120,
  urgency = 'high',
}: SendWebPushParams): Promise<Response> {
  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    throw new Error('Disallowed push endpoint')
  }

  const payloadBytes = textEncoder.encode(JSON.stringify(payload))
  const [body, authorization] = await Promise.all([
    encryptWebPushPayload({
      payloadBytes,
      p256dhB64: subscription.keys.p256dh,
      authB64: subscription.keys.auth,
    }),
    buildVapidAuthHeader({
      endpoint: subscription.endpoint,
      subject: vapid.subject,
      publicKeyB64: vapid.publicKey,
      privateKeyB64: vapid.privateKey,
    }),
  ])

  return fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttlSeconds),
      Urgency: urgency,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(DEFAULT_PUSH_TIMEOUT_MS),
    body,
  })
}
