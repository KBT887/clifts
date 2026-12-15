import { afterEach, describe, expect, it, vi } from 'vitest'
import { pickPostWorkoutSheet, sendFeedback, type FeedbackInput } from './feedback'

const input: FeedbackInput = { category: 'lift-request', message: 'Please add the belt squat.', appVersion: '0.5.0', website: '' }

function stubFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe('sendFeedback', () => {
  it('POSTs JSON to the same-origin relay and reports success on 204', async () => {
    const fetch = stubFetch(async () => new Response(null, { status: 204 }))
    const r = await sendFeedback(input)
    expect(r).toEqual({ ok: true, text: 'Sent. Thank you, it helps.' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/feedback')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(input)
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each(['ios', 'android'])(
    'POSTs to the absolute production relay in native %s builds (no origin to resolve a relative URL against)',
    async (platform) => {
      // Capacitor serves the bundle from capacitor://localhost (iOS) or http://localhost (Android).
      vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => platform })
      const fetch = stubFetch(async () => new Response(null, { status: 204 }))
      const r = await sendFeedback(input)
      expect(r.ok).toBe(true)
      expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('https://clifts.ghostaistudio.dev/api/feedback')
    },
  )

  it('turns 429 into a wait in minutes from Retry-After', async () => {
    stubFetch(async () => new Response(null, { status: 429, headers: { 'Retry-After': '61' } }))
    expect((await sendFeedback(input)).text).toBe('You have sent a few messages already. Try again in about 2 minutes.')
  })

  it.each([
    [400, 'This message was not accepted.'],
    [403, 'Feedback could not be sent.'],
    [404, 'Feedback could not be sent.'],
    [502, 'Feedback is not reaching the developer right now.'],
    [503, 'Feedback is not reaching the developer right now.'],
  ])('maps %i to a plain sentence', async (status, start) => {
    stubFetch(async () => new Response(null, { status }))
    const r = await sendFeedback(input)
    expect(r.ok).toBe(false)
    expect(r.text.startsWith(start)).toBe(true)
  })

  it('says offline when the request fails or times out', async () => {
    stubFetch(async () => Promise.reject(new TypeError('Failed to fetch')))
    expect((await sendFeedback(input)).text).toMatch(/^You are offline/)
  })

  it('does not call the network when the browser knows it is offline', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const fetch = stubFetch(async () => new Response(null, { status: 204 }))
    expect((await sendFeedback(input)).text).toMatch(/^You are offline/)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('pickPostWorkoutSheet', () => {
  const now = Date.parse('2026-12-11T12:00:00Z')
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString()
  const base: { lastBackupAt: string | null; starPromptDismissedAt: string | null; firstWorkoutAt: string | null; iosTabOwnsBackup: boolean; now: number } = {
    lastBackupAt: null,
    starPromptDismissedAt: null,
    firstWorkoutAt: daysAgo(1),
    iosTabOwnsBackup: false,
    now,
  }
  const pick = (count: number, extra: Partial<typeof base> = {}) => pickPostWorkoutSheet({ ...base, completedWorkoutsCount: count, ...extra })

  it('shows nothing after workouts 1 and 2, the star card after 3, backup after 4', () => {
    expect([1, 2, 3, 4].map((n) => pick(n))).toEqual([null, null, 'star', 'backup'])
  })

  it('backs up every 4th workout and 14+ days since the last backup', () => {
    expect(pick(8, { lastBackupAt: daysAgo(1), starPromptDismissedAt: daysAgo(1) })).toBe('backup')
    expect(pick(5, { lastBackupAt: daysAgo(13), starPromptDismissedAt: daysAgo(1) })).toBe(null)
    expect(pick(5, { lastBackupAt: daysAgo(14), starPromptDismissedAt: daysAgo(1) })).toBe('backup')
  })

  it('counts from the first workout when there was never a backup', () => {
    expect(pick(2, { firstWorkoutAt: daysAgo(14) })).toBe('backup')
    expect(pick(2, { firstWorkoutAt: null })).toBe(null)
  })

  it('backup beats the star card; the star card never returns once dismissed', () => {
    expect(pick(3, { firstWorkoutAt: daysAgo(20) })).toBe('backup')
    expect(pick(5, { starPromptDismissedAt: daysAgo(1) })).toBe(null)
  })

  it('leaves the backup to the iPhone-tab card on Today; the star card can still show', () => {
    expect(pick(4, { iosTabOwnsBackup: true })).toBe('star')
    expect(pick(1, { iosTabOwnsBackup: true, firstWorkoutAt: daysAgo(30) })).toBe(null)
  })

  it('shows nothing before any finished workout', () => {
    expect(pick(0, { firstWorkoutAt: daysAgo(30) })).toBe(null)
  })
})
