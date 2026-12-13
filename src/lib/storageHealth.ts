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
