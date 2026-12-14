// Lazy-only storage quota health helper; never imported in the cold entry bundle.
import { COACH_ART_CACHE_NAME, DEMO_CACHE_NAME, pruneStaleDemoCache } from './demoCache'

export type StorageLevel = 'ok' | 'watch' | 'critical' | 'unknown'

export interface StorageHealth {
  level: StorageLevel
  usage: number | null
  quota: number | null
  free: number | null
  ratio: number | null
  persisted: boolean | null
  detail?: { indexedDB?: number; caches?: number }
}

const WATCH_RATIO = 0.7
const CRITICAL_RATIO = 0.9
const CRITICAL_FREE_BYTES = 50 * 1024 * 1024
const SAFETY_MARGIN_BYTES = 20 * 1024 * 1024
export const STORAGE_CHECKED_KEY = 'clifts.storageCheckedAt'
const ONE_DAY_MS = 24 * 60 * 60 * 1000

export async function readStorageHealth(nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined): Promise<StorageHealth> {
  const persisted = (await nav?.storage?.persisted?.().catch(() => null)) ?? null
  const est = await nav?.storage?.estimate?.().catch(() => null)
  if (!est?.quota || est.usage === undefined) {
    return { level: 'unknown', usage: null, quota: null, free: null, ratio: null, persisted }
  }
  const ratio = est.usage / est.quota
  const free = Math.max(0, est.quota - est.usage)
  const level: StorageLevel = ratio >= CRITICAL_RATIO || free < CRITICAL_FREE_BYTES ? 'critical' : ratio >= WATCH_RATIO ? 'watch' : 'ok'
  const details = (est as StorageEstimate & { usageDetails?: Record<string, number> }).usageDetails
  return {
    level,
    usage: est.usage,
    quota: est.quota,
    free,
    ratio,
    persisted,
    detail: details ? { indexedDB: details.indexedDB, caches: details.caches } : undefined,
  }
}

/** True when free quota comfortably fits `bytes` plus headroom, or when the browser cannot report an estimate (never blocks on unknown). */
export async function canStore(bytes: number, nav?: Navigator): Promise<boolean> {
  const h = await readStorageHealth(nav)
  return h.free === null || h.free > bytes * 2 + SAFETY_MARGIN_BYTES
}

/**
 * Frees re-downloadable runtime caches only (lift-demos LRU trim first, then coach-art if still critical).
 * Never touches IndexedDB user records. Returns estimated bytes freed (0 when unavailable).
 */
export async function relieveCachePressure(
  options?: { nav?: Navigator; cacheStorage?: CacheStorage },
): Promise<number> {
  const before = await readStorageHealth(options?.nav)
  const storage = options?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined)
  if (!storage) return 0

  // First trim lift-demos down to the 6 most recently used lifts.
  await pruneStaleDemoCache(undefined, storage, 6)
  const afterDemos = await readStorageHealth(options?.nav)
  if (afterDemos.level === 'critical') {
    await storage.delete(DEMO_CACHE_NAME).catch(() => false)
    await storage.delete(COACH_ART_CACHE_NAME).catch(() => false)
  }
  const after = await readStorageHealth(options?.nav)
  if (before.usage === null || after.usage === null) return 0
  return Math.max(0, before.usage - after.usage)
}

/** Runs at most once per 24h at idle: relieves re-downloadable cache pressure if storage is critical. */
export async function runDailyStorageCheck(nowMs: number = Date.now()): Promise<StorageHealth> {
  try {
    const prev = Number(globalThis.localStorage?.getItem(STORAGE_CHECKED_KEY) ?? '0')
    if (Number.isFinite(prev) && prev > 0 && nowMs - prev < ONE_DAY_MS) {
      return readStorageHealth()
    }
    globalThis.localStorage?.setItem(STORAGE_CHECKED_KEY, String(nowMs))
  } catch {
    // Non-fatal under blocked storage.
  }
  const health = await readStorageHealth()
  if (health.level === 'critical') {
    await relieveCachePressure()
    return readStorageHealth()
  }
  return health
}

export function formatMb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`
}

// --- Native shell detection & haptics (co-located in existing lazy storageHealth chunk: 0 extra precache entries, 0 kB entry JS) ---

export type NativePlatform = 'ios' | 'android' | 'web'
export type HapticImpactStyle = 'light' | 'medium' | 'heavy'
export type HapticNotificationType = 'success' | 'warning' | 'error'

export interface HapticsDriver {
  selection: () => void | Promise<void>
  impact: (style: HapticImpactStyle) => void | Promise<void>
  notification: (type: HapticNotificationType) => void | Promise<void>
}

interface HostWithCapacitor {
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string }
}

let testPlatformOverride: NativePlatform | null = null
let shellInitPromise: Promise<void> | null = null

export function setNativePlatformForTests(platform: NativePlatform | null): void {
  testPlatformOverride = platform
  shellInitPromise = null
}

/** True when running inside the Capacitor iOS or Android native shell. */
export function isNativeApp(host: unknown = typeof globalThis !== 'undefined' ? globalThis : undefined): boolean {
  if (testPlatformOverride !== null) return testPlatformOverride !== 'web'
  const cap = (host as HostWithCapacitor | undefined)?.Capacitor
  try {
    return cap?.isNativePlatform?.() === true
  } catch {
    return false
  }
}

/** Returns 'ios', 'android', or 'web'. */
export function getNativePlatform(host: unknown = typeof globalThis !== 'undefined' ? globalThis : undefined): NativePlatform {
  if (testPlatformOverride !== null) return testPlatformOverride
  if (!isNativeApp(host)) return 'web'
  const raw = (host as HostWithCapacitor | undefined)?.Capacitor?.getPlatform?.()
  return raw === 'ios' || raw === 'android' ? raw : 'web'
}

/** Idempotent native runtime initializer called lazily from src/db/boot.ts. */
export function initNativeShell(): Promise<void> {
  if (!isNativeApp()) return Promise.resolve()
  if (shellInitPromise) return shellInitPromise
  const platform = getNativePlatform()
  if (platform === 'web') return Promise.resolve()
  shellInitPromise = (async () => {
    if (typeof document !== 'undefined') document.documentElement.dataset.native = platform
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('appinstalled'))
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
      const { loadAndBootstrapCapacitor } = await import('./native/plugins')
      await loadAndBootstrapCapacitor(platform)
    }
  })().catch(() => {
    shellInitPromise = null
  })
  return shellInitPromise
}

const IMPACT_MS: Record<HapticImpactStyle, number> = { light: 10, medium: 16, heavy: 24 }
const NOTIFY_MS: Record<HapticNotificationType, number[]> = {
  success: [200, 100, 200],
  warning: [120, 80, 120],
  error: [60, 40, 60, 40, 60],
}

function webVibrate(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Unsupported or blocked by browser gesture policy.
  }
}

const webHapticsDriver: HapticsDriver = {
  selection: () => webVibrate(10),
  impact: (style) => webVibrate(IMPACT_MS[style]),
  notification: (type) => webVibrate(NOTIFY_MS[type]),
}

let customHaptics: HapticsDriver | null = null
export const setHapticsDriver = (driver: HapticsDriver | null): void => {
  customHaptics = driver
}
export const getHapticsDriver = (): HapticsDriver => customHaptics ?? webHapticsDriver

function fireHaptic(fn: () => void | Promise<void>): void {
  try {
    const out = fn()
    if (out && typeof (out as Promise<void>).catch === 'function') void (out as Promise<void>).catch(() => {})
  } catch {
    // Never interrupt gestures or workouts on haptic errors.
  }
}

export const hapticSelection = (): void => fireHaptic(() => getHapticsDriver().selection())
export const hapticImpact = (style: HapticImpactStyle = 'medium'): void => fireHaptic(() => getHapticsDriver().impact(style))
export const hapticNotification = (type: HapticNotificationType = 'success'): void => fireHaptic(() => getHapticsDriver().notification(type))
