import { currentDemoUrls, demoDisclosureText, demoFor, type LiftDemoSource } from '../data/demos'

export { demoDisclosureText }

export const DEMO_CACHE_NAME = 'lift-demos'
export const MAX_DEMO_REPS = 3

type NavigatorWithConnection = { connection?: { saveData?: boolean } }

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

  const key = `${src.video}|${options?.cacheStorage ? 'custom' : 'global'}`
  const existing = inFlight.get(key)
  if (existing) return existing

  const task = (async (): Promise<WarmDemoResult> => {
    try {
      const cache = await storage.open(DEMO_CACHE_NAME)
      // Fetch poster and video as whole files together; video success gates playback.
      const [, videoOk] = await Promise.all([cacheWholeFile(cache, src.poster), cacheWholeFile(cache, src.video)])
      return videoOk ? 'ok' : 'failed'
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

/** Deletes cached entries in `lift-demos` whose pathname is no longer in the current build manifest. */
export async function pruneStaleDemoCache(
  validUrls?: ReadonlySet<string>,
  cacheStorage?: CacheStorage,
): Promise<number> {
  const storage = cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined)
  if (!storage) return 0
  try {
    if (typeof storage.has === 'function' && !(await storage.has(DEMO_CACHE_NAME))) return 0
    const cache = await storage.open(DEMO_CACHE_NAME)
    const keys = await cache.keys()
    const valid = validUrls ?? currentDemoUrls()
    let deleted = 0
    for (const req of keys) {
      const pathname = new URL(req.url, 'http://localhost').pathname
      if (!valid.has(pathname)) {
        if (await cache.delete(req)) deleted += 1
      }
    }
    return deleted
  } catch {
    return 0
  }
}
