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
export const RELOAD_FALLBACK_MS = 2_500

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

  const onVisibilityChange = () => {
    if (disposed || !registration || !doc || doc.visibilityState !== 'visible') return
    if (updateReady || !isOnline()) return
    if (registration.waiting && sw.controller) {
      notifyReady()
      return
    }
    const ts = now()
    if (ts - lastCheckAt < checkIntervalMs) return
    lastCheckAt = ts
    void Promise.resolve(registration.update()).catch(() => {})
  }

  sw.addEventListener('controllerchange', onControllerChange)
  doc?.addEventListener('visibilitychange', onVisibilityChange)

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
      detachInstalling()
      registration?.removeEventListener('updatefound', onUpdateFound)
      sw.removeEventListener('controllerchange', onControllerChange)
      doc?.removeEventListener('visibilitychange', onVisibilityChange)
    },
  }
}
