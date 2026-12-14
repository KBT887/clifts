// Local offline biometric & passcode lock engine for Body tab and app launch.
// PWA path uses local platform WebAuthn (Face ID / Touch ID / Windows Hello / Android Biometrics)
// plus optional PBKDF2-SHA256 4–6 digit passcode fallback. Native shells (Capacitor) can plug in
// via setAppLockAdapter() without changing any UI component.

export type LockScope = 'off' | 'body' | 'app'
export type LockGraceMs = 0 | 60_000 | 300_000

export interface AppLockConfig {
  version: 1
  scope: LockScope
  graceMs: LockGraceMs
  credentialId: string | null
  pinHash: string | null
  pinSalt: string | null
  pinIterations: number
  updatedAt: string
}

export type BiometricResult =
  | { ok: true; credentialId?: string }
  | { ok: false; cancelled?: boolean; message: string }

export interface AppLockAdapter {
  readonly label: string
  isAvailable: () => Promise<boolean>
  enroll: () => Promise<BiometricResult>
  verify: (credentialId: string) => Promise<BiometricResult>
}

export const APP_LOCK_KEY = 'clifts.appLock'
export const LOCK_CHANGE_EVENT = 'clifts:lock-change'
export const PIN_ITERATIONS = 150_000
const MAX_PIN_ATTEMPTS = 5
const COOLDOWN_BASE_MS = 30_000
const SCOPES: readonly LockScope[] = ['off', 'body', 'app']
const GRACES: readonly LockGraceMs[] = [0, 60_000, 300_000]

export const DEFAULT_APP_LOCK: AppLockConfig = {
  version: 1,
  scope: 'off',
  graceMs: 0,
  credentialId: null,
  pinHash: null,
  pinSalt: null,
  pinIterations: PIN_ITERATIONS,
  updatedAt: '',
}

// Session-only memory state: never persisted to storage, so cold launches always lock cleanly.
let unlockedScopes = new Set<'app' | 'body'>()
let hiddenSince: number | null = null
let failedPinAttempts = 0
let pinCooldownUntil = 0
let customAdapter: AppLockAdapter | null = null

export function setAppLockAdapter(adapter: AppLockAdapter | null): void {
  customAdapter = adapter
}

export function resetLockMemoryState(): void {
  unlockedScopes = new Set()
  hiddenSince = null
  failedPinAttempts = 0
  pinCooldownUntil = 0
}

export function detectBiometricLabel(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Face ID'
  if (/Macintosh/i.test(ua)) return 'Touch ID'
  return 'Biometrics'
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const norm = text.replace(/-/g, '+').replace(/_/g, '/')
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4))
  const bin = atob(norm + pad)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(length))
  crypto.getRandomValues(buf)
  return buf
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin)
}

export async function hashPin(pin: string, saltBytes?: Uint8Array<ArrayBuffer>, iterations = PIN_ITERATIONS): Promise<{ hash: string; salt: string; iterations: number }> {
  if (!isValidPin(pin)) throw new Error('Enter a 4 to 6 digit passcode.')
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('Passcode hashing is unavailable in this browser context.')
  const salt = saltBytes ?? randomBytes(16)
  const key = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256)
  return { hash: toBase64Url(new Uint8Array(bits)), salt: toBase64Url(salt), iterations }
}

export function getPinCooldownMs(now = Date.now()): number {
  return Math.max(0, pinCooldownUntil - now)
}

export async function verifyPin(pin: string, config = readAppLockConfig(), now = Date.now()): Promise<{ ok: boolean; cooldownMs?: number; message?: string }> {
  const remaining = getPinCooldownMs(now)
  if (remaining > 0) {
    const secs = Math.ceil(remaining / 1000)
    return { ok: false, cooldownMs: remaining, message: `Too many tries. Wait ${secs}s and try again.` }
  }
  if (!config.pinHash || !config.pinSalt || !isValidPin(pin)) {
    return { ok: false, message: 'Wrong passcode.' }
  }
  const { hash } = await hashPin(pin, fromBase64Url(config.pinSalt), config.pinIterations || PIN_ITERATIONS)
  const match = timingSafeEqual(fromBase64Url(hash), fromBase64Url(config.pinHash))
  if (match) {
    failedPinAttempts = 0
    pinCooldownUntil = 0
    return { ok: true }
  }
  failedPinAttempts += 1
  if (failedPinAttempts >= MAX_PIN_ATTEMPTS) {
    const step = Math.min(failedPinAttempts - MAX_PIN_ATTEMPTS, 3)
    const wait = COOLDOWN_BASE_MS * 2 ** step
    pinCooldownUntil = now + wait
    return { ok: false, cooldownMs: wait, message: `Too many tries. Wait ${Math.ceil(wait / 1000)}s and try again.` }
  }
  const left = MAX_PIN_ATTEMPTS - failedPinAttempts
  return { ok: false, message: `Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left.` }
}

export function readAppLockConfig(): AppLockConfig {
  try {
    const raw = globalThis.localStorage?.getItem(APP_LOCK_KEY)
    if (!raw) return { ...DEFAULT_APP_LOCK }
    const p = JSON.parse(raw) as Partial<AppLockConfig>
    const credentialId = typeof p.credentialId === 'string' && p.credentialId.length > 0 ? p.credentialId : null
    const pinHash = typeof p.pinHash === 'string' && p.pinHash.length > 0 ? p.pinHash : null
    const pinSalt = typeof p.pinSalt === 'string' && p.pinSalt.length > 0 ? p.pinSalt : null
    const hasFactor = Boolean(credentialId || (pinHash && pinSalt))
    const scope = hasFactor && p.scope && SCOPES.includes(p.scope) ? p.scope : 'off'
    const graceMs = typeof p.graceMs === 'number' && GRACES.includes(p.graceMs as LockGraceMs) ? (p.graceMs as LockGraceMs) : 0
    return {
      version: 1,
      scope,
      graceMs,
      credentialId,
      pinHash: pinHash && pinSalt ? pinHash : null,
      pinSalt: pinHash && pinSalt ? pinSalt : null,
      pinIterations: typeof p.pinIterations === 'number' && p.pinIterations >= 50_000 ? p.pinIterations : PIN_ITERATIONS,
      updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : '',
    }
  } catch {
    return { ...DEFAULT_APP_LOCK }
  }
}

function notifyLockChange(): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCK_CHANGE_EVENT))
  }
}

export function writeAppLockConfig(patch: Partial<AppLockConfig>): AppLockConfig {
  const prev = readAppLockConfig()
  const merged: AppLockConfig = {
    ...prev,
    ...patch,
    version: 1,
    updatedAt: new Date().toISOString(),
  }
  const hasFactor = Boolean(merged.credentialId || (merged.pinHash && merged.pinSalt))
  if (!hasFactor) merged.scope = 'off'
  try {
    if (merged.scope === 'off' && !hasFactor) {
      globalThis.localStorage?.removeItem(APP_LOCK_KEY)
    } else {
      globalThis.localStorage?.setItem(APP_LOCK_KEY, JSON.stringify(merged))
    }
  } catch {
    // Non-fatal under blocked storage.
  }
  notifyLockChange()
  return readAppLockConfig()
}

export function clearAppLockConfig(): AppLockConfig {
  resetLockMemoryState()
  try {
    globalThis.localStorage?.removeItem(APP_LOCK_KEY)
  } catch {
    // Non-fatal under blocked storage.
  }
  notifyLockChange()
  return { ...DEFAULT_APP_LOCK }
}

export function isScopeLocked(target: 'app' | 'body', config = readAppLockConfig()): boolean {
  if (config.scope === 'off') return false
  if (target === 'app') return config.scope === 'app' && !unlockedScopes.has('app')
  if (config.scope === 'app') return !unlockedScopes.has('app')
  return config.scope === 'body' && !unlockedScopes.has('body')
}

export function markScopeUnlocked(target: 'app' | 'body'): void {
  unlockedScopes.add(target)
  if (target === 'app') unlockedScopes.add('body')
  failedPinAttempts = 0
  pinCooldownUntil = 0
  notifyLockChange()
}

export function lockNow(scope?: 'app' | 'body'): void {
  if (scope) {
    unlockedScopes.delete(scope)
  } else {
    unlockedScopes.clear()
  }
  notifyLockChange()
}

export function recordAppHidden(now = Date.now()): void {
  hiddenSince = now
}

export function applyAppVisible(now = Date.now(), config = readAppLockConfig()): boolean {
  const since = hiddenSince
  hiddenSince = null
  if (config.scope === 'off' || since === null) return false
  if (config.graceMs === 0 || now - since >= config.graceMs) {
    unlockedScopes.clear()
    notifyLockChange()
    return true
  }
  return false
}

function isIpHost(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')
}

function createWebAuthnAdapter(): AppLockAdapter {
  return {
    label: detectBiometricLabel(),
    async isAvailable(): Promise<boolean> {
      if (typeof window === 'undefined' || !window.isSecureContext) return false
      if (typeof PublicKeyCredential === 'undefined' || typeof navigator.credentials?.create !== 'function') return false
      try {
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      } catch {
        return false
      }
    },
    async enroll(): Promise<BiometricResult> {
      try {
        const challenge = randomBytes(32)
        const userId = randomBytes(16)
        const host = typeof location !== 'undefined' ? location.hostname : ''
        const rp: PublicKeyCredentialRpEntity = host && !isIpHost(host) ? { name: "C' Lifts", id: host } : { name: "C' Lifts" }
        const cred = (await navigator.credentials.create({
          publicKey: {
            challenge,
            rp,
            user: { id: userId, name: 'clifts-local-lock', displayName: "C' Lifts" },
            pubKeyCredParams: [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 },
            ],
            authenticatorSelection: {
              authenticatorAttachment: 'platform',
              userVerification: 'required',
              residentKey: 'preferred',
            },
            attestation: 'none',
            timeout: 60_000,
          },
        })) as PublicKeyCredential | null
        if (!cred || !(cred.rawId instanceof ArrayBuffer) || cred.rawId.byteLength === 0) {
          return { ok: false, message: 'Device biometric setup did not complete.' }
        }
        return { ok: true, credentialId: toBase64Url(new Uint8Array(cred.rawId)) }
      } catch (e) {
        if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
          return { ok: false, cancelled: true, message: 'Verification cancelled.' }
        }
        return { ok: false, message: 'Biometrics could not be set up on this browser.' }
      }
    },
    async verify(credentialId: string): Promise<BiometricResult> {
      try {
        const challenge = randomBytes(32)
        const expectedChallenge = toBase64Url(challenge)
        const host = typeof location !== 'undefined' ? location.hostname : ''
        const assertion = (await navigator.credentials.get({
          publicKey: {
            challenge,
            ...(host && !isIpHost(host) ? { rpId: host } : {}),
            allowCredentials: [{ id: fromBase64Url(credentialId), type: 'public-key', transports: ['internal'] }],
            userVerification: 'required',
            timeout: 60_000,
          },
        })) as PublicKeyCredential | null
        const resp = assertion?.response as AuthenticatorAssertionResponse | undefined
        if (!resp || resp.authenticatorData.byteLength < 37 || resp.signature.byteLength === 0) {
          return { ok: false, message: 'Biometric verification failed.' }
        }
        // Verify WebAuthn flags: UP (0x01) + UV (0x04) must both be set on byte 32 of authenticatorData.
        const flags = new Uint8Array(resp.authenticatorData)[32]
        if ((flags & 0x05) !== 0x05) {
          return { ok: false, message: 'User verification was not confirmed by this device.' }
        }
        const clientData = JSON.parse(new TextDecoder().decode(resp.clientDataJSON)) as { type?: string; challenge?: string }
        if (clientData.type !== 'webauthn.get' || clientData.challenge !== expectedChallenge) {
          return { ok: false, message: 'Biometric challenge did not match.' }
        }
        return { ok: true }
      } catch (e) {
        if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
          return { ok: false, cancelled: true, message: 'Verification cancelled.' }
        }
        return { ok: false, message: 'Biometric check failed. Try again or use your passcode.' }
      }
    },
  }
}

export function getAppLockAdapter(): AppLockAdapter {
  return customAdapter ?? createWebAuthnAdapter()
}

export async function isBiometricAvailable(): Promise<boolean> {
  return getAppLockAdapter().isAvailable()
}

export async function enrollBiometricLock(scope: Exclude<LockScope, 'off'> = 'body'): Promise<BiometricResult> {
  const res = await getAppLockAdapter().enroll()
  if (!res.ok || !res.credentialId) return res
  const prev = readAppLockConfig()
  writeAppLockConfig({
    scope: prev.scope === 'off' ? scope : prev.scope,
    graceMs: prev.scope === 'off' && scope === 'app' ? 60_000 : prev.graceMs,
    credentialId: res.credentialId,
  })
  markScopeUnlocked('app')
  return res
}

export async function verifyBiometricLock(config = readAppLockConfig()): Promise<BiometricResult> {
  if (!config.credentialId) return { ok: false, message: 'Biometrics are not set up.' }
  return getAppLockAdapter().verify(config.credentialId)
}

export async function setPinLock(pin: string, scope: Exclude<LockScope, 'off'> = 'body'): Promise<AppLockConfig> {
  const hashed = await hashPin(pin)
  const prev = readAppLockConfig()
  const saved = writeAppLockConfig({
    scope: prev.scope === 'off' ? scope : prev.scope,
    graceMs: prev.scope === 'off' && scope === 'app' ? 60_000 : prev.graceMs,
    pinHash: hashed.hash,
    pinSalt: hashed.salt,
    pinIterations: hashed.iterations,
  })
  markScopeUnlocked('app')
  return saved
}
