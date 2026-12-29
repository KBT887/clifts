import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setNativePlatformForTests } from './native/bridge'
import {
  clearUsageCounterProgress,
  detectAppPlatform,
  maybeReportUsage,
  resetUsageCounterForTests,
  USAGE_COUNTER_KEY,
  utcCounterKeys,
} from './usageCounter'

function makeMemoryStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
  }
}

describe('utcCounterKeys', () => {
  it('computes UTC day, ISO week, and month keys', () => {
    expect(utcCounterKeys(new Date('2026-12-20T04:00:00Z'))).toEqual({
      day: '2026-12-20',
      week: '2026-W51',
      month: '2026-12',
    })
    expect(utcCounterKeys(new Date('2027-01-01T01:00:00Z'))).toEqual({
      day: '2027-01-01',
      week: '2026-W53',
      month: '2027-01',
    })
    expect(utcCounterKeys(new Date('2024-12-30T12:00:00Z'))).toEqual({
      day: '2024-12-30',
      week: '2025-W01',
      month: '2024-12',
    })
  })
})

describe('clearUsageCounterProgress', () => {
  it('clears day/week/month counters but keeps the installed flag across a wipe', () => {
    const storage = makeMemoryStorage()
    storage.data.set(
      USAGE_COUNTER_KEY,
      JSON.stringify({ installed: true, day: '2026-12-20', week: '2026-W51', month: '2026-12' }),
    )
    clearUsageCounterProgress(storage)
    expect(JSON.parse(storage.data.get(USAGE_COUNTER_KEY)!)).toEqual({ installed: true })
  })

  it('removes the record when the install has not been recorded yet', () => {
    const storage = makeMemoryStorage()
    storage.data.set(USAGE_COUNTER_KEY, JSON.stringify({ day: '2026-12-20' }))
    clearUsageCounterProgress(storage)
    expect(storage.data.has(USAGE_COUNTER_KEY)).toBe(false)
  })
})

describe('detectAppPlatform', () => {
  afterEach(() => {
    setNativePlatformForTests(null)
    vi.unstubAllGlobals()
  })

  it('returns ios/android when running in Capacitor native shell', () => {
    setNativePlatformForTests('ios')
    expect(detectAppPlatform()).toBe('ios')
    setNativePlatformForTests('android')
    expect(detectAppPlatform()).toBe('android')
  })

  it('returns pwa when standalone display mode matches, else browser', () => {
    setNativePlatformForTests(null)
    vi.stubGlobal('window', {
      navigator: {},
      matchMedia: (q: string) => ({ matches: q.includes('standalone') }),
    })
    expect(detectAppPlatform()).toBe('pwa')

    vi.stubGlobal('window', {
      navigator: {},
      matchMedia: () => ({ matches: false }),
    })
    expect(detectAppPlatform()).toBe('browser')
  })
})

describe('maybeReportUsage', () => {
  beforeEach(() => {
    resetUsageCounterForTests()
    setNativePlatformForTests(null)
  })

  afterEach(() => {
    resetUsageCounterForTests()
    setNativePlatformForTests(null)
  })

  it('sends newInstall + day + week + month on first open and deduplicates same UTC day', async () => {
    const storage = makeMemoryStorage()
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }))

    const first = await maybeReportUsage({
      now: new Date('2026-12-20T10:00:00Z'),
      hostname: 'clifts.ghostaistudio.dev',
      platform: 'pwa',
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      online: true,
    })
    expect(first).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('/api/count', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surface: 'app',
        platform: 'pwa',
        newInstall: true,
        day: true,
        week: true,
        month: true,
      }),
      keepalive: true,
    })
    expect(JSON.parse(storage.data.get(USAGE_COUNTER_KEY)!)).toEqual({
      installed: true,
      day: '2026-12-20',
      week: '2026-W51',
      month: '2026-12',
    })

    const second = await maybeReportUsage({
      now: new Date('2026-12-20T22:00:00Z'),
      hostname: 'clifts.ghostaistudio.dev',
      platform: 'pwa',
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      online: true,
    })
    expect(second).toBe(false)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('reports next-day DAU, new-week WAU, and new-month MAU transitions accurately', async () => {
    const storage = makeMemoryStorage()
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }))
    const base = {
      hostname: 'clifts.ghostaistudio.dev',
      platform: 'browser' as const,
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      online: true,
    }

    // 2026-12-20 (Sun, W51) -> first install
    await maybeReportUsage({ ...base, now: new Date('2026-12-20T12:00:00Z') })
    // 2026-12-21 (Mon, W52) -> new day + new week, same month
    await maybeReportUsage({ ...base, now: new Date('2026-12-21T12:00:00Z') })
    // 2026-12-22 (Tue, W52) -> new day only
    await maybeReportUsage({ ...base, now: new Date('2026-12-22T12:00:00Z') })
    // 2027-01-01 (Fri, 2026-W53) -> new day + new week + new month
    await maybeReportUsage({ ...base, now: new Date('2027-01-01T12:00:00Z') })

    const bodies = fetchImpl.mock.calls.map((c) => JSON.parse(((c as unknown as [string, RequestInit])[1]).body as string))
    expect(bodies).toEqual([
      { surface: 'app', platform: 'browser', newInstall: true, day: true, week: true, month: true },
      { surface: 'app', platform: 'browser', newInstall: false, day: true, week: true, month: false },
      { surface: 'app', platform: 'browser', newInstall: false, day: true, week: false, month: false },
      { surface: 'app', platform: 'browser', newInstall: false, day: true, week: true, month: true },
    ])
  })

  it('skips silently when offline or on localhost', async () => {
    const storage = makeMemoryStorage()
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }))

    expect(
      await maybeReportUsage({
        hostname: 'clifts.ghostaistudio.dev',
        storage,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        online: false,
      }),
    ).toBe(false)
    expect(
      await maybeReportUsage({
        hostname: 'localhost',
        storage,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        online: true,
      }),
    ).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(storage.data.size).toBe(0)
  })

  it('does not persist localStorage when the server returns non-OK or throws, allowing retry', async () => {
    const storage = makeMemoryStorage()
    const fetchFail = vi.fn(async () => new Response(null, { status: 503 }))
    const ok1 = await maybeReportUsage({
      now: new Date('2026-12-20T10:00:00Z'),
      hostname: 'clifts.ghostaistudio.dev',
      storage,
      fetchImpl: fetchFail as unknown as typeof fetch,
      online: true,
    })
    expect(ok1).toBe(false)
    expect(storage.data.size).toBe(0)

    const fetchThrow = vi.fn(async () => {
      throw new Error('network down')
    })
    const ok2 = await maybeReportUsage({
      now: new Date('2026-12-20T10:05:00Z'),
      hostname: 'clifts.ghostaistudio.dev',
      storage,
      fetchImpl: fetchThrow as unknown as typeof fetch,
      online: true,
    })
    expect(ok2).toBe(false)
    expect(storage.data.size).toBe(0)

    const fetchOk = vi.fn(async () => new Response(null, { status: 204 }))
    const ok3 = await maybeReportUsage({
      now: new Date('2026-12-20T10:10:00Z'),
      hostname: 'clifts.ghostaistudio.dev',
      storage,
      fetchImpl: fetchOk as unknown as typeof fetch,
      online: true,
    })
    expect(ok3).toBe(true)
    expect(storage.data.has(USAGE_COUNTER_KEY)).toBe(true)
  })

  it('deduplicates concurrent in-flight calls and uses absolute COUNT_URL on native', async () => {
    setNativePlatformForTests('ios')
    const storage = makeMemoryStorage()
    let resolveFetch!: (res: Response) => void
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )

    const p1 = maybeReportUsage({
      now: new Date('2026-12-20T10:00:00Z'),
      hostname: 'localhost',
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      online: true,
    })
    const p2 = maybeReportUsage({
      now: new Date('2026-12-20T10:00:00Z'),
      hostname: 'localhost',
      storage,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      online: true,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe('https://clifts.ghostaistudio.dev/api/count')
    resolveFetch(new Response(null, { status: 204 }))
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toBe(true)
    expect(r2).toBe(true)
  })
})
