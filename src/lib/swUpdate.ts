export interface SwWorkerLike {
  state?: string
  postMessage(message: unknown): void
  addEventListener?(type: 'statechange', listener: () => void): void
  removeEventListener?(type: 'statechange', listener: () => void): void
}

export interface SwRegistrationLike {
  waiting: SwWorkerLike | null
  installing: SwWorkerLike | null
  update(): Promise<unknown>
  addEventListener(type: 'updatefound', listener: () => void): void
  removeEventListener(type: 'updatefound', listener: () => void): void
}

export interface SwContainerLike {
  controller: unknown
  ready: Promise<SwRegistrationLike>
  getRegistration(clientURL?: string): Promise<SwRegistrationLike | undefined>
  addEventListener(type: 'controllerchange', listener: () => void): void
  removeEventListener(type: 'controllerchange', listener: () => void): void
}

export interface SwUpdateMonitorOptions {
  sw?: SwContainerLike | null
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null
  isOnline?: () => boolean
  now?: () => number
  reload?: () => void
  checkIntervalMs?: number
  /** How often to poll for a new build while the app stays open and visible. 0 disables the timer. */
  periodicCheckMs?: number
  reloadFallbackMs?: number
  onUpdateReady: (ready: boolean) => void
}

export interface SwUpdateController {
  /** User-initiated refresh: activates the waiting worker and reloads once controller swaps. */
  applyUpdate: () => void
  /** Clean up all listeners and timers. */
  dispose: () => void
}

export const UPDATE_CHECK_INTERVAL_MS = 30_000
/** A gym app can stay open for a whole session, so waiting for a visibility change is not enough. */
export const PERIODIC_UPDATE_CHECK_MS = 15 * 60_000
export const RELOAD_FALLBACK_MS = 2_500
export const PULL_MIN_SPINNER_MS = 420
export const PULL_UPDATE_CHECK_TIMEOUT_MS = 1_200
export const PULL_INSTALL_WAIT_TIMEOUT_MS = 2_400
export const PULL_SKIP_WAITING_FALLBACK_MS = 1_500

export interface PullRefreshOptions {
  sw?: SwContainerLike | null
  isOnline?: () => boolean
  reload?: () => void
  now?: () => number
  onUpdating?: () => void
  minSpinnerMs?: number
  updateCheckTimeoutMs?: number
  installWaitTimeoutMs?: number
  skipWaitingFallbackMs?: number
}

export type PullRefreshResult = 'updated' | 'reloaded' | 'offline-reloaded'

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function waitForInstalledWorker(worker: SwWorkerLike, timeoutMs: number): Promise<boolean> {
  if (worker.state === 'installed') return Promise.resolve(true)
  if (worker.state === 'redundant' || worker.state === 'activated' || timeoutMs <= 0) return Promise.resolve(false)
  return new Promise((resolve) => {
    let settled = false
    const finish = (ready: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.removeEventListener?.('statechange', onState)
      resolve(ready)
    }
    const onState = () => {
      if (worker.state === 'installed') finish(true)
      else if (worker.state === 'redundant' || worker.state === 'activated') finish(false)
    }
    const timer = setTimeout(() => finish(worker.state === 'installed'), timeoutMs)
    worker.addEventListener?.('statechange', onState)
  })
}

/**
 * Fast, network-adaptive refresh used by Pull-to-Refresh:
 * - Offline: skips network entirely and reloads cleanly from the Workbox precache after the brief spinner beat.
 * - Online: races `reg.update()` against a tight cap (1.2 s) so slow gym networks never hang.
 * - If a new Service Worker is waiting or finishes installing within the window, activates it via SKIP_WAITING
 *   and reloads straight onto the new release; otherwise reloads cleanly right away.
 */
export async function refreshAppWithSwCheck(options: PullRefreshOptions = {}): Promise<PullRefreshResult> {
  const sw =
    options.sw !== undefined
      ? options.sw
      : typeof navigator !== 'undefined'
        ? ((navigator.serviceWorker as unknown as SwContainerLike | undefined) ?? null)
        : null
  const isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const reload = options.reload ?? (() => window.location.reload())
  const now = options.now ?? (() => Date.now())
  const minSpinnerMs = options.minSpinnerMs ?? PULL_MIN_SPINNER_MS
  const updateCheckTimeoutMs = options.updateCheckTimeoutMs ?? PULL_UPDATE_CHECK_TIMEOUT_MS
  const installWaitTimeoutMs = options.installWaitTimeoutMs ?? PULL_INSTALL_WAIT_TIMEOUT_MS
  const skipWaitingFallbackMs = options.skipWaitingFallbackMs ?? PULL_SKIP_WAITING_FALLBACK_MS

  const startedAt = now()
  const finishMinimumBeat = () => sleep(Math.max(0, minSpinnerMs - (now() - startedAt)))

  const online = isOnline()
  if (!sw || !online) {
    await finishMinimumBeat()
    reload()
    return online ? 'reloaded' : 'offline-reloaded'
  }

  let registration: SwRegistrationLike | undefined
  try {
    registration = await Promise.race([
      Promise.resolve(sw.getRegistration()),
      sleep(Math.min(400, updateCheckTimeoutMs)).then(() => undefined),
    ])
  } catch {
    registration = undefined
  }

  if (!registration) {
    await finishMinimumBeat()
    reload()
    return 'reloaded'
  }

  let waiting: SwWorkerLike | null = registration.waiting && sw.controller ? registration.waiting : null

  if (!waiting) {
    // Check for a newly deployed sw.js, bounded tightly so flaky networks never stall the spinner.
    try {
      await Promise.race([
        Promise.resolve(registration.update()).catch(() => {}),
        sleep(updateCheckTimeoutMs),
      ])
    } catch {
      // Fall through cleanly to cached reload.
    }

    if (registration.waiting && sw.controller) {
      waiting = registration.waiting
    } else if (registration.installing && sw.controller) {
      options.onUpdating?.()
      const remaining = Math.max(0, installWaitTimeoutMs - (now() - startedAt))
      const installed = await waitForInstalledWorker(registration.installing, remaining)
      if (installed && (registration.waiting ?? registration.installing)) {
        waiting = registration.waiting ?? registration.installing
      }
    }
  } else {
    options.onUpdating?.()
  }

  await finishMinimumBeat()

  if (waiting && sw.controller) {
    await new Promise<void>((resolve) => {
      let done = false
      const trigger = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        sw.removeEventListener('controllerchange', trigger)
        reload()
        resolve()
      }
      const timer = setTimeout(trigger, skipWaitingFallbackMs)
      sw.addEventListener('controllerchange', trigger)
      try {
        waiting.postMessage({ type: 'SKIP_WAITING' })
      } catch {
        trigger()
      }
    })
    return 'updated'
  }

  reload()
  return 'reloaded'
}

export function shouldShowUpdateBanner({
  updateReady,
  suppressed,
  dismissed,
}: {
  updateReady: boolean
  suppressed: boolean
  dismissed: boolean
}): boolean {
  return updateReady && !suppressed && !dismissed
}

/**
 * Watches the active Service Worker registration for a newly installed waiting build.
 * - Never triggers on a first-time install (requires an existing controller).
 * - Never reloads unless the user explicitly invokes `applyUpdate()`.
 * - Throttles background-resume `reg.update()` checks so returning to an installed PWA picks up deploys cleanly.
 */
export function createSwUpdateMonitor(options: SwUpdateMonitorOptions): SwUpdateController {
  const sw = options.sw !== undefined ? options.sw : (typeof navigator !== 'undefined' ? (navigator.serviceWorker as unknown as SwContainerLike | undefined) ?? null : null)
  const doc = options.doc !== undefined ? options.doc : (typeof document !== 'undefined' ? document : null)
  const isOnline = options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const now = options.now ?? (() => Date.now())
  const reload = options.reload ?? (() => window.location.reload())
  const checkIntervalMs = options.checkIntervalMs ?? UPDATE_CHECK_INTERVAL_MS
  const periodicCheckMs = options.periodicCheckMs ?? PERIODIC_UPDATE_CHECK_MS
  const reloadFallbackMs = options.reloadFallbackMs ?? RELOAD_FALLBACK_MS

  if (!sw) {
    return { applyUpdate: () => {}, dispose: () => {} }
  }

  let disposed = false
  let registration: SwRegistrationLike | null = null
  let updateReady = false
  let userRequestedReload = false
  let reloaded = false
  let lastCheckAt = now()
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let periodicTimer: ReturnType<typeof setInterval> | null = null
  let trackedInstalling: SwWorkerLike | null = null

  const notifyReady = () => {
    if (disposed || updateReady) return
    updateReady = true
    options.onUpdateReady(true)
  }

  const triggerReloadOnce = () => {
    if (disposed || reloaded) return
    reloaded = true
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
    reload()
  }

  const onControllerChange = () => {
    // Only reload when the user explicitly tapped Refresh in this tab — never interrupt an active session.
    if (!userRequestedReload) return
    triggerReloadOnce()
  }

  const onInstallingStateChange = () => {
    if (disposed || !trackedInstalling) return
    if (trackedInstalling.state === 'installed' && sw.controller) {
      notifyReady()
    }
  }

  const detachInstalling = () => {
    trackedInstalling?.removeEventListener?.('statechange', onInstallingStateChange)
    trackedInstalling = null
  }

  const watchInstalling = (worker: SwWorkerLike | null) => {
    detachInstalling()
    if (!worker) return
    trackedInstalling = worker
    if (worker.state === 'installed' && sw.controller) {
      notifyReady()
      return
    }
    worker.addEventListener?.('statechange', onInstallingStateChange)
  }

  const onUpdateFound = () => {
    if (disposed || !registration) return
    watchInstalling(registration.installing)
  }

  const checkForUpdate = () => {
    if (disposed || !registration || updateReady || !isOnline()) return
    if (doc && doc.visibilityState !== 'visible') return
    if (registration.waiting && sw.controller) {
      notifyReady()
      return
    }
    const ts = now()
    if (ts - lastCheckAt < checkIntervalMs) return
    lastCheckAt = ts
    void Promise.resolve(registration.update()).catch(() => {})
  }

  const onVisibilityChange = () => {
    if (disposed || !doc || doc.visibilityState !== 'visible') return
    checkForUpdate()
  }

  sw.addEventListener('controllerchange', onControllerChange)
  doc?.addEventListener('visibilitychange', onVisibilityChange)
  // Keep checking while the app stays open (the banner itself is still suppressed during a live session,
  // and appears as soon as the session ends).
  if (periodicCheckMs > 0) {
    periodicTimer = setInterval(() => {
      if (!disposed) checkForUpdate()
    }, periodicCheckMs)
  }

  const attach = (reg: SwRegistrationLike | undefined) => {
    if (disposed || !reg) return
    registration = reg
    if (reg.waiting && sw.controller) {
      notifyReady()
    } else if (reg.installing) {
      watchInstalling(reg.installing)
    }
    reg.addEventListener('updatefound', onUpdateFound)
  }

  void Promise.resolve(sw.getRegistration())
    .then((existing) => {
      if (disposed) return
      if (existing) {
        attach(existing)
      } else {
        void Promise.resolve(sw.ready).then(attach).catch(() => {})
      }
    })
    .catch(() => {})

  return {
    applyUpdate() {
      if (disposed || reloaded) return
      userRequestedReload = true
      const waiting = registration?.waiting ?? null
      if (waiting) {
        waiting.postMessage({ type: 'SKIP_WAITING' })
        fallbackTimer = setTimeout(triggerReloadOnce, reloadFallbackMs)
      } else {
        triggerReloadOnce()
      }
    },
    dispose() {
      disposed = true
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer)
        fallbackTimer = null
      }
      if (periodicTimer !== null) {
        clearInterval(periodicTimer)
        periodicTimer = null
      }
      detachInstalling()
      registration?.removeEventListener('updatefound', onUpdateFound)
      sw.removeEventListener('controllerchange', onControllerChange)
      doc?.removeEventListener('visibilitychange', onVisibilityChange)
    },
  }
}
