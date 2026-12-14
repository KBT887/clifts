import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REST_NOTIFICATION_ID,
  buildRestActivityPayload,
  parseRestActionId,
  parseRestDeepLink,
  shouldScheduleRestAlert,
  type RestActivityPayload,
} from './restPayload'
import {
  cancelNativeRestTimer,
  handleNativeRestUrlOrAction,
  resetRestNotificationsForTests,
  setRestTimerDriver,
  subscribeNativeRestActions,
  syncNativeRestTimer,
  type NativeRestActionEvent,
  type NativeRestTimerDriver,
} from './restNotifications'
import { bootstrapNativePlugins } from './plugins'

function makeMockDriver(
  platform: 'ios' | 'android' = 'ios',
  permission: 'granted' | 'denied' = 'granted',
) {
  let listener: ((ev: NativeRestActionEvent) => void) | null = null
  const calls = {
    permission: 0,
    registerActions: 0,
    scheduled: [] as RestActivityPayload[],
    cancelled: 0,
    liveStarted: [] as RestActivityPayload[],
    liveEnded: [] as boolean[],
  }
  const driver: NativeRestTimerDriver = {
    platform,
    ensurePermission: vi.fn(async () => {
      calls.permission += 1
      return permission
    }),
    registerActions: vi.fn(async () => {
      calls.registerActions += 1
    }),
    scheduleRestComplete: vi.fn(async (payload) => {
      calls.scheduled.push(payload)
    }),
    cancelRestComplete: vi.fn(async () => {
      calls.cancelled += 1
    }),
    startOrUpdateLiveActivity: vi.fn(async (payload) => {
      calls.liveStarted.push(payload)
    }),
    endLiveActivity: vi.fn(async (completed) => {
      calls.liveEnded.push(completed)
    }),
    addActionListener: vi.fn(async (cb) => {
      listener = cb
      return () => {
        listener = null
      }
    }),
  }
  return {
    driver,
    calls,
    fireAction: (ev: NativeRestActionEvent) => listener?.(ev),
  }
}

describe('restPayload pure builders & action parsers', () => {
  it('builds a normalized rest notification + Live Activity payload with zero-drift interval', () => {
    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    const endAt = new Date(nowMs + 120_000).toISOString()
    const payload = buildRestActivityPayload({
      endAt,
      durationSeconds: 120,
      exerciseName: 'Barbell bench press',
      sessionName: 'Upper A',
      nextLabel: 'Next: Set 2 · 135 lb × 8',
      nowMs,
    })
    expect(payload).not.toBeNull()
    expect(payload!.notificationId).toBe(REST_NOTIFICATION_ID)
    expect(payload!.startAtMs).toBe(nowMs)
    expect(payload!.endAtMs).toBe(nowMs + 120_000)
    expect(payload!.title).toBe('Rest complete')
    expect(payload!.body).toBe('Next: Set 2 · 135 lb × 8 · Barbell bench press')
    expect(payload!.nextSetLabel).toBe('Next: Set 2 · 135 lb × 8')
  })

  it('rejects null, invalid, or sub-1s expired endAt timestamps', () => {
    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    expect(shouldScheduleRestAlert(nowMs + 999, nowMs)).toBe(false)
    expect(shouldScheduleRestAlert(nowMs + 1000, nowMs)).toBe(true)
    expect(buildRestActivityPayload({ endAt: null, durationSeconds: 90, exerciseName: 'Squat', nowMs })).toBeNull()
    expect(buildRestActivityPayload({ endAt: 'bad-iso', durationSeconds: 90, exerciseName: 'Squat', nowMs })).toBeNull()
    expect(buildRestActivityPayload({ endAt: new Date(nowMs - 5000).toISOString(), durationSeconds: 90, exerciseName: 'Squat', nowMs })).toBeNull()
  })

  it('parses notification actions and clifts://rest/* deep links cleanly', () => {
    expect(parseRestDeepLink('clifts://rest/add15')).toBe('add15')
    expect(parseRestDeepLink('clifts://rest/skip?from=island')).toBe('skip')
    expect(parseRestDeepLink('clifts://rest/open')).toBe('open')
    expect(parseRestDeepLink('https://example.com/rest/add15')).toBeNull()

    expect(parseRestActionId('add15')).toBe('add15')
    expect(parseRestActionId('tap')).toBe('open')
    expect(parseRestActionId('open')).toBe('open')
    expect(parseRestActionId('skip')).toBe('skip')
    expect(parseRestActionId(null, 'clifts://rest/add15')).toBe('add15')
    expect(parseRestActionId('unknown')).toBeNull()
  })
})

describe('restNotifications native coordinator', () => {
  beforeEach(() => {
    resetRestNotificationsForTests()
  })

  afterEach(() => {
    resetRestNotificationsForTests()
  })

  it('registers actions lazily, deduplicates identical syncs, and updates cleanly on +15s / cancel', async () => {
    const mock = makeMockDriver('ios', 'granted')
    await setRestTimerDriver(mock.driver)
    expect(mock.calls.registerActions).toBe(1)
    expect(mock.calls.permission).toBe(0) // Never asks permission on cold launch.

    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    const endIso = new Date(nowMs + 120_000).toISOString()

    // First sync requests permission once and schedules both OS alert & Live Activity.
    expect(await syncNativeRestTimer({ endAt: endIso, durationSeconds: 120, exerciseName: 'Barbell bench press', nextLabel: 'Next: Set 2 · 135 lb × 8', nowMs })).toBe(true)
    expect(mock.calls.permission).toBe(1)
    expect(mock.calls.scheduled).toHaveLength(1)
    expect(mock.calls.liveStarted).toHaveLength(1)

    // Identical re-render is deduplicated (0 extra OS IPC calls).
    expect(await syncNativeRestTimer({ endAt: endIso, durationSeconds: 120, exerciseName: 'Barbell bench press', nextLabel: 'Next: Set 2 · 135 lb × 8', nowMs: nowMs + 250 })).toBe(true)
    expect(mock.calls.scheduled).toHaveLength(1)
    expect(mock.calls.liveStarted).toHaveLength(1)

    // Extending rest by +15s re-schedules & updates Live Activity without re-prompting permission.
    const extendedIso = new Date(nowMs + 135_000).toISOString()
    expect(await syncNativeRestTimer({ endAt: extendedIso, durationSeconds: 135, exerciseName: 'Barbell bench press', nextLabel: 'Next: Set 2 · 135 lb × 8', nowMs: nowMs + 1000 })).toBe(true)
    expect(mock.calls.permission).toBe(1)
    expect(mock.calls.scheduled).toHaveLength(2)
    expect(mock.calls.liveStarted).toHaveLength(2)

    // Clearing rest cancels pending notification & ends Live Activity immediately.
    expect(await syncNativeRestTimer({ endAt: null, durationSeconds: 0, exerciseName: 'Barbell bench press', nowMs: nowMs + 2000 })).toBe(false)
    expect(mock.calls.cancelled).toBe(1)
    expect(mock.calls.liveEnded).toEqual([false])

    // Natural completion passes completed: true.
    await cancelNativeRestTimer(true)
    expect(mock.calls.liveEnded).toEqual([false, true])
  })

  it('keeps Live Activity running even if notification permission is denied', async () => {
    const mock = makeMockDriver('ios', 'denied')
    await setRestTimerDriver(mock.driver)

    const nowMs = Date.parse('2026-12-14T12:00:00.000Z')
    await syncNativeRestTimer({
      endAt: new Date(nowMs + 90_000).toISOString(),
      durationSeconds: 90,
      exerciseName: 'Back squat',
      nowMs,
    })

    expect(mock.calls.liveStarted).toHaveLength(1)
    expect(mock.calls.scheduled).toHaveLength(0)
  })

  it('queues cold-wake deep-link / notification actions and replays them once LiveSession subscribes', async () => {
    const mock = makeMockDriver('android', 'granted')
    await setRestTimerDriver(mock.driver)

    // Action arrives before LiveSession mounts (e.g. cold wake from notification tap).
    mock.fireAction({ action: 'add15', source: 'notification' })

    const received: NativeRestActionEvent[] = []
    const unsub = subscribeNativeRestActions((ev) => received.push(ev))
    await Promise.resolve()
    expect(received).toEqual([{ action: 'add15', source: 'notification' }])

    // Live deep link arrives while mounted.
    expect(handleNativeRestUrlOrAction(null, 'clifts://rest/skip', 'deep-link')).toBe(true)
    expect(received).toEqual([
      { action: 'add15', source: 'notification' },
      { action: 'skip', source: 'deep-link' },
    ])
    unsub()
  })

  it('wires appUrlOpen deep links through bootstrapNativePlugins into rest actions', async () => {
    const mock = makeMockDriver('ios', 'granted')
    const captured: { onUrl: ((payload: { url?: string }) => void) | null } = { onUrl: null }

    const teardown = await bootstrapNativePlugins({
      platform: 'ios',
      restTimer: mock.driver,
      app: {
        addListener: async (event, cb) => {
          if (event === 'appUrlOpen') captured.onUrl = cb
          return { remove: async () => {} }
        },
      },
    })

    const received: NativeRestActionEvent[] = []
    const unsub = subscribeNativeRestActions((ev) => received.push(ev))
    captured.onUrl?.({ url: 'clifts://rest/add15' })
    expect(received).toEqual([{ action: 'add15', source: 'deep-link' }])

    unsub()
    teardown()
  })
})
