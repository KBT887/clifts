import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APP_LOCK_KEY,
  applyAppVisible,
  clearAppLockConfig,
  detectBiometricLabel,
  enrollBiometricLock,
  fromBase64Url,
  getPinCooldownMs,
  hashPin,
  isScopeLocked,
  isValidPin,
  lockNow,
  markScopeUnlocked,
  readAppLockConfig,
  recordAppHidden,
  resetLockMemoryState,
  setAppLockAdapter,
  setPinLock,
  toBase64Url,
  verifyBiometricLock,
  verifyPin,
  writeAppLockConfig,
  type AppLockAdapter,
} from './appLock'

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  }
}

function mockAdapter(overrides: Partial<AppLockAdapter> = {}): AppLockAdapter {
  return {
    label: 'Face ID',
    isAvailable: async () => true,
    enroll: async () => ({ ok: true, credentialId: toBase64Url(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])) }),
    verify: async () => ({ ok: true }),
    ...overrides,
  }
}

describe('appLock engine', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage())
    resetLockMemoryState()
    setAppLockAdapter(null)
  })

  afterEach(() => {
    setAppLockAdapter(null)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('defaults to off and rejects tampered/empty factor configs safely', () => {
    expect(readAppLockConfig().scope).toBe('off')
    expect(isScopeLocked('app')).toBe(false)
    expect(isScopeLocked('body')).toBe(false)

    // Corrupted JSON falls back cleanly to off
    localStorage.setItem(APP_LOCK_KEY, '{not-json')
    expect(readAppLockConfig().scope).toBe('off')

    // Scope without any credentialId or PIN hash cannot leave user stranded
    localStorage.setItem(APP_LOCK_KEY, JSON.stringify({ version: 1, scope: 'app', graceMs: 0 }))
    expect(readAppLockConfig().scope).toBe('off')
  })

  it('enrolls platform biometrics via adapter and enforces Body vs Whole app locking + grace period', async () => {
    setAppLockAdapter(mockAdapter())
    const res = await enrollBiometricLock('body')
    expect(res.ok).toBe(true)
    const cfg = readAppLockConfig()
    expect(cfg.scope).toBe('body')
    expect(cfg.credentialId).toBeTruthy()
    // Enrolling unlocks current session; cold relaunch (memory reset) starts locked.
    expect(isScopeLocked('body')).toBe(false)
    resetLockMemoryState()
    expect(isScopeLocked('body')).toBe(true)
    expect(isScopeLocked('app')).toBe(false)

    // Unlocking body unlocks Body tab
    markScopeUnlocked('body')
    expect(isScopeLocked('body')).toBe(false)

    // Immediate grace period re-locks as soon as hidden -> visible
    recordAppHidden(1_000)
    expect(applyAppVisible(1_500)).toBe(true)
    expect(isScopeLocked('body')).toBe(true)

    // 1 min grace period keeps unlocked for short app switch, locks after 60 s
    writeAppLockConfig({ scope: 'app', graceMs: 60_000 })
    markScopeUnlocked('app')
    expect(isScopeLocked('app')).toBe(false)
    recordAppHidden(10_000)
    expect(applyAppVisible(40_000)).toBe(false)
    expect(isScopeLocked('app')).toBe(false)

    recordAppHidden(10_000)
    expect(applyAppVisible(70_000)).toBe(true)
    expect(isScopeLocked('app')).toBe(true)
    expect(isScopeLocked('body')).toBe(true)

    // Manual lockNow locks immediately
    markScopeUnlocked('app')
    lockNow()
    expect(isScopeLocked('app')).toBe(true)
  })

  it('hashes and verifies 4-6 digit PINs with PBKDF2-SHA256 and enforces 5-try cooldown', async () => {
    expect(isValidPin('123')).toBe(false)
    expect(isValidPin('1234')).toBe(true)
    expect(isValidPin('123456')).toBe(true)
    expect(isValidPin('1234567')).toBe(false)
    expect(isValidPin('12ab')).toBe(false)

    const cfg = await setPinLock('2580', 'app')
    expect(cfg.scope).toBe('app')
    expect(cfg.pinHash).toBeTruthy()
    expect(cfg.pinSalt).toBeTruthy()
    expect(cfg.pinHash).not.toContain('2580')

    // Distinct random salt yields distinct hash for the same PIN
    const h2 = await hashPin('2580')
    expect(h2.hash).not.toBe(cfg.pinHash)

    // Valid PIN verifies
    expect((await verifyPin('2580', cfg, 1_000)).ok).toBe(true)

    // 5 consecutive wrong PINs trigger 30 s cooldown
    for (let i = 1; i <= 4; i++) {
      const r = await verifyPin('0000', cfg, 1_000 + i)
      expect(r.ok).toBe(false)
      expect(r.cooldownMs).toBeUndefined()
    }
    const fifth = await verifyPin('0000', cfg, 2_000)
    expect(fifth.ok).toBe(false)
    expect(fifth.cooldownMs).toBe(30_000)
    expect(getPinCooldownMs(10_000)).toBe(22_000)

    // Even correct PIN is blocked during cooldown
    const blocked = await verifyPin('2580', cfg, 10_000)
    expect(blocked.ok).toBe(false)
    expect(blocked.cooldownMs).toBe(22_000)

    // After cooldown expires, correct PIN succeeds and resets attempts
    const unlocked = await verifyPin('2580', cfg, 33_000)
    expect(unlocked.ok).toBe(true)
    expect(getPinCooldownMs(33_000)).toBe(0)
  })

  it('verifies WebAuthn UP+UV flags and challenge match on default browser adapter', async () => {
    const rawCredId = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2])
    const credIdB64 = toBase64Url(rawCredId)
    writeAppLockConfig({ scope: 'body', credentialId: credIdB64 })

    // Mock navigator.credentials.get returning valid UV+UP flags and matching challenge
    const getSpy = vi.fn(async (opts: CredentialRequestOptions) => {
      const ch = new Uint8Array((opts.publicKey!.challenge as ArrayBuffer))
      const authData = new Uint8Array(37)
      authData[32] = 0x05 // UP (0x01) + UV (0x04)
      const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: toBase64Url(ch) }))
      return {
        id: credIdB64,
        rawId: rawCredId.buffer,
        type: 'public-key',
        response: {
          authenticatorData: authData.buffer,
          clientDataJSON: clientData.buffer,
          signature: new Uint8Array([1, 2, 3]).buffer,
        },
      } as unknown as PublicKeyCredential
    })
    Object.defineProperty(globalThis.navigator, 'credentials', {
      configurable: true,
      value: { get: getSpy, create: vi.fn() },
    })

    const okRes = await verifyBiometricLock()
    expect(okRes.ok).toBe(true)

    // Reject missing UV flag (presence only, no biometric/PIN verification)
    getSpy.mockImplementationOnce(async (opts: CredentialRequestOptions) => {
      const ch = new Uint8Array((opts.publicKey!.challenge as ArrayBuffer))
      const authData = new Uint8Array(37)
      authData[32] = 0x01 // UP only, UV missing!
      const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: toBase64Url(ch) }))
      return {
        response: {
          authenticatorData: authData.buffer,
          clientDataJSON: clientData.buffer,
          signature: new Uint8Array([1, 2, 3]).buffer,
        },
      } as unknown as PublicKeyCredential
    })
    const noUv = await verifyBiometricLock()
    expect(noUv.ok).toBe(false)
    if (!noUv.ok) expect(noUv.message).toMatch(/verification/i)

    // Reject challenge mismatch
    getSpy.mockImplementationOnce(async () => {
      const authData = new Uint8Array(37)
      authData[32] = 0x05
      const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: 'wrong-challenge' }))
      return {
        response: {
          authenticatorData: authData.buffer,
          clientDataJSON: clientData.buffer,
          signature: new Uint8Array([1, 2, 3]).buffer,
        },
      } as unknown as PublicKeyCredential
    })
    const badChallenge = await verifyBiometricLock()
    expect(badChallenge.ok).toBe(false)

    // Handles user cancellation cleanly
    getSpy.mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'))
    const cancelled = await verifyBiometricLock()
    expect(cancelled.ok).toBe(false)
    if (!cancelled.ok) expect(cancelled.cancelled).toBe(true)
  })

  it('clears lock cleanly and detects platform biometric labels + base64url round-trip', () => {
    const bytes = new Uint8Array([0, 255, 17, 42, 200, 128])
    expect(Array.from(fromBase64Url(toBase64Url(bytes)))).toEqual(Array.from(bytes))
    expect(detectBiometricLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('Face ID')
    expect(detectBiometricLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('Touch ID')
    expect(detectBiometricLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Biometrics')
    expect(detectBiometricLabel('Mozilla/5.0 (Linux; Android 15)')).toBe('Biometrics')

    writeAppLockConfig({ scope: 'body', credentialId: 'abc' })
    expect(clearAppLockConfig().scope).toBe('off')
    expect(localStorage.getItem(APP_LOCK_KEY)).toBeNull()
  })
})
