import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canShowStageForm,
  DEMO_CACHE_NAME,
  demoDisclosureText,
  isDataSaverOn,
  isNewLiftForDemo,
  liftIdFromDemoPathname,
  MAX_DEMO_REPS,
  pruneStaleDemoCache,
  shouldContinueAfterRep,
  warmLiftDemo,
  warmWorkoutDemos,
} from './demoCache'

afterEach(() => {
  vi.unstubAllGlobals()
})

function createFakeCacheStorage(initial: Record<string, string[]> = {}, failAddFor = new Set<string>()) {
  const stores = new Map<string, Set<string>>(Object.entries(initial).map(([k, urls]) => [k, new Set(urls)]))
  const addCalls: string[] = []
  const deletedCalls: string[] = []

  const storage = {
    has: vi.fn(async (name: string) => stores.has(name)),
    open: vi.fn(async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Set())
      const entries = stores.get(name)!
      return {
        match: vi.fn(async (url: string) => (entries.has(url) ? new Response('ok') : undefined)),
        add: vi.fn(async (url: string) => {
          addCalls.push(url)
          if (failAddFor.has(url)) throw new Error('network failed')
          entries.add(url)
        }),
        keys: vi.fn(async () => [...entries].map((u) => new Request(u.startsWith('http') ? u : `https://clifts.test${u}`))),
        delete: vi.fn(async (req: Request) => {
          const pathname = new URL(req.url).pathname
          const hit = entries.delete(pathname) || entries.delete(req.url)
          if (hit) deletedCalls.push(pathname)
          return hit
        }),
      } as unknown as Cache
    }),
  } as unknown as CacheStorage

  return { storage, stores, addCalls, deletedCalls }
}

describe('demoCache pure helpers', () => {
  it('detects Data Saver cleanly from navigator.connection.saveData', () => {
    expect(isDataSaverOn({ connection: { saveData: true } })).toBe(true)
    expect(isDataSaverOn({ connection: { saveData: false } })).toBe(false)
    expect(isDataSaverOn({})).toBe(false)
  })

  it('implements the new-lift rule against logged history (Set or array)', () => {
    const historySet = new Set(['barbell_bench_press', 'lat_pulldown'])
    expect(isNewLiftForDemo('barbell_bench_press', historySet)).toBe(false)
    expect(isNewLiftForDemo('barbell_back_squat', historySet)).toBe(true)
    expect(isNewLiftForDemo('barbell_bench_press', ['barbell_bench_press'])).toBe(false)
    expect(isNewLiftForDemo('dumbbell_curl', ['barbell_bench_press'])).toBe(true)
  })

  it('gates stage Form switch on clip presence, showCoach, and !dataSaver', () => {
    expect(canShowStageForm(true, true, false)).toBe(true)
    expect(canShowStageForm(false, true, false)).toBe(false)
    expect(canShowStageForm(true, false, false)).toBe(false)
    expect(canShowStageForm(true, true, true)).toBe(false)
  })

  it('returns the exact honest disclosure copy for Theo and Tess', () => {
    expect(demoDisclosureText('theo')).toBe('Animated demo. Theo is not a real person.')
    expect(demoDisclosureText('tess')).toBe('Animated demo. Tess is not a real person.')
  })

  it('plays exactly 3 reps then stops on frame 0 still', () => {
    expect(MAX_DEMO_REPS).toBe(3)
    expect(shouldContinueAfterRep(0)).toBe(true)
    expect(shouldContinueAfterRep(1)).toBe(true)
    expect(shouldContinueAfterRep(2)).toBe(true)
    expect(shouldContinueAfterRep(3)).toBe(false)
    expect(shouldContinueAfterRep(4)).toBe(false)
  })
})

describe('warmLiftDemo & warmWorkoutDemos', () => {
  const sample = {
    liftId: 'barbell_bench_press',
    coach: 'theo' as const,
    video: '/demos/barbell_bench_press.245edd94.mp4',
    poster: '/demos/barbell_bench_press.245edd94.webp',
  }

  it('caches missing poster and video with whole-file cache.add and skips already-cached files', async () => {
    const { storage, addCalls } = createFakeCacheStorage()
    const first = await warmLiftDemo(sample, { cacheStorage: storage, nav: {} })
    expect(first).toBe('ok')
    expect(addCalls.sort()).toEqual([sample.video, sample.poster].sort())

    // Second call finds both in cache and does 0 additional fetches.
    const second = await warmLiftDemo(sample, { cacheStorage: storage, nav: {} })
    expect(second).toBe('ok')
    expect(addCalls).toHaveLength(2)
  })

  it('skips workout warming when Data Saver is on, unless force: true (Sheet D tap)', async () => {
    const { storage, addCalls } = createFakeCacheStorage()
    const skipped = await warmLiftDemo(sample, { cacheStorage: storage, nav: { connection: { saveData: true } } })
    expect(skipped).toBe('skipped')
    expect(addCalls).toHaveLength(0)

    const forced = await warmLiftDemo(sample, { force: true, cacheStorage: storage, nav: { connection: { saveData: true } } })
    expect(forced).toBe('ok')
    expect(addCalls).toHaveLength(2)
  })

  it('reports failed when video fetch fails (e.g. offline and uncached)', async () => {
    const { storage } = createFakeCacheStorage({}, new Set([sample.video]))
    const res = await warmLiftDemo(sample, { cacheStorage: storage, nav: {} })
    expect(res).toBe('failed')
  })

  it('warmWorkoutDemos skips under Data Saver and ignores lifts without clips', async () => {
    const { storage, addCalls } = createFakeCacheStorage()
    await warmWorkoutDemos(['barbell_bench_press', 'nonexistent_lift'], {
      cacheStorage: storage,
      nav: { connection: { saveData: true } },
    })
    expect(addCalls).toHaveLength(0)
  })
})

describe('pruneStaleDemoCache', () => {
  it('deletes cached demo files whose hashed URL is no longer in the manifest', async () => {
    const valid = new Set(['/demos/barbell_bench_press.new11111.mp4', '/demos/barbell_bench_press.new11111.webp'])
    const { storage, deletedCalls, stores } = createFakeCacheStorage({
      [DEMO_CACHE_NAME]: [
        '/demos/barbell_bench_press.old00000.mp4',
        '/demos/barbell_bench_press.old00000.webp',
        '/demos/barbell_bench_press.new11111.mp4',
        '/demos/barbell_bench_press.new11111.webp',
      ],
    })

    const deleted = await pruneStaleDemoCache(valid, storage)
    expect(deleted).toBe(2)
    expect(deletedCalls.sort()).toEqual([
      '/demos/barbell_bench_press.old00000.mp4',
      '/demos/barbell_bench_press.old00000.webp',
    ])
    expect([...(stores.get(DEMO_CACHE_NAME) ?? [])].sort()).toEqual([...valid].sort())
  })

  it('normalizes fg_<liftId>_<slot> URLs back to <liftId> for LRU accounting', () => {
    vi.stubGlobal('__FORM_GUIDES__', {
      barbell_bench_press: '11111111.aaaa1111',
      barbell_incline_bench_press: '22222222.bbbb2222',
    })
    expect(liftIdFromDemoPathname('/demos/barbell_back_squat.abc12345.mp4')).toBe('barbell_back_squat')
    expect(liftIdFromDemoPathname('/demos/fg_barbell_bench_press_wrists_ok.12345678.webp')).toBe('barbell_bench_press')
    expect(liftIdFromDemoPathname('/demos/fg_barbell_incline_bench_press_upper_chest.87654321.webp')).toBe('barbell_incline_bench_press')
    expect(liftIdFromDemoPathname('/demos/fg_barbell_incline_bench_press_angle_err.87654321.webp')).toBe('barbell_incline_bench_press')
  })

  it('is a no-op when lift-demos cache does not exist yet', async () => {
    const { storage } = createFakeCacheStorage()
    const deleted = await pruneStaleDemoCache(new Set(), storage)
    expect(deleted).toBe(0)
    expect(storage.open).not.toHaveBeenCalled()
  })
})
