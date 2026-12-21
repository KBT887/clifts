import { currentDemoUrls, demoDisclosureText, demoFor, formGuideJsonUrl, formGuideManifest, formGuideUrlsManifestUrl, hasFormGuide, type LiftDemoSource } from '../data/demos'
import type { CoachChoice } from '../db/settings'
import { coachArtUrl, FEMALE_KIT_COUNT, MALE_KIT_COUNT } from './coach'

export { demoDisclosureText }

export const DEMO_CACHE_NAME = 'lift-demos'
export const FORM_GUIDE_META_CACHE = 'form-guides-meta'
export const COACH_ART_CACHE_NAME = 'coach-art-v2'
export const MAX_DEMO_REPS = 3
/** Maximum distinct lifts retained in `lift-demos` (24 lifts = 48 files, safely under Workbox's 60-entry backstop). */
export const MAX_CACHED_DEMO_LIFTS = 24
export const DEMO_LRU_KEY = 'clifts.demoLastUsed'

type NavigatorWithConnection = { connection?: { saveData?: boolean }; serviceWorker?: { controller?: unknown } }

export function isDataSaverOn(nav?: NavigatorWithConnection): boolean {
  const target = nav ?? (typeof navigator !== 'undefined' ? (navigator as Navigator & NavigatorWithConnection) : undefined)
  return target?.connection?.saveData === true
}

/** A lift is "new" until at least one logged set for it exists in finished/imported history. */
export function isNewLiftForDemo(liftId: string, liftsWithHistory: ReadonlySet<string> | readonly string[]): boolean {
  if (liftsWithHistory instanceof Set) return !liftsWithHistory.has(liftId)
  return !(liftsWithHistory as readonly string[]).includes(liftId)
}

/** Whether the Load / Form switch and Watch form button appear for the current lift. */
export function canShowStageForm(hasClip: boolean, showCoach: boolean, dataSaver: boolean): boolean {
  return hasClip && showCoach && !dataSaver
}

/** Returns true if the player should rewind and play another rep after `completedReps` finishes (plays 3 reps total). */
export function shouldContinueAfterRep(completedReps: number): boolean {
  return completedReps < MAX_DEMO_REPS
}

function readDemoLru(): Record<string, string> {
  try {
    const raw = globalThis.localStorage?.getItem(DEMO_LRU_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

function writeDemoLru(map: Record<string, string>): void {
  try {
    globalThis.localStorage?.setItem(DEMO_LRU_KEY, JSON.stringify(map))
  } catch {
    // Non-fatal under blocked storage.
  }
}

/** Extracts the lift id from a hashed demo or 3D form guide pathname (e.g. `/demos/fg_barbell_bench_press_wrists_ok.abc12345.webp`). */
export function liftIdFromDemoPathname(pathname: string): string | null {
  const m = pathname.match(/^\/demos\/([^/.]+)\.[^/]+\.(?:mp4|webp)$/)
  if (!m) return null
  const stem = m[1]
  if (!stem.startsWith('fg_')) return stem
  const fgIds = Object.keys(formGuideManifest()).sort((a, b) => b.length - a.length)
  for (const id of fgIds) {
    if (stem.startsWith(`fg_${id}_`)) return id
  }
  const stripped = stem.slice(3).replace(/_(?:stage|rep|orbit|chest|upper_chest|triceps|angle|upper_back|quads|posterior|hamstrings|shoulders|glutes|biceps|lats|[a-z0-9]+_(?:ok|err))$/, '')
  return stripped || stem
}

/** Records a lift demo as recently used so LRU eviction preserves active routine lifts. */
export function touchDemoLru(liftId: string, nowIso: string = new Date().toISOString()): void {
  if (!liftId) return
  const map = readDemoLru()
  map[liftId] = nowIso
  writeDemoLru(map)
}

export type WarmDemoResult = 'ok' | 'skipped' | 'unavailable' | 'failed'

const inFlight = new Map<string, Promise<WarmDemoResult>>()

async function cacheWholeFile(cache: Cache, url: string): Promise<boolean> {
  const existing = await cache.match(url)
  if (existing) return true
  try {
    await cache.add(url)
    return true
  } catch {
    return false
  }
}

/**
 * Warms a lift's poster and video in Cache Storage (`lift-demos`) via whole-file `cache.add` (HTTP 200, never 206).
 * Deduplicates concurrent calls for the same video URL so first play is 1 download, not 2.
 */
export function warmLiftDemo(
  src: LiftDemoSource,
  options?: { force?: boolean; cacheStorage?: CacheStorage; nav?: NavigatorWithConnection },
): Promise<WarmDemoResult> {
  if (!options?.force && isDataSaverOn(options?.nav)) return Promise.resolve('skipped')
  const storage = options?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined)
  if (!storage) return Promise.resolve('unavailable')

  const liftId = liftIdFromDemoPathname(src.video)
  if (liftId) touchDemoLru(liftId)

  const key = `${src.video}|${options?.cacheStorage ? 'custom' : 'global'}`
  const existing = inFlight.get(key)
  if (existing) return existing

  const task = (async (): Promise<WarmDemoResult> => {
    try {
      const cache = await storage.open(DEMO_CACHE_NAME)
      const metaUrl = liftId ? formGuideJsonUrl(liftId) : undefined
      // Fetch poster, video, and optional Form Guide JSON together; video success gates playback.
      const jobs: Promise<unknown>[] = [cacheWholeFile(cache, src.poster), cacheWholeFile(cache, src.video)]
      if (metaUrl) {
        jobs.push(
          storage
            .open(FORM_GUIDE_META_CACHE)
            .then((mc) => cacheWholeFile(mc, metaUrl))
            .catch(() => false),
        )
      }
      const results = await Promise.all(jobs)
      return results[1] ? 'ok' : 'failed'
    } catch {
      return 'unavailable'
    } finally {
      inFlight.delete(key)
    }
  })()

  inFlight.set(key, task)
  return task
}

/** Warms all lifts in the current workout that have a demo clip. Skips automatically under Data Saver. */
export async function warmWorkoutDemos(
  liftIds: readonly string[],
  options?: { force?: boolean; cacheStorage?: CacheStorage; nav?: NavigatorWithConnection },
): Promise<void> {
  if (!options?.force && isDataSaverOn(options?.nav)) return
  const seen = new Set<string>()
  const tasks: Promise<WarmDemoResult>[] = []
  for (const id of liftIds) {
    if (seen.has(id)) continue
    seen.add(id)
    const src = demoFor(id)
    if (src) tasks.push(warmLiftDemo(src, options))
  }
  await Promise.allSettled(tasks)
}

/**
 * Deletes cached entries in `lift-demos` whose pathname is no longer in the current build manifest,
 * then enforces the app-owned LRU lift cap (`maxLifts`, default 24 lifts) so Cache Storage stays bounded
 * even when `warmLiftDemo` writes directly via `cache.add()`.
 */
export async function pruneStaleDemoCache(
  validUrls?: ReadonlySet<string>,
  cacheStorage?: CacheStorage,
  maxLifts: number = MAX_CACHED_DEMO_LIFTS,
  fetchImpl?: typeof fetch,
): Promise<number> {
  const storage = cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined)
  if (!storage) return 0
  try {
    if (typeof storage.has === 'function' && !(await storage.has(DEMO_CACHE_NAME))) return 0
    const cache = await storage.open(DEMO_CACHE_NAME)
    const keys = await cache.keys()
    const valid = new Set(validUrls ?? currentDemoUrls())
    let keepUnknownFg = false
    if (!validUrls && keys.some((req) => new URL(req.url, 'http://localhost').pathname.startsWith('/demos/fg_'))) {
      const urlsJson = formGuideUrlsManifestUrl()
      const fetcher = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
      if (urlsJson && fetcher) {
        try {
          const res = await fetcher(urlsJson)
          if (res.ok) {
            const list: unknown = await res.json()
            if (Array.isArray(list)) {
              for (const u of list) {
                if (typeof u === 'string') valid.add(u)
              }
            }
          } else {
            keepUnknownFg = true
          }
        } catch {
          keepUnknownFg = true
        }
      } else {
        keepUnknownFg = true
      }
    }
    let deleted = 0
    const remainingByLift = new Map<string, Request[]>()

    for (const req of keys) {
      const pathname = new URL(req.url, 'http://localhost').pathname
      const liftId = liftIdFromDemoPathname(pathname)
      if (!valid.has(pathname)) {
        if (keepUnknownFg && pathname.startsWith('/demos/fg_') && liftId && hasFormGuide(liftId)) {
          // Offline or manifest fetch unavailable: retain cached files for lifts still present in this build.
        } else {
          if (await cache.delete(req)) deleted += 1
          continue
        }
      }
      if (liftId) {
        const list = remainingByLift.get(liftId)
        if (list) list.push(req)
        else remainingByLift.set(liftId, [req])
      }
    }

    if (remainingByLift.size > maxLifts) {
      const lru = readDemoLru()
      const ranked = [...remainingByLift.keys()].sort((a, b) => (lru[b] ?? '').localeCompare(lru[a] ?? '') || a.localeCompare(b))
      const evictIds = ranked.slice(Math.max(0, maxLifts))
      for (const id of evictIds) {
        for (const req of remainingByLift.get(id) ?? []) {
          if (await cache.delete(req)) deleted += 1
        }
        delete lru[id]
      }
      writeDemoLru(lru)
    }

    return deleted
  } catch {
    return 0
  }
}

/**
 * Gently warms runtime-cached coach kit WebPs for the user's chosen coach at idle via `fetch`,
 * so the service worker's `coach-art` route caches and tracks expiration. Skips under Data Saver or without an active SW.
 */
export async function warmCoachArt(
  choice: CoachChoice = 'both',
  options?: { nav?: NavigatorWithConnection; fetchImpl?: typeof fetch; available?: readonly string[] },
): Promise<number> {
  const nav = options?.nav ?? (typeof navigator !== 'undefined' ? (navigator as Navigator & NavigatorWithConnection) : undefined)
  if (isDataSaverOn(nav)) return 0
  if (!options?.fetchImpl && !nav?.serviceWorker?.controller) return 0
  const fetcher = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetcher) return 0

  const ids: string[] = []
  if (choice === 'male' || choice === 'both') {
    for (let i = 1; i <= MALE_KIT_COUNT; i++) ids.push(`m-kit${i}`)
  }
  if (choice === 'female' || choice === 'both') {
    for (let i = 1; i <= FEMALE_KIT_COUNT; i++) ids.push(`f-kit${i}`)
  }
  const urls = ids.map((id) => coachArtUrl(id, options?.available)).filter((u): u is string => u !== null)
  let warmed = 0
  await Promise.allSettled(
    urls.map(async (url) => {
      const res = await fetcher(url)
      if (res.ok) warmed += 1
    }),
  )
  return warmed
}
