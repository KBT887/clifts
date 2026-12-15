import { describe, expect, it, vi } from 'vitest'
import {
  createSwUpdateMonitor,
  refreshAppWithSwCheck,
  shouldShowUpdateBanner,
  type SwContainerLike,
  type SwRegistrationLike,
  type SwWorkerLike,
} from './swUpdate'

function makeFakeWorker(initialState = 'installing'): SwWorkerLike & {
  messages: unknown[]
  setState: (next: string) => void
} {
  const listeners = new Set<() => void>()
  const worker = {
    state: initialState,
    messages: [] as unknown[],
    postMessage(msg: unknown) {
      worker.messages.push(msg)
    },
    addEventListener(_type: 'statechange', fn: () => void) {
      listeners.add(fn)
    },
    removeEventListener(_type: 'statechange', fn: () => void) {
      listeners.delete(fn)
    },
    setState(next: string) {
      worker.state = next
      for (const fn of listeners) fn()
    },
  }
  return worker
}

function makeFakeEnv({
  hasController = true,
  waiting = null,
  installing = null,
  online = true,
}: {
  hasController?: boolean
  waiting?: SwWorkerLike | null
  installing?: SwWorkerLike | null
  online?: boolean
} = {}) {
  const updateListeners = new Set<() => void>()
  const ctrlListeners = new Set<() => void>()
  const visListeners = new Set<() => void>()
  const updateFn = vi.fn(async () => {})
  const reloadFn = vi.fn()
  let nowMs = 1_000_000
  let vis: DocumentVisibilityState = 'visible'
  let isOnlineVal = online

  const reg: SwRegistrationLike = {
    waiting,
    installing,
    update: updateFn,
    addEventListener(_type, fn) {
      updateListeners.add(fn)
    },
    removeEventListener(_type, fn) {
      updateListeners.delete(fn)
    },
  }

  const sw: SwContainerLike = {
    controller: hasController ? {} : null,
    ready: Promise.resolve(reg),
    getRegistration: vi.fn(async () => reg),
    addEventListener(_type, fn) {
      ctrlListeners.add(fn)
    },
    removeEventListener(_type, fn) {
      ctrlListeners.delete(fn)
    },
  }

  const doc = {
    get visibilityState() {
      return vis
    },
    addEventListener(_type: string, fn: EventListenerOrEventListenerObject) {
      if (typeof fn === 'function') visListeners.add(fn as () => void)
    },
    removeEventListener(_type: string, fn: EventListenerOrEventListenerObject) {
      if (typeof fn === 'function') visListeners.delete(fn as () => void)
    },
  }

  return {
    reg,
    sw,
    doc,
    updateFn,
    reloadFn,
    advanceTime: (ms: number) => {
      nowMs += ms
    },
    now: () => nowMs,
    setOnline: (v: boolean) => {
      isOnlineVal = v
    },
    isOnline: () => isOnlineVal,
    fireUpdateFound: (worker: SwWorkerLike) => {
      reg.installing = worker
      for (const fn of updateListeners) fn()
    },
    fireControllerChange: () => {
      for (const fn of ctrlListeners) fn()
    },
    fireVisibility: (state: DocumentVisibilityState) => {
      vis = state
      for (const fn of visListeners) fn()
    },
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('shouldShowUpdateBanner', () => {
  it('shows only when updateReady is true and neither suppressed nor dismissed', () => {
    expect(shouldShowUpdateBanner({ updateReady: true, suppressed: false, dismissed: false })).toBe(true)
    expect(shouldShowUpdateBanner({ updateReady: false, suppressed: false, dismissed: false })).toBe(false)
    expect(shouldShowUpdateBanner({ updateReady: true, suppressed: true, dismissed: false })).toBe(false)
    expect(shouldShowUpdateBanner({ updateReady: true, suppressed: false, dismissed: true })).toBe(false)
  })
})

describe('createSwUpdateMonitor', () => {
  it('surfaces an already-waiting service worker immediately when a controller exists', async () => {
    const waiting = makeFakeWorker('installed')
    const env = makeFakeEnv({ hasController: true, waiting })
    const onUpdateReady = vi.fn()

    const ctrl = createSwUpdateMonitor({
      sw: env.sw,
      doc: env.doc,
      isOnline: env.isOnline,
      now: env.now,
      reload: env.reloadFn,
      onUpdateReady,
    })
    await flush()

    expect(onUpdateReady).toHaveBeenCalledTimes(1)
    expect(onUpdateReady).toHaveBeenCalledWith(true)
    ctrl.dispose()
  })

  it('never fires on a first-time install when controller is null', async () => {
    const worker = makeFakeWorker('installing')
    const env = makeFakeEnv({ hasController: false })
    const onUpdateReady = vi.fn()

    const ctrl = createSwUpdateMonitor({
      sw: env.sw,
      doc: env.doc,
      isOnline: env.isOnline,
      now: env.now,
      reload: env.reloadFn,
      onUpdateReady,
    })
    await flush()
    env.fireUpdateFound(worker)
    worker.setState('installed')

    expect(onUpdateReady).not.toHaveBeenCalled()
    ctrl.dispose()
  })

  it('detects a newly installed update via updatefound while open', async () => {
    const worker = makeFakeWorker('installing')
    const env = makeFakeEnv({ hasController: true })
    const onUpdateReady = vi.fn()

    const ctrl = createSwUpdateMonitor({
      sw: env.sw,
      doc: env.doc,
      isOnline: env.isOnline,
      now: env.now,
      reload: env.reloadFn,
      onUpdateReady,
    })
    await flush()
    expect(onUpdateReady).not.toHaveBeenCalled()

    env.fireUpdateFound(worker)
    expect(onUpdateReady).not.toHaveBeenCalled()

    worker.setState('installed')
    expect(onUpdateReady).toHaveBeenCalledTimes(1)
    expect(onUpdateReady).toHaveBeenCalledWith(true)
    ctrl.dispose()
  })

  it('sends SKIP_WAITING on applyUpdate and reloads exactly once on controllerchange', async () => {
    const waiting = makeFakeWorker('installed')
    const env = makeFakeEnv({ hasController: true, waiting })

    const ctrl = createSwUpdateMonitor({
      sw: env.sw,
      doc: env.doc,
      isOnline: env.isOnline,
      now: env.now,
      reload: env.reloadFn,
      onUpdateReady: () => {},
    })
    await flush()

    // Unrequested controllerchange (e.g. another tab refreshed) must NOT reload this tab.
    env.fireControllerChange()
    expect(env.reloadFn).not.toHaveBeenCalled()

    // Explicit user click sends SKIP_WAITING and reloads once on controllerchange.
    ctrl.applyUpdate()
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.reloadFn).not.toHaveBeenCalled()

    env.fireControllerChange()
    env.fireControllerChange()
    expect(env.reloadFn).toHaveBeenCalledTimes(1)
    ctrl.dispose()
  })

  it('throttles visibilitychange update checks and skips when offline or hidden', async () => {
    const env = makeFakeEnv({ hasController: true })
    const ctrl = createSwUpdateMonitor({
      sw: env.sw,
      doc: env.doc,
      isOnline: env.isOnline,
      now: env.now,
      reload: env.reloadFn,
      checkIntervalMs: 30_000,
      onUpdateReady: () => {},
    })
    await flush()

    // Within cooldown -> skipped
    env.advanceTime(10_000)
    env.fireVisibility('visible')
    expect(env.updateFn).not.toHaveBeenCalled()

    // Hidden -> skipped
    env.advanceTime(40_000)
    env.fireVisibility('hidden')
    expect(env.updateFn).not.toHaveBeenCalled()

    // Offline -> skipped
    env.setOnline(false)
    env.fireVisibility('visible')
    expect(env.updateFn).not.toHaveBeenCalled()

    // Online + visible after cooldown -> checks once
    env.setOnline(true)
    env.fireVisibility('visible')
    expect(env.updateFn).toHaveBeenCalledTimes(1)

    // Immediate second visible event within cooldown -> throttled
    env.advanceTime(5_000)
    env.fireVisibility('visible')
    expect(env.updateFn).toHaveBeenCalledTimes(1)

    ctrl.dispose()
  })

  it('checks for an update on a timer while the app stays open, skips hidden or offline, and stops on dispose', async () => {
    vi.useFakeTimers()
    try {
      const env = makeFakeEnv({ hasController: true })
      const ctrl = createSwUpdateMonitor({
        sw: env.sw,
        doc: env.doc,
        isOnline: env.isOnline,
        now: env.now,
        reload: env.reloadFn,
        periodicCheckMs: 900_000,
        checkIntervalMs: 30_000,
        onUpdateReady: () => {},
      })
      await vi.advanceTimersByTimeAsync(1)

      // Visible + online: the timer is the only thing driving a check (no visibilitychange here).
      env.advanceTime(900_000)
      await vi.advanceTimersByTimeAsync(900_000)
      expect(env.updateFn).toHaveBeenCalledTimes(1)

      // Hidden: skipped.
      env.fireVisibility('hidden')
      env.advanceTime(900_000)
      await vi.advanceTimersByTimeAsync(900_000)
      expect(env.updateFn).toHaveBeenCalledTimes(1)

      // Offline: skipped.
      env.setOnline(false)
      env.fireVisibility('visible')
      env.advanceTime(900_000)
      await vi.advanceTimersByTimeAsync(900_000)
      expect(env.updateFn).toHaveBeenCalledTimes(1)

      // Back online: checks again.
      env.setOnline(true)
      env.advanceTime(900_000)
      await vi.advanceTimersByTimeAsync(900_000)
      expect(env.updateFn).toHaveBeenCalledTimes(2)

      // Disposed: interval cleared.
      ctrl.dispose()
      env.advanceTime(900_000)
      await vi.advanceTimersByTimeAsync(900_000)
      expect(env.updateFn).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to reload if waiting worker disappears before controllerchange fires', async () => {
    vi.useFakeTimers()
    try {
      const waiting = makeFakeWorker('installed')
      const env = makeFakeEnv({ hasController: true, waiting })
      const ctrl = createSwUpdateMonitor({
        sw: env.sw,
        doc: env.doc,
        isOnline: env.isOnline,
        now: env.now,
        reload: env.reloadFn,
        reloadFallbackMs: 2_500,
        onUpdateReady: () => {},
      })
      await Promise.resolve()
      await Promise.resolve()

      ctrl.applyUpdate()
      expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }])
      vi.advanceTimersByTime(2_500)
      expect(env.reloadFn).toHaveBeenCalledTimes(1)
      ctrl.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns a safe no-op controller when serviceWorker is unavailable', () => {
    const onUpdateReady = vi.fn()
    const ctrl = createSwUpdateMonitor({ sw: null, onUpdateReady })
    expect(() => ctrl.applyUpdate()).not.toThrow()
    expect(() => ctrl.dispose()).not.toThrow()
    expect(onUpdateReady).not.toHaveBeenCalled()
  })
})

describe('refreshAppWithSwCheck', () => {
  it('skips network update check when offline and reloads cleanly after minimum beat', async () => {
    const env = makeFakeEnv({ hasController: true, online: false })
    const result = await refreshAppWithSwCheck({
      sw: env.sw,
      isOnline: env.isOnline,
      reload: env.reloadFn,
      minSpinnerMs: 5,
      updateCheckTimeoutMs: 50,
    })

    expect(result).toBe('offline-reloaded')
    expect(env.updateFn).not.toHaveBeenCalled()
    expect(env.reloadFn).toHaveBeenCalledTimes(1)
  })

  it('caps slow network update checks so pull-to-refresh never hangs on bad gym Wi-Fi', async () => {
    const env = makeFakeEnv({ hasController: true, online: true })
    env.reg.update = vi.fn(() => new Promise(() => {})) // Never resolves (simulates stalled network)

    const start = Date.now()
    const result = await refreshAppWithSwCheck({
      sw: env.sw,
      isOnline: env.isOnline,
      reload: env.reloadFn,
      minSpinnerMs: 5,
      updateCheckTimeoutMs: 35,
    })
    const elapsed = Date.now() - start

    expect(result).toBe('reloaded')
    expect(env.reg.update).toHaveBeenCalledTimes(1)
    expect(env.reloadFn).toHaveBeenCalledTimes(1)
    expect(elapsed).toBeLessThan(250)
  })

  it('activates a waiting worker via SKIP_WAITING and reloads on controllerchange', async () => {
    const waiting = makeFakeWorker('installed')
    const env = makeFakeEnv({ hasController: true, waiting, online: true })
    const onUpdating = vi.fn()

    const promise = refreshAppWithSwCheck({
      sw: env.sw,
      isOnline: env.isOnline,
      reload: env.reloadFn,
      onUpdating,
      minSpinnerMs: 5,
      skipWaitingFallbackMs: 500,
    })

    await new Promise((r) => setTimeout(r, 20))
    expect(onUpdating).toHaveBeenCalledTimes(1)
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.reloadFn).not.toHaveBeenCalled()

    env.fireControllerChange()
    const result = await promise
    expect(result).toBe('updated')
    expect(env.reloadFn).toHaveBeenCalledTimes(1)
  })

  it('waits briefly for a newly installing worker found during reg.update and activates it', async () => {
    const worker = makeFakeWorker('installing')
    const env = makeFakeEnv({ hasController: true, online: true })
    const onUpdating = vi.fn()
    env.reg.update = vi.fn(async () => {
      env.reg.installing = worker
    })

    const promise = refreshAppWithSwCheck({
      sw: env.sw,
      isOnline: env.isOnline,
      reload: env.reloadFn,
      onUpdating,
      minSpinnerMs: 5,
      updateCheckTimeoutMs: 100,
      installWaitTimeoutMs: 300,
      skipWaitingFallbackMs: 300,
    })

    await new Promise((r) => setTimeout(r, 20))
    expect(onUpdating).toHaveBeenCalledTimes(1)
    env.reg.waiting = worker
    worker.setState('installed')

    await new Promise((r) => setTimeout(r, 20))
    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }])
    env.fireControllerChange()

    const result = await promise
    expect(result).toBe('updated')
    expect(env.reloadFn).toHaveBeenCalledTimes(1)
  })
})
