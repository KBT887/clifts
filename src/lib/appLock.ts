// Local offline biometric & passcode lock engine for Body tab and app launch.
// PWA path uses local platform WebAuthn (Face ID / Touch ID / Windows Hello / Android Biometrics)
// plus optional PBKDF2-SHA256 4–6 digit passcode fallback. Native shells (Capacitor) can plug in
// via setAppLockAdapter() without changing any UI component.
//
// Durability: the lock config is written to localStorage (fast synchronous reads at launch) AND to Dexie
// db.settings ('appLockConfig'), and native shells also mirror it into the Application Support vault.
// If the browser evicts localStorage, hydrateAppLockConfig() restores the lock from Dexie so a cleared
// key can never silently turn the lock off. PIN brute force state is persisted the same way so a reload
// never resets the attempt counter or skips a cooldown.

import { db } from '../db/schema'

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

export interface LockAttemptState {
  failedPinAttempts: number
  pinCooldownUntil: number
}

export interface LockWriteResult {
  localStorage: boolean
  indexedDb: boolean
  /** True when at least one durable store accepted the write. */
  saved: boolean
}

export interface AppLockHydration {
  config: AppLockConfig
  /** True when this session restored the lock from Dexie after localStorage was evicted or emptied. */
  recovered: boolean
  /** False when localStorage cannot be written (blocked, private mode, quota). */
  storageAvailable: boolean
}

export interface LockStorageHealth {
  localStorage: boolean
  indexedDb: boolean
  /** Both stores writable: the lock is saved with a backup copy. */
  storageAvailable: boolean
  /** At least one store writable: the lock survives a restart. */
  canPersist: boolean
}

export const APP_LOCK_KEY = 'clifts.appLock'
export const APP_LOCK_ATTEMPTS_KEY = 'clifts.appLockAttempts'
export const APP_LOCK_DB_KEY = 'appLockConfig'
export const APP_LOCK_ATTEMPTS_DB_KEY = 'appLockAttempts'
export const LOCK_CHANGE_EVENT = 'clifts:lock-change'
export const PIN_ITERATIONS = 150_000
const MAX_PIN_ATTEMPTS = 5
const COOLDOWN_BASE_MS = 30_000
const MAX_COOLDOWN_MS = COOLDOWN_BASE_MS * 2 ** 3
const MAX_TRACKED_ATTEMPTS = 1000
const DB_TIMEOUT_MS = 2000
const LS_PROBE_KEY = 'clifts.lockStorageProbe'
const DB_PROBE_KEY = 'lockStorageProbe'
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

// Unlock state is session only: never persisted, so cold launches always lock cleanly.
let unlockedScopes = new Set<'app' | 'body'>()
let hiddenSince: number | null = null
// PIN attempt state lives in memory AND in localStorage + Dexie; reads always take the maximum.
let failedPinAttempts = 0
let pinCooldownUntil = 0
let attemptsEpoch = 0
let customAdapter: AppLockAdapter | null = null
// In-memory copy used only when localStorage cannot hold the config (blocked or quota).
let fallbackConfigRaw: string | null = null
let recoveredThisSession = false
let hydrateInFlight: Promise<AppLockHydration> | null = null
// Serialises every Dexie lock write so a later clear can never be overtaken by an earlier put.
let persistChain: Promise<unknown> = Promise.resolve()
let lastLockWrite: Promise<LockWriteResult> = Promise.resolve({ localStorage: true, indexedDb: true, saved: true })

export function setAppLockAdapter(adapter: AppLockAdapter | null): void {
  customAdapter = adapter
}

/** Resets session memory and erases persisted PIN attempt state (used by clearAppLockConfig and tests). */
export function resetLockMemoryState(): void {
  unlockedScopes = new Set()
  hiddenSince = null
  fallbackConfigRaw = null
  recoveredThisSession = false
  clearAttemptState()
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function withTimeout<T>(p: Promise<T>, fallback: T, ms = DB_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms)
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback)
      },
    )
  })
}

function enqueuePersist(task: () => Promise<unknown>): Promise<boolean> {
  const run = persistChain
    .catch(() => undefined)
    .then(() => withTimeout(task().then(() => true), false))
  persistChain = run
  return run
}

function dbPut(key: string, value: unknown): Promise<boolean> {
  return enqueuePersist(() => db.settings.put({ key, value }))
}

function dbDelete(key: string): Promise<boolean> {
  return enqueuePersist(() => db.settings.delete(key))
}

async function dbGet(key: string): Promise<unknown> {
  await persistChain.catch(() => undefined)
  const row = await withTimeout(db.settings.get(key), undefined)
  return row?.value
}

/** Resolves once every queued Dexie lock write has settled (tests and callers that need durability). */
export async function flushLockPersistence(): Promise<void> {
  await persistChain.catch(() => undefined)
}

/** Result of the most recent writeAppLockConfig/clearAppLockConfig across localStorage and Dexie. */
export function awaitLastLockWrite(): Promise<LockWriteResult> {
  return lastLockWrite
}

type LsRead = { ok: true; value: string | null } | { ok: false }

function lsGet(key: string): LsRead {
  try {
    const store = globalThis.localStorage
    if (!store) return { ok: false }
    return { ok: true, value: store.getItem(key) }
  } catch {
    return { ok: false }
  }
}

function lsSet(key: string, value: string): boolean {
  try {
    const store = globalThis.localStorage
    if (!store) return false
    store.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function lsRemove(key: string): boolean {
  try {
    const store = globalThis.localStorage
    if (!store) return false
    store.removeItem(key)
    return true
  } catch {
    return false
  }
}

function probeLocalStorage(): boolean {
  if (!lsSet(LS_PROBE_KEY, '1')) return false
  return lsRemove(LS_PROBE_KEY)
}

function scheduleNativeMirror(reason: string): void {
  if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
    void import('./native/vault').then((m) => m.scheduleVaultMirror(reason)).catch(() => {})
  }
}

function sanitizeAttempts(v: unknown): LockAttemptState | null {
  if (!isRecord(v)) return null
  const a = Number(v.failedPinAttempts)
  const u = Number(v.pinCooldownUntil)
  return {
    failedPinAttempts: Number.isFinite(a) && a > 0 ? Math.min(Math.floor(a), MAX_TRACKED_ATTEMPTS) : 0,
    pinCooldownUntil: Number.isFinite(u) && u > 0 ? u : 0,
  }
}

function readStoredAttempts(): LockAttemptState | null {
  const r = lsGet(APP_LOCK_ATTEMPTS_KEY)
  if (!r.ok || !r.value) return null
  try {
    return sanitizeAttempts(JSON.parse(r.value))
  } catch {
    return null
  }
}

function mergeAttempts(src: LockAttemptState | null): void {
  if (!src) return
  failedPinAttempts = Math.max(failedPinAttempts, src.failedPinAttempts)
  pinCooldownUntil = Math.max(pinCooldownUntil, src.pinCooldownUntil)
}

// A clock change can never stretch a persisted cooldown past the longest real step.
function clampCooldown(now: number): void {
  if (pinCooldownUntil > now + MAX_COOLDOWN_MS) pinCooldownUntil = now + MAX_COOLDOWN_MS
}

function persistAttemptState(): void {
  if (failedPinAttempts === 0 && pinCooldownUntil === 0) return
  const state: LockAttemptState = { failedPinAttempts, pinCooldownUntil }
  lsSet(APP_LOCK_ATTEMPTS_KEY, JSON.stringify(state))
  void dbPut(APP_LOCK_ATTEMPTS_DB_KEY, state)
}

function clearAttemptState(): void {
  failedPinAttempts = 0
  pinCooldownUntil = 0
  attemptsEpoch += 1
  lsRemove(APP_LOCK_ATTEMPTS_KEY)
  void dbDelete(APP_LOCK_ATTEMPTS_DB_KEY)
}

/** Pulls PIN attempt state from localStorage and Dexie into memory (maximum wins) and re-persists it. */
export async function hydrateLockAttempts(now = Date.now()): Promise<LockAttemptState> {
  const epoch = attemptsEpoch
  mergeAttempts(readStoredAttempts())
  const fromDb = sanitizeAttempts(await dbGet(APP_LOCK_ATTEMPTS_DB_KEY))
  // A successful unlock while Dexie was being read must not resurrect the old counter.
  if (epoch === attemptsEpoch) mergeAttempts(fromDb)
  clampCooldown(now)
  persistAttemptState()
  return { failedPinAttempts, pinCooldownUntil }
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
  mergeAttempts(readStoredAttempts())
  clampCooldown(now)
  return Math.max(0, pinCooldownUntil - now)
}

export async function verifyPin(pin: string, config = readAppLockConfig(), now = Date.now()): Promise<{ ok: boolean; cooldownMs?: number; message?: string }> {
  // Reconcile with localStorage and Dexie first so a reload or a second tab cannot reset the counter.
  const epoch = attemptsEpoch
  mergeAttempts(readStoredAttempts())
  const fromDb = sanitizeAttempts(await dbGet(APP_LOCK_ATTEMPTS_DB_KEY))
  if (epoch === attemptsEpoch) mergeAttempts(fromDb)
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
    clearAttemptState()
    return { ok: true }
  }
  failedPinAttempts = Math.min(failedPinAttempts + 1, MAX_TRACKED_ATTEMPTS)
  if (failedPinAttempts >= MAX_PIN_ATTEMPTS) {
    const step = Math.min(failedPinAttempts - MAX_PIN_ATTEMPTS, 3)
    const wait = COOLDOWN_BASE_MS * 2 ** step
    pinCooldownUntil = now + wait
    persistAttemptState()
    return { ok: false, cooldownMs: wait, message: `Too many tries. Wait ${Math.ceil(wait / 1000)}s and try again.` }
  }
  persistAttemptState()
  const left = MAX_PIN_ATTEMPTS - failedPinAttempts
  return { ok: false, message: `Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left.` }
}

function normalizeAppLockConfig(value: unknown): AppLockConfig {
  if (!isRecord(value)) return { ...DEFAULT_APP_LOCK }
  const p = value as Partial<AppLockConfig>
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
}

/** Parses a stored config string; `corrupted` is true for unreadable JSON or a non object value. */
function parseStoredConfig(raw: string | null): { config: AppLockConfig; corrupted: boolean } {
  if (!raw) return { config: { ...DEFAULT_APP_LOCK }, corrupted: false }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { config: { ...DEFAULT_APP_LOCK }, corrupted: true }
    return { config: normalizeAppLockConfig(parsed), corrupted: false }
  } catch {
    return { config: { ...DEFAULT_APP_LOCK }, corrupted: true }
  }
}

export function readAppLockConfig(): AppLockConfig {
  const r = lsGet(APP_LOCK_KEY)
  const raw = r.ok && r.value ? r.value : fallbackConfigRaw
  return parseStoredConfig(raw).config
}

function notifyLockChange(): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCK_CHANGE_EVENT))
  }
}

/** Writes a config to localStorage (or the in-memory fallback when blocked) without touching Dexie. */
function storeConfigLocally(config: AppLockConfig): boolean {
  const serialized = JSON.stringify(config)
  const ok = lsSet(APP_LOCK_KEY, serialized)
  fallbackConfigRaw = ok ? null : serialized
  return ok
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
  const remove = merged.scope === 'off' && !hasFactor
  let localOk: boolean
  let dbWrite: Promise<boolean>
  if (remove) {
    localOk = lsRemove(APP_LOCK_KEY)
    fallbackConfigRaw = null
    dbWrite = dbDelete(APP_LOCK_DB_KEY)
  } else {
    localOk = storeConfigLocally(merged)
    dbWrite = dbPut(APP_LOCK_DB_KEY, normalizeAppLockConfig(merged))
  }
  lastLockWrite = dbWrite.then((indexedDb) => ({ localStorage: localOk, indexedDb, saved: localOk || indexedDb }))
  void dbWrite.then(() => scheduleNativeMirror('app-lock-changed'))
  notifyLockChange()
  return readAppLockConfig()
}

export function clearAppLockConfig(): AppLockConfig {
  resetLockMemoryState()
  const localOk = lsRemove(APP_LOCK_KEY)
  const dbWrite = dbDelete(APP_LOCK_DB_KEY)
  lastLockWrite = dbWrite.then((indexedDb) => ({ localStorage: localOk, indexedDb, saved: localOk || indexedDb }))
  void dbWrite.then(() => scheduleNativeMirror('app-lock-cleared'))
  notifyLockChange()
  return { ...DEFAULT_APP_LOCK }
}

async function hydrateOnce(): Promise<AppLockHydration> {
  const storageAvailable = probeLocalStorage()
  const before = lsGet(APP_LOCK_KEY)
  const localRaw = before.ok ? before.value : null
  const local = parseStoredConfig(localRaw)
  const dbConfig = normalizeAppLockConfig(await dbGet(APP_LOCK_DB_KEY))

  // Something wrote the lock while Dexie was being read: that newer write wins, skip reconciling.
  const after = lsGet(APP_LOCK_KEY)
  const untouched = (after.ok ? after.value : null) === localRaw

  if (untouched) {
    const localMissing = !localRaw || local.corrupted
    // A real lock in Dexie with an explicit "off" in localStorage is a tamper signal (one devtools line used to
    // disable the lock for good). Dexie is written in the same operation as localStorage by writeAppLockConfig,
    // so a genuine disable moves both; only a forged/stale localStorage value looks like this. Fail closed.
    const dbHasFactor = Boolean(dbConfig.credentialId) || Boolean(dbConfig.pinHash && dbConfig.pinSalt)
    const tamperedOff = !localMissing && local.config.scope === 'off' && dbConfig.scope !== 'off' && dbHasFactor
    if ((localMissing || tamperedOff) && dbConfig.scope !== 'off') {
      // localStorage was evicted, emptied or corrupted while Dexie still holds an active lock.
      const restoredToStorage = storageAvailable && storeConfigLocally(dbConfig)
      if (!restoredToStorage) fallbackConfigRaw = JSON.stringify(dbConfig)
      if (restoredToStorage) recoveredThisSession = true
      notifyLockChange()
    } else if (local.config.scope !== 'off' && JSON.stringify(local.config) !== JSON.stringify(dbConfig)) {
      // localStorage is the source of truth while it holds a lock: repair a missing or stale Dexie copy.
      void dbPut(APP_LOCK_DB_KEY, local.config)
    }
  }

  await hydrateLockAttempts()
  return { config: readAppLockConfig(), recovered: recoveredThisSession, storageAvailable }
}

/**
 * Reconciles the lock config between localStorage and Dexie on mount. Restores an active lock from Dexie
 * when localStorage was evicted, emptied or corrupted, and syncs the PIN attempt counter from both stores.
 */
export function hydrateAppLockConfig(): Promise<AppLockHydration> {
  if (hydrateInFlight) return hydrateInFlight
  const run = hydrateOnce().finally(() => {
    if (hydrateInFlight === run) hydrateInFlight = null
  })
  hydrateInFlight = run
  return run
}

/** Boot check for App.tsx: true when the whole app must stay locked. Never throws. */
export async function resolveAppLockAtBoot(): Promise<boolean> {
  try {
    const res = await hydrateAppLockConfig()
    return isScopeLocked('app', res.config)
  } catch {
    // Fail closed: hydration failed, so trust localStorage only when it proves there is no app lock.
    // Unreadable/blocked or corrupted storage counts as a lock (a forged "off" still has a Dexie copy).
    try {
      const local = lsGet(APP_LOCK_KEY)
      if (!local.ok) return true
      const { config, corrupted } = parseStoredConfig(local.value)
      return corrupted || config.scope === 'app'
    } catch {
      return true
    }
  }
}

/** Probes whether localStorage and IndexedDB (Dexie db.settings) both accept writes on this browser. */
export async function checkLockStorageHealth(): Promise<LockStorageHealth> {
  const localOk = probeLocalStorage()
  const indexedDbOk = await withTimeout(
    (async () => {
      await db.settings.put({ key: DB_PROBE_KEY, value: Date.now() })
      await db.settings.delete(DB_PROBE_KEY)
      return true
    })(),
    false,
  )
  return { localStorage: localOk, indexedDb: indexedDbOk, storageAvailable: localOk && indexedDbOk, canPersist: localOk || indexedDbOk }
}

/**
 * Restores a lock config recovered from the native vault into localStorage and Dexie. A newer lock that
 * is already on the device wins. Returns the active config, or null when the vault copy holds no lock.
 */
export async function restoreAppLockConfigFromVault(value: unknown): Promise<AppLockConfig | null> {
  if (!isRecord(value)) return null
  const incoming = normalizeAppLockConfig(value)
  if (incoming.scope === 'off') return null
  const current = readAppLockConfig()
  if (current.scope !== 'off' && current.updatedAt >= incoming.updatedAt) {
    await dbPut(APP_LOCK_DB_KEY, current)
    return current
  }
  storeConfigLocally(incoming)
  await dbPut(APP_LOCK_DB_KEY, incoming)
  notifyLockChange()
  return readAppLockConfig()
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
  // A verified unlock (PIN or biometrics) is the only thing besides turning the lock off that resets attempts.
  clearAttemptState()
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
