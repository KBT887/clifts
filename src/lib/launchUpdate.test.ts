import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createLaunchUpdater,
  LAUNCH_UPDATE_KEY,
  type LaunchUpdateOptions,
} from './launchUpdate'
import type { SwContainerLike, SwRegistrationLike, SwWorkerLike } from './swUpdate'

type FakeWorker = SwWorkerLike & { messages: unknown[]; setState: (next: string) => void }

function makeWorker(state: string, onSkipWaiting?: () => void): FakeWorker {
  const listeners = new Set<() => void>()
  const worker: FakeWorker = {
    state,
    messages: [],
    postMessage(msg: unknown) {
      worker.messages.push(msg)
      if ((msg as { type?: string })?.type === 'SKIP_WAITING') onSkipWaiting?.()
    },
    addEventListener: (_t, fn) => listeners.add(fn),
    removeEventListener: (_t, fn) => listeners.delete(fn),
    setState(next: string) {
      worker.state = next
      for (const fn of [...listeners]) fn()
    },
  }
  return worker
}

const T0 = 1_000_000

function makeEnv({
  hasController = true,
  waiting = null as FakeWorker | null,
  installing = null as FakeWorker | null,
  hasRegistration = true,
  /** What a call to registration.update() discovers. */
  onUpdate = (() => {}) as (reg: SwRegistrationLike) => void,
  updateHangs = false,
} = {}) {
  let nowMs = T0
  let online = true
  let vis: DocumentVisibilityState = 'visible'
  const ctrl = new Set<() => void>()
  const visL = new Set<() => void>()
  const store = new Map<string, string>()
  const reg: SwRegistrationLike = {
    waiting,
    installing,
    update: vi.fn(() => (updateHangs ? new Promise(() => {}) : Promise.resolve().then(() => onUpdate(reg)))),
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const sw: SwContainerLike = {
    controller: hasController ? {} : null,
    ready: Promise.resolve(reg),
    getRegistration: vi.fn(async () => (hasRegistration ? reg : undefined)),
    addEventListener: (_t, fn) => ctrl.add(fn),
    removeEventListener: (_t, fn) => ctrl.delete(fn),
  }
  const doc = {
    get visibilityState() {
      return vis
    },
    addEventListener: (_t: string, fn: EventListenerOrEventListenerObject) => visL.add(fn as () => void),
    removeEventListener: (_t: string, fn: EventListenerOrEventListenerObject) => visL.delete(fn as () => void),
  }
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  const reload = vi.fn()
  const applying: boolean[] = []
  const env = {
    reg,
    sw,
    store,
    reload,
    applying,
    fireControllerChange: () => [...ctrl].forEach((fn) => fn()),
    ctrlListenerCount: () => ctrl.size,
    setVisibility: (v: DocumentVisibilityState) => {
      vis = v
      ;[...visL].forEach((fn) => fn())
    },
    setOnline: (v: boolean) => {
      online = v
    },
    advanceClock: (ms: number) => {
      nowMs += ms
    },
    opts: (extra: Partial<LaunchUpdateOptions> = {}): LaunchUpdateOptions => ({
      sw,
      doc,
      storage,
      reload,
      now: () => nowMs,
      isOnline: () => online,
      launchedAt: T0,
      onApplying: (a) => applying.push(a),
      checkOnStart: false,
      ...extra,
    }),
  }
  return env
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createLaunchUpdater: cold launch', () => {
  it('ignores a first install (no controller): no screen, no SKIP_WAITING, no reload', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ hasController: false, waiting })
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('first-install')
    expect(waiting.messages).toEqual([])
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('update found by registration.update(): shows screen, writes loop guard, SKIP_WAITING, reloads once on controllerchange', async () => {
    let env!: ReturnType<typeof makeEnv>
    const newWorker = makeWorker('installed', () => setTimeout(() => env.fireControllerChange(), 50))
    env = makeEnv({ onUpdate: (reg) => (reg.waiting = newWorker) })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(60)
    await expect(result).resolves.toBe('updated')
    expect(env.reg.update).toHaveBeenCalledTimes(1)
    expect(env.applying).toEqual([true])
    expect(newWorker.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.store.get(LAUNCH_UPDATE_KEY)).toBe(String(T0))
    expect(env.reload).toHaveBeenCalledTimes(1)
    // A late second controllerchange and the fallback timer never reload again.
    env.fireControllerChange()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(env.reload).toHaveBeenCalledTimes(1)
    expect(env.ctrlListenerCount()).toBe(0)
  })

  it('an already waiting worker is applied without calling update()', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(0)
    env.fireControllerChange()
    await expect(result).resolves.toBe('updated')
    expect(env.reg.update).not.toHaveBeenCalled()
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('waits briefly, with no screen, for an installing worker, then shows the screen only for the swap', async () => {
    const installing = makeWorker('installing')
    const env = makeEnv({ onUpdate: (reg) => (reg.installing = installing) })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(0)
    expect(env.applying).toEqual([]) // no screen while the new build downloads
    expect(installing.messages).toEqual([])
    env.reg.waiting = installing
    env.reg.installing = null
    installing.setState('installed')
    await vi.advanceTimersByTimeAsync(0)
    expect(env.applying).toEqual([true])
    expect(installing.messages).toEqual([{ type: 'SKIP_WAITING' }])
    env.fireControllerChange()
    await expect(result).resolves.toBe('updated')
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('download not finished within 1.5 s: never shows the screen, no reload (next launch or the banner applies it)', async () => {
    const installing = makeWorker('installing')
    const env = makeEnv({ onUpdate: (reg) => (reg.installing = installing) })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(0)
    env.advanceClock(1_500)
    await vi.advanceTimersByTimeAsync(1_500)
    await expect(result).resolves.toBe('downloading')
    expect(env.applying).toEqual([])
    expect(installing.messages).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
    expect(env.store.has(LAUNCH_UPDATE_KEY)).toBe(false)
  })

  it('a new worker that turns redundant while installing never shows the screen and does not reload', async () => {
    const installing = makeWorker('installing')
    const env = makeEnv({ onUpdate: (reg) => (reg.installing = installing) })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(0)
    env.reg.installing = null
    installing.setState('redundant')
    await expect(result).resolves.toBe('downloading')
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('reloads once via the fallback timer when controllerchange never arrives', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    const u = createLaunchUpdater(env.opts({ reloadFallbackMs: 3_000 }))
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(2_999)
    expect(env.reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toBe('updated')
    env.fireControllerChange()
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('no newer build: no screen, no reload', async () => {
    const env = makeEnv()
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('no-update')
    expect(env.reg.update).toHaveBeenCalledTimes(1)
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('update() that hangs is bounded at 2.5 s and ends with no update', async () => {
    const env = makeEnv({ updateHangs: true })
    const u = createLaunchUpdater(env.opts())
    let settled: string | null = null
    void u.check(T0).then((r) => (settled = r))
    await vi.advanceTimersByTimeAsync(2_499)
    expect(settled).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe('no-update')
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('update() rejecting (sw.js 404 / network) ends with no update', async () => {
    const env = makeEnv()
    ;(env.reg.update as ReturnType<typeof vi.fn>).mockImplementation(() => Promise.reject(new Error('net')))
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('no-update')
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('no registration: does nothing', async () => {
    const env = makeEnv({ hasRegistration: false })
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('no-registration')
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('offline: no check at all and no delay', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    env.setOnline(false)
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('offline')
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
    expect(env.reg.update).not.toHaveBeenCalled()
    expect(env.applying).toEqual([])
  })

  it('loop guard: never auto-reloads again within 60 s of the last automatic update', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    env.store.set(LAUNCH_UPDATE_KEY, String(T0 - 59_000))
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('loop-guard')
    expect(waiting.messages).toEqual([])
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('loop guard older than 60 s no longer blocks', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    env.store.set(LAUNCH_UPDATE_KEY, String(T0 - 61_000))
    const u = createLaunchUpdater(env.opts({ reloadFallbackMs: 10 }))
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(10)
    await expect(result).resolves.toBe('updated')
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('the reload it triggers cannot trigger another one (second launch hits the guard)', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    const first = createLaunchUpdater(env.opts({ reloadFallbackMs: 10 }))
    const r1 = first.check(T0)
    await vi.advanceTimersByTimeAsync(10)
    await expect(r1).resolves.toBe('updated')
    // "After reload": same session storage, the new page boots 2 s later and still sees a waiting worker.
    env.advanceClock(2_000)
    const second = createLaunchUpdater(env.opts({ launchedAt: T0 + 2_000 }))
    await expect(second.check(T0 + 2_000)).resolves.toBe('loop-guard')
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('live session open or logged sets: never applies, even with an update waiting', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    const u = createLaunchUpdater(env.opts({ isBlocked: async () => true }))
    await expect(u.check(T0)).resolves.toBe('blocked')
    expect(waiting.messages).toEqual([])
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('a workout started while the check was running blocks the update before the screen shows', async () => {
    let live = false
    const newWorker = makeWorker('installed')
    const env = makeEnv({
      onUpdate: (reg) => {
        reg.waiting = newWorker
        live = true // user tapped Start workout while sw.js was being fetched
      },
    })
    const u = createLaunchUpdater(env.opts({ isBlocked: () => live }))
    await expect(u.check(T0)).resolves.toBe('blocked')
    expect(env.applying).toEqual([])
    expect(newWorker.messages).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('an isBlocked error counts as blocked (unknown workout state)', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    const u = createLaunchUpdater(
      env.opts({
        isBlocked: () => {
          throw new Error('idb')
        },
      }),
    )
    await expect(u.check(T0)).resolves.toBe('blocked')
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('window expiry: nothing starts after 8 s from launch', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    env.advanceClock(8_000)
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('expired')
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('window expiry: an update found after the window closed is left for the banner', async () => {
    const newWorker = makeWorker('installed')
    let env!: ReturnType<typeof makeEnv>
    env = makeEnv({
      onUpdate: (reg) => {
        env.advanceClock(1_500) // slow sw.js fetch pushes past the window
        reg.waiting = newWorker
      },
    })
    env.advanceClock(7_000)
    const u = createLaunchUpdater(env.opts())
    await expect(u.check(T0)).resolves.toBe('expired')
    expect(env.applying).toEqual([])
    expect(newWorker.messages).toEqual([])
  })

  it('runs the cold-launch check on start by default, using launchedAt as the window start', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    createLaunchUpdater(env.opts({ checkOnStart: true, reloadFallbackMs: 10 }))
    await vi.advanceTimersByTimeAsync(10)
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('concurrent checks do not double-apply', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    const u = createLaunchUpdater(env.opts({ reloadFallbackMs: 10 }))
    const a = u.check(T0)
    await expect(u.check(T0)).resolves.toBe('busy')
    await vi.advanceTimersByTimeAsync(10)
    await expect(a).resolves.toBe('updated')
    expect(waiting.messages).toHaveLength(1)
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('dispose during install wait never shows the screen and never reloads', async () => {
    const installing = makeWorker('installing')
    const env = makeEnv({ onUpdate: (reg) => (reg.installing = installing) })
    const u = createLaunchUpdater(env.opts())
    const result = u.check(T0)
    await vi.advanceTimersByTimeAsync(0)
    u.dispose()
    env.reg.waiting = installing
    installing.setState('installed')
    await expect(result).resolves.toBe('disposed')
    expect(env.applying).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })
})

describe('createLaunchUpdater: resume from background', () => {
  it('resume after >= 30 s hidden runs a fresh 8 s window check and applies the update', async () => {
    const env = makeEnv()
    const u = createLaunchUpdater(env.opts({ reloadFallbackMs: 10 }))
    // Cold launch finds nothing.
    await expect(u.check(T0)).resolves.toBe('no-update')
    env.advanceClock(60_000)
    env.setVisibility('hidden')
    env.advanceClock(30_000)
    const newWorker = makeWorker('installed')
    ;(env.reg.update as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      env.reg.waiting = newWorker
    })
    env.setVisibility('visible')
    await vi.advanceTimersByTimeAsync(10)
    expect(env.applying).toEqual([true])
    expect(newWorker.messages).toEqual([{ type: 'SKIP_WAITING' }])
    expect(env.reload).toHaveBeenCalledTimes(1)
  })

  it('resume after a short hide (< 30 s) does not check', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    createLaunchUpdater(env.opts())
    env.advanceClock(60_000)
    env.setVisibility('hidden')
    env.advanceClock(29_000)
    env.setVisibility('visible')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('resume while offline does nothing', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    createLaunchUpdater(env.opts())
    env.setVisibility('hidden')
    env.advanceClock(40_000)
    env.setOnline(false)
    env.setVisibility('visible')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('resume with a live workout does not apply', async () => {
    const waiting = makeWorker('installed')
    const env = makeEnv({ waiting })
    createLaunchUpdater(env.opts({ isBlocked: () => true }))
    env.setVisibility('hidden')
    env.advanceClock(45_000)
    env.setVisibility('visible')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(waiting.messages).toEqual([])
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('dispose removes the visibility listener', async () => {
    const env = makeEnv({ waiting: makeWorker('installed') })
    const u = createLaunchUpdater(env.opts())
    u.dispose()
    env.setVisibility('hidden')
    env.advanceClock(45_000)
    env.setVisibility('visible')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(env.sw.getRegistration).not.toHaveBeenCalled()
  })
})
