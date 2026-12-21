import { DAILY_COACH_STORAGE_KEY } from './coach'
import { waitForInstalledWorker, type SwContainerLike, type SwRegistrationLike, type SwWorkerLike } from './swUpdate'

/** sessionStorage key: when the last automatic update reload happened (loop guard). */
export const LAUNCH_UPDATE_KEY = 'clifts.launchUpdateAt'
/** Auto-update only starts inside this window after a cold launch or a resume, so it never yanks a screen in use. */
export const LAUNCH_UPDATE_WINDOW_MS = 8_000
/** A resume only counts when the app was hidden at least this long. */
export const RESUME_AFTER_HIDDEN_MS = 30_000
/** Upper bound for `registration.update()` (fetching sw.js) on slow gym networks. */
export const LAUNCH_UPDATE_CHECK_TIMEOUT_MS = 2_500
/** How long a launch waits, with no screen, for a new build that is still downloading before leaving it for later. */
export const LAUNCH_INSTALL_WAIT_MS = 1_500
/** Reload anyway if `controllerchange` never arrives after SKIP_WAITING. */
export const LAUNCH_RELOAD_FALLBACK_MS = 3_000
/** Never auto-reload again within this time of the last automatic update reload. */
export const LAUNCH_LOOP_GUARD_MS = 60_000

export type LaunchUpdateResult =
  | 'busy'
  | 'disposed'
  | 'expired'
  | 'offline'
  | 'loop-guard'
  | 'blocked'
  | 'no-registration'
  | 'first-install'
  | 'no-update'
  | 'downloading'
  | 'updated'

export interface LaunchUpdateOptions {
  sw?: SwContainerLike | null
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null
  storage?: (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null
  now?: () => number
  reload?: () => void
  isOnline?: () => boolean
  /** Cold launch start on the `now()` clock. Defaults to navigation start (Date.now() - performance.now()). */
  launchedAt?: number
  /** True while a live workout is open or the active session has logged sets. May be async (IndexedDB read). */
  isBlocked?: () => boolean | Promise<boolean>
  /** Show (true) or hide (false) the launch update screen. */
  onApplying?: (applying: boolean) => void
  /** Run the cold-launch check right away (default true). */
  checkOnStart?: boolean
  windowMs?: number
  resumeAfterHiddenMs?: number
  updateCheckTimeoutMs?: number
  installWaitMs?: number
  reloadFallbackMs?: number
  loopGuardMs?: number
}

export interface LaunchUpdateController {
  /** Runs one launch check whose window started at `windowStart` (defaults to now). */
  check: (windowStart?: number) => Promise<LaunchUpdateResult>
  dispose: () => void
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)))

function defaultStorage(): (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/**
 * Cold launch / resume auto-update for the installed PWA:
 * within the first 8 s after a cold launch (or a resume after >= 30 s hidden), when online and no workout is live,
 * asks the browser for a newer sw.js. Once a new build is downloaded (waiting, or installed within 1.5 s, with no screen
 * during the download) and an older one controls the page (so never on first install), shows the launch update screen,
 * activates it with SKIP_WAITING and reloads once.
 * A sessionStorage timestamp stops any reload loop; a failed or slow check falls back to the Update ready banner.
 */
export function createLaunchUpdater(options: LaunchUpdateOptions = {}): LaunchUpdateController {
  const sw =
    options.sw !== undefined
      ? options.sw
      : typeof navigator !== 'undefined'
        ? ((navigator.serviceWorker as unknown as SwContainerLike | undefined) ?? null)
        : null
  const doc = options.doc !== undefined ? options.doc : typeof document !== 'undefined' ? document : null
  const storage = options.storage !== undefined ? options.storage : defaultStorage()
  const now = options.now ?? (() => Date.now())
  const reload = options.reload ?? (() => window.location.reload())
  const isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const isBlocked = options.isBlocked ?? (() => false)
  const onApplying = options.onApplying ?? (() => {})
  const windowMs = options.windowMs ?? LAUNCH_UPDATE_WINDOW_MS
  const resumeAfterHiddenMs = options.resumeAfterHiddenMs ?? RESUME_AFTER_HIDDEN_MS
  const updateCheckTimeoutMs = options.updateCheckTimeoutMs ?? LAUNCH_UPDATE_CHECK_TIMEOUT_MS
  const installWaitMs = options.installWaitMs ?? LAUNCH_INSTALL_WAIT_MS
  const reloadFallbackMs = options.reloadFallbackMs ?? LAUNCH_RELOAD_FALLBACK_MS
  const loopGuardMs = options.loopGuardMs ?? LAUNCH_LOOP_GUARD_MS
  const launchedAt =
    options.launchedAt ?? now() - (typeof performance !== 'undefined' && performance.now ? performance.now() : 0)

  let disposed = false
  let running = false
  let applying = false
  let hiddenAt: number | null = null

  const blocked = async () => {
    try {
      return Boolean(await isBlocked())
    } catch {
      return true // Unknown workout state: stay out of the way.
    }
  }

  const guardFresh = () => {
    try {
      const last = Number(storage?.getItem(LAUNCH_UPDATE_KEY))
      return last > 0 && Math.abs(now() - last) < loopGuardMs
    } catch {
      return false
    }
  }

  const activate = (worker: SwWorkerLike, container: SwContainerLike) =>
    new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        container.removeEventListener('controllerchange', finish)
        reload()
        resolve()
      }
      const timer = setTimeout(finish, reloadFallbackMs)
      container.addEventListener('controllerchange', finish)
      try {
        storage?.setItem(LAUNCH_UPDATE_KEY, String(now()))
        storage?.removeItem?.(DAILY_COACH_STORAGE_KEY)
      } catch {
        // Private mode without storage: the 60 s guard cannot persist, but the reload below still happens once.
      }
      try {
        worker.postMessage({ type: 'SKIP_WAITING' })
      } catch {
        finish()
      }
    })

  const run = async (windowStart: number): Promise<LaunchUpdateResult> => {
    const deadline = windowStart + windowMs
    if (!sw) return 'no-registration'
    if (!isOnline()) return 'offline'
    if (guardFresh()) return 'loop-guard'
    if (now() >= deadline) return 'expired'
    if (await blocked()) return 'blocked'

    let reg: SwRegistrationLike | undefined
    try {
      reg = await Promise.race([Promise.resolve(sw.getRegistration()), sleep(1_000).then(() => undefined)])
    } catch {
      reg = undefined
    }
    if (disposed) return 'disposed'
    if (!reg) return 'no-registration'
    if (!sw.controller) return 'first-install'

    if (!reg.waiting) {
      try {
        await Promise.race([
          Promise.resolve(reg.update()).catch(() => {}),
          sleep(Math.min(updateCheckTimeoutMs, deadline - now())),
        ])
      } catch {
        // Treated as no update; the banner still catches it later.
      }
    }
    if (disposed) return 'disposed'
    let worker: SwWorkerLike | null = reg.waiting
    if (!worker && reg.installing) {
      // The screen only ever covers the swap, never the download: a quick download is awaited with no screen, and a
      // slow one finishes in the background (the next launch or the Update ready banner applies it).
      const installed = await waitForInstalledWorker(reg.installing, Math.min(installWaitMs, deadline - now()))
      if (disposed) return 'disposed'
      if (!installed) return 'downloading'
      worker = reg.waiting ?? reg.installing
    }
    if (!worker) return 'no-update'
    if (now() >= deadline) return 'expired'
    if (await blocked()) return 'blocked'
    if (disposed) return 'disposed'

    applying = true
    onApplying(true)
    await activate(worker, sw)
    return 'updated'
  }

  const check = async (windowStart = now()): Promise<LaunchUpdateResult> => {
    if (disposed) return 'disposed'
    if (running || applying) return 'busy'
    running = true
    try {
      return await run(windowStart)
    } finally {
      running = false
    }
  }

  const onVisibility = () => {
    if (disposed || !doc) return
    if (doc.visibilityState !== 'visible') {
      hiddenAt = now()
      return
    }
    const wasHidden = hiddenAt
    hiddenAt = null
    if (wasHidden !== null && now() - wasHidden >= resumeAfterHiddenMs) void check(now())
  }

  doc?.addEventListener('visibilitychange', onVisibility)
  if (options.checkOnStart !== false) void check(launchedAt)

  return {
    check,
    dispose() {
      disposed = true
      doc?.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
