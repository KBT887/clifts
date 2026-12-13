import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COACH_ART_CACHE_NAME,
  DEMO_CACHE_NAME,
  DEMO_LRU_KEY,
  pruneStaleDemoCache,
  touchDemoLru,
  warmCoachArt,
} from './demoCache'
import { canStore, readStorageHealth, relieveCachePressure, runDailyStorageCheck, STORAGE_CHECKED_KEY } from './storageHealth'

function makeFakeCacheStorage(initial: Record<string, string[]> = {}) {
  const buckets = new Map<string, Map<string, Response>>()
  for (const [name, urls] of Object.entries(initial)) {
    const map = new Map<string, Response>()
    for (const u of urls) map.set(u, new Response('ok', { status: 200 }))
    buckets.set(name, map)
  }
  const storage = {
    has: async (name: string) => buckets.has(name),
    delete: async (name: string) => buckets.delete(name),
    open: async (name: string) => {
      let map = buckets.get(name)
      if (!map) {
        map = new Map()
        buckets.set(name, map)
      }
      return {
        keys: async () => [...map.keys()].map((u) => new Request(new URL(u, 'https://clifts.test').href)),
        delete: async (req: RequestInfo | URL) => {
          const path = new URL(typeof req === 'string' ? req : req instanceof URL ? req.href : req.url).pathname
          return map.delete(path)
        },
        match: async (url: string) => map.get(url),
        add: async (url: string) => {
          map.set(url, new Response('ok', { status: 200 }))
        },
      } as unknown as Cache
    },
  } as unknown as CacheStorage
  return { storage, buckets }
}

function stubLocalStorage() {
  const store = new Map<string, string>()
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  }
  vi.stubGlobal('localStorage', mock)
  return store
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('demoCache LRU cap and coach art warming', () => {
  it('prunes stale demo URLs and evicts least-recently-used lifts past the 24-lift cap', async () => {
    stubLocalStorage()
    const validUrls = new Set<string>()
    const initialUrls: string[] = ['/demos/old_lift.stale.mp4']
    for (let i = 0; i < 28; i++) {
      const id = `lift_${String(i).padStart(2, '0')}`
      const mp4 = `/demos/${id}.hash1234.mp4`
      const webp = `/demos/${id}.hash1234.webp`
      validUrls.add(mp4)
      validUrls.add(webp)
      initialUrls.push(mp4, webp)
      touchDemoLru(id, `2026-12-${String(1 + Math.floor(i / 2)).padStart(2, '0')}T${String(10 + (i % 10)).padStart(2, '0')}:00:00.000Z`)
    }
    const { storage, buckets } = makeFakeCacheStorage({ [DEMO_CACHE_NAME]: initialUrls })

    const deleted = await pruneStaleDemoCache(validUrls, storage, 24)
    // 1 stale entry + 4 evicted lifts * 2 files each = 9 deletions.
    expect(deleted).toBe(9)
    const remaining = [...buckets.get(DEMO_CACHE_NAME)!.keys()]
    expect(remaining).toHaveLength(48)
    expect(remaining).not.toContain('/demos/old_lift.stale.mp4')
    expect(remaining).not.toContain('/demos/lift_00.hash1234.mp4')
    expect(remaining).toContain('/demos/lift_27.hash1234.mp4')
    expect(Object.keys(JSON.parse(localStorage.getItem(DEMO_LRU_KEY)!))).toHaveLength(24)
  })

  it('warms only the chosen coach kits and respects Data Saver', async () => {
    const available = ['m-kit1', 'm-kit2', 'f-kit1', 'f-kit2']
    const fetched: string[] = []
    const fetchImpl = (async (url: string | URL | Request) => {
      fetched.push(String(url))
      return new Response('ok', { status: 200 })
    }) as typeof fetch

    const countFemale = await warmCoachArt('female', { fetchImpl, available, nav: {} })
    expect(countFemale).toBe(2)
    expect(fetched).toEqual(['/coach/f-kit1.webp', '/coach/f-kit2.webp'])

    fetched.length = 0
    const skipped = await warmCoachArt('both', { fetchImpl, available, nav: { connection: { saveData: true } } })
    expect(skipped).toBe(0)
    expect(fetched).toEqual([])
  })
})

describe('storageHealth', () => {
  it('classifies ok, watch, critical, and unknown quota states accurately', async () => {
    const mkNav = (usage: number, quota: number, persisted = true) =>
      ({
        storage: {
          estimate: async () => ({ usage, quota }),
          persisted: async () => persisted,
        },
      }) as unknown as Navigator

    expect((await readStorageHealth(mkNav(100_000_000, 1_000_000_000))).level).toBe('ok')
    expect((await readStorageHealth(mkNav(750_000_000, 1_000_000_000))).level).toBe('watch')
    expect((await readStorageHealth(mkNav(950_000_000, 1_000_000_000))).level).toBe('critical')
    expect((await readStorageHealth(mkNav(60_000_000, 90_000_000))).level).toBe('critical') // < 50 MB free
    expect((await readStorageHealth({} as Navigator)).level).toBe('unknown')

    expect(await canStore(1_000_000, mkNav(100_000_000, 1_000_000_000))).toBe(true)
    expect(await canStore(5_000_000, mkNav(990_000_000, 1_000_000_000))).toBe(false)
    expect(await canStore(5_000_000, {} as Navigator)).toBe(true)
  })

  it('relieves re-downloadable cache pressure on critical quota without touching IndexedDB', async () => {
    stubLocalStorage()
    const { storage, buckets } = makeFakeCacheStorage({
      [DEMO_CACHE_NAME]: ['/demos/a.1.mp4'],
      [COACH_ART_CACHE_NAME]: ['/coach/m-kit1.webp'],
    })
    let calls = 0
    const nav = {
      storage: {
        persisted: async () => true,
        estimate: async () => {
          calls += 1
          return calls <= 2 ? { usage: 960_000_000, quota: 1_000_000_000 } : { usage: 920_000_000, quota: 1_000_000_000 }
        },
      },
    } as unknown as Navigator

    const freed = await relieveCachePressure({ nav, cacheStorage: storage })
    expect(freed).toBe(40_000_000)
    expect(buckets.has(DEMO_CACHE_NAME)).toBe(false)
    expect(buckets.has(COACH_ART_CACHE_NAME)).toBe(false)

    // Daily check stamps localStorage once per 24h.
    await runDailyStorageCheck(1_700_000_000_000)
    expect(localStorage.getItem(STORAGE_CHECKED_KEY)).toBe('1700000000000')
  })
})
