import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/schema'
import {
  APP_LOCK_ATTEMPTS_DB_KEY,
  APP_LOCK_ATTEMPTS_KEY,
  APP_LOCK_DB_KEY,
  APP_LOCK_KEY,
  LOCK_CHANGE_EVENT,
  applyAppVisible,
  awaitLastLockWrite,
  checkLockStorageHealth,
  clearAppLockConfig,
  detectBiometricLabel,
  enrollBiometricLock,
  flushLockPersistence,
  fromBase64Url,
  getPinCooldownMs,
  hashPin,
  hydrateAppLockConfig,
  hydrateLockAttempts,
  isScopeLocked,
  isValidPin,
  lockNow,
  markScopeUnlocked,
  readAppLockConfig,
  recordAppHidden,
  resolveAppLockAtBoot,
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

function blockedStorage() {
  const fail = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  return { getItem: fail, setItem: fail, removeItem: fail, clear: fail }
}

describe('appLock durability: Dexie mirror, eviction recovery, persisted PIN attempts', () => {
  let lockEvents = 0

  beforeEach(async () => {
    vi.stubGlobal('localStorage', makeMemoryStorage())
    const win = new EventTarget()
    lockEvents = 0
    win.addEventListener(LOCK_CHANGE_EVENT, () => {
      lockEvents += 1
    })
    vi.stubGlobal('window', win)
    resetLockMemoryState()
    setAppLockAdapter(null)
    await flushLockPersistence()
    await db.settings.clear()
  })

  afterEach(async () => {
    await flushLockPersistence()
    setAppLockAdapter(null)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('mirrors the lock into Dexie and restores an evicted whole app lock that stays locked', async () => {
    const cfg = await setPinLock('2580', 'app')
    await flushLockPersistence()
    expect(await awaitLastLockWrite()).toEqual({ localStorage: true, indexedDb: true, saved: true })
    const row = await db.settings.get(APP_LOCK_DB_KEY)
    expect(((row?.value ?? {}) as { pinHash?: string }).pinHash).toBe(cfg.pinHash)
    expect(((row?.value ?? {}) as { scope?: string }).scope).toBe('app')

    // Browser evicts localStorage, then the app cold launches.
    localStorage.clear()
    resetLockMemoryState()
    expect(readAppLockConfig().scope).toBe('off')

    const eventsBefore = lockEvents
    const res = await hydrateAppLockConfig()
    expect(res.recovered).toBe(true)
    expect(res.storageAvailable).toBe(true)
    expect(res.config.scope).toBe('app')
    expect(res.config.pinHash).toBe(cfg.pinHash)
    expect(lockEvents).toBeGreaterThan(eventsBefore)
    expect(JSON.parse(localStorage.getItem(APP_LOCK_KEY)!).pinHash).toBe(cfg.pinHash)
    expect(isScopeLocked('app')).toBe(true)
    expect(isScopeLocked('body')).toBe(true)

    // The restored hash still verifies the original passcode.
    expect((await verifyPin('2580', readAppLockConfig(), 5_000)).ok).toBe(true)

    // A second hydrate in the same session keeps reporting the recovery for the Settings notice.
    expect((await hydrateAppLockConfig()).recovered).toBe(true)
  })

  it('recovers a Body lock from corrupted localStorage JSON and keeps only Body locked', async () => {
    await setPinLock('1357', 'body')
    await flushLockPersistence()
    localStorage.setItem(APP_LOCK_KEY, '{broken json')
    resetLockMemoryState()
    expect(readAppLockConfig().scope).toBe('off')

    const res = await hydrateAppLockConfig()
    expect(res.recovered).toBe(true)
    expect(res.config.scope).toBe('body')
    expect(isScopeLocked('body')).toBe(true)
    expect(isScopeLocked('app')).toBe(false)
  })

  it('treats an explicit "off" in localStorage as tampering when Dexie still holds the lock', async () => {
    const cfg = await setPinLock('2580', 'app')
    await flushLockPersistence()
    // One devtools line used to disable the lock for good. The sealed Dexie copy now wins.
    localStorage.setItem(APP_LOCK_KEY, JSON.stringify({ ...cfg, scope: 'off' }))
    resetLockMemoryState()
    expect(readAppLockConfig().scope).toBe('off')

    const res = await hydrateAppLockConfig()
    expect(res.recovered).toBe(true)
    expect(res.config.scope).toBe('app')
    expect(isScopeLocked('app')).toBe(true)
    expect(JSON.parse(localStorage.getItem(APP_LOCK_KEY)!).scope).toBe('app')
    expect((await verifyPin('2580', readAppLockConfig(), 5_000)).ok).toBe(true)

    // A genuine disable writes both stores, so it must still stick across a hydrate.
    clearAppLockConfig()
    await flushLockPersistence()
    resetLockMemoryState()
    expect((await hydrateAppLockConfig()).config.scope).toBe('off')
  })

  it('fails closed at boot when hydration errors unless localStorage proves there is no app lock', async () => {
    resetLockMemoryState()
    const get = vi.spyOn(db.settings, 'get').mockImplementation(() => {
      throw new Error('db unavailable')
    })

    // Clean "off" is the only state that opens when hydration cannot run.
    localStorage.setItem(APP_LOCK_KEY, JSON.stringify({ version: 1, scope: 'off', graceMs: 0, credentialId: null, pinHash: null, pinSalt: null, pinIterations: 150000, updatedAt: '' }))
    expect(await resolveAppLockAtBoot()).toBe(false)

    // Stored app lock stays locked.
    localStorage.setItem(APP_LOCK_KEY, JSON.stringify({ version: 1, scope: 'app', graceMs: 0, credentialId: null, pinHash: 'h', pinSalt: 's', pinIterations: 150000, updatedAt: '' }))
    expect(await resolveAppLockAtBoot()).toBe(true)

    // Body-only lock does not lock the whole app.
    localStorage.setItem(APP_LOCK_KEY, JSON.stringify({ version: 1, scope: 'body', graceMs: 0, credentialId: null, pinHash: 'h', pinSalt: 's', pinIterations: 150000, updatedAt: '' }))
    expect(await resolveAppLockAtBoot()).toBe(false)

    // Corrupted storage fails closed.
    localStorage.setItem(APP_LOCK_KEY, '{broken json')
    expect(await resolveAppLockAtBoot()).toBe(true)

    // Blocked localStorage fails closed.
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
      clear: () => {},
    })
    expect(await resolveAppLockAtBoot()).toBe(true)
    get.mockRestore()
  })

  it('leaves corrupted JSON as off when Dexie holds no lock, and turning off erases every copy', async () => {
    localStorage.setItem(APP_LOCK_KEY, '"not an object"')
    const none = await hydrateAppLockConfig()
    expect(none.recovered).toBe(false)
    expect(none.config.scope).toBe('off')

    const cfg = await setPinLock('2468', 'body')
    resetLockMemoryState()
    expect((await verifyPin('0000', cfg, 1_000)).ok).toBe(false)
    await flushLockPersistence()
    expect(localStorage.getItem(APP_LOCK_ATTEMPTS_KEY)).not.toBeNull()
    expect(await db.settings.get(APP_LOCK_ATTEMPTS_DB_KEY)).toBeDefined()

    clearAppLockConfig()
    await flushLockPersistence()
    expect(await awaitLastLockWrite()).toEqual({ localStorage: true, indexedDb: true, saved: true })
    expect(localStorage.getItem(APP_LOCK_KEY)).toBeNull()
    expect(localStorage.getItem(APP_LOCK_ATTEMPTS_KEY)).toBeNull()
    expect(await db.settings.get(APP_LOCK_DB_KEY)).toBeUndefined()
    expect(await db.settings.get(APP_LOCK_ATTEMPTS_DB_KEY)).toBeUndefined()

    // Nothing left to resurrect.
    const after = await hydrateAppLockConfig()
    expect(after.recovered).toBe(false)
    expect(after.config.scope).toBe('off')
  })

  it('repairs a missing Dexie copy from localStorage (for example after a backup restore cleared settings)', async () => {
    const cfg = await setPinLock('9753', 'app')
    await flushLockPersistence()
    await db.settings.delete(APP_LOCK_DB_KEY)

    const res = await hydrateAppLockConfig()
    expect(res.recovered).toBe(false)
    await flushLockPersistence()
    expect((((await db.settings.get(APP_LOCK_DB_KEY))?.value ?? {}) as { pinHash?: string }).pinHash).toBe(cfg.pinHash)
  })

  it('keeps the PIN attempt counter and cooldown across page reloads via localStorage and Dexie', async () => {
    const cfg = await setPinLock('2580', 'app')
    const t0 = 1_000_000
    for (let i = 0; i < 4; i++) {
      expect((await verifyPin('0000', cfg, t0 + i)).cooldownMs).toBeUndefined()
    }
    const fifth = await verifyPin('0000', cfg, t0 + 10)
    expect(fifth.cooldownMs).toBe(30_000)
    await flushLockPersistence()

    const stored = JSON.parse(localStorage.getItem(APP_LOCK_ATTEMPTS_KEY)!)
    expect(stored).toEqual({ failedPinAttempts: 5, pinCooldownUntil: t0 + 10 + 30_000 })
    expect((await db.settings.get(APP_LOCK_ATTEMPTS_DB_KEY))?.value).toEqual(stored)

    // Reload 1: fresh module memory, localStorage intact. Cooldown is still enforced.
    vi.resetModules()
    const reload1 = await import('./appLock')
    expect(reload1.getPinCooldownMs(t0 + 1_000)).toBe(29_010)
    const blocked = await reload1.verifyPin('2580', cfg, t0 + 1_000)
    expect(blocked.ok).toBe(false)
    expect(blocked.cooldownMs).toBe(29_010)

    // Reload 2: localStorage attempt key evicted too. Dexie still carries the counter.
    localStorage.removeItem(APP_LOCK_ATTEMPTS_KEY)
    vi.resetModules()
    const reload2 = await import('./appLock')
    expect(reload2.getPinCooldownMs(t0 + 2_000)).toBe(0)
    const hydrated = await reload2.hydrateLockAttempts(t0 + 2_000)
    expect(hydrated.failedPinAttempts).toBe(5)
    expect(reload2.getPinCooldownMs(t0 + 2_000)).toBe(28_010)
    expect(localStorage.getItem(APP_LOCK_ATTEMPTS_KEY)).not.toBeNull()

    // Reload 3: both evicted from memory, verifyPin alone reads Dexie before checking the passcode.
    localStorage.removeItem(APP_LOCK_ATTEMPTS_KEY)
    vi.resetModules()
    const reload3 = await import('./appLock')
    const stillBlocked = await reload3.verifyPin('2580', cfg, t0 + 3_000)
    expect(stillBlocked.ok).toBe(false)
    expect(stillBlocked.cooldownMs).toBe(27_010)

    // Escalation survives the reloads: the next miss after cooldown doubles the wait.
    const sixth = await reload3.verifyPin('0000', cfg, t0 + 40_000)
    expect(sixth.cooldownMs).toBe(60_000)

    // Only a correct passcode clears the persisted counter everywhere.
    const ok = await reload3.verifyPin('2580', cfg, t0 + 101_000)
    expect(ok.ok).toBe(true)
    await reload3.flushLockPersistence()
    expect(localStorage.getItem(APP_LOCK_ATTEMPTS_KEY)).toBeNull()
    expect(await db.settings.get(APP_LOCK_ATTEMPTS_DB_KEY)).toBeUndefined()
  })

  it('clamps a persisted cooldown pushed far into the future by a clock change', async () => {
    localStorage.setItem(APP_LOCK_ATTEMPTS_KEY, JSON.stringify({ failedPinAttempts: 9, pinCooldownUntil: 10_000_000_000 }))
    await hydrateLockAttempts(1_000)
    expect(getPinCooldownMs(1_000)).toBe(240_000)
  })

  it('detects blocked storage honestly and never reports a blocked lock as saved', async () => {
    // localStorage blocked, IndexedDB fine.
    vi.stubGlobal('localStorage', blockedStorage())
    expect(await checkLockStorageHealth()).toEqual({ localStorage: false, indexedDb: true, storageAvailable: false, canPersist: true })

    await setPinLock('2580', 'body')
    expect(await awaitLastLockWrite()).toEqual({ localStorage: false, indexedDb: true, saved: true })
    await flushLockPersistence()

    // Cold launch with localStorage still blocked: the lock comes back from Dexie, silently (no recovery notice).
    resetLockMemoryState()
    expect(readAppLockConfig().scope).toBe('off')
    const res = await hydrateAppLockConfig()
    expect(res.storageAvailable).toBe(false)
    expect(res.recovered).toBe(false)
    expect(res.config.scope).toBe('body')
    expect(isScopeLocked('body')).toBe(true)

    // Both stores blocked: health says so and the write is reported as not saved.
    vi.spyOn(db.settings, 'put').mockRejectedValue(new DOMException('blocked', 'InvalidStateError'))
    expect(await checkLockStorageHealth()).toEqual({ localStorage: false, indexedDb: false, storageAvailable: false, canPersist: false })
    writeAppLockConfig({ graceMs: 60_000 })
    expect(await awaitLastLockWrite()).toEqual({ localStorage: false, indexedDb: false, saved: false })
  })
})
