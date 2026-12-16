import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelWebRestPush,
  disableWebRestPush,
  enableWebRestPush,
  isIosNonStandalone,
  isWebPushSupported,
  resetRestPushCache,
  scheduleWebRestPush,
  showLocalRestDoneFallback,
  urlBase64ToUint8Array,
  warmWebRestPush,
} from './restPush'

// Valid URL-safe base64 string containing '-' and '_' and no '=' padding.
const SAMPLE_B64URL = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'

function makeSubscription(overrides: {
  endpoint?: string
  p256dh?: string
  auth?: string
  unsubscribe?: () => Promise<boolean>
} = {}) {
  const endpoint = overrides.endpoint ?? 'https://push.example/sub/abc123'
  const p256dh = overrides.p256dh ?? 'BKeyP256dhValue'
  const auth = overrides.auth ?? 'AuthSecretValue'
  return {
    endpoint,
    unsubscribe: overrides.unsubscribe ?? vi.fn(async () => true),
    toJSON: () => ({
      endpoint,
      keys: { p256dh, auth },
    }),
  }
}

function stubBrowser(opts: {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
  standaloneNav?: boolean
  standaloneMedia?: boolean
  hasNotification?: boolean
  permission?: NotificationPermission
  requestPermission?: () => Promise<NotificationPermission>
  hasServiceWorker?: boolean
  hasPushManager?: boolean
  registration?: {
    pushManager?: {
      getSubscription: () => Promise<ReturnType<typeof makeSubscription> | null>
      subscribe: (options: PushSubscriptionOptionsInit) => Promise<ReturnType<typeof makeSubscription>>
    }
    showNotification?: (title: string, options?: NotificationOptions) => Promise<void>
  } | null
  readyPromise?: Promise<unknown>
  getRegistration?: () => Promise<unknown>
  visibilityState?: DocumentVisibilityState
} = {}) {
  const {
    userAgent = 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0.0.0 Mobile',
    platform = 'Linux armv8l',
    maxTouchPoints = 5,
    standaloneNav = false,
    standaloneMedia = false,
    hasNotification = true,
    permission = 'default',
    requestPermission = vi.fn(async () => 'granted' as NotificationPermission),
    hasServiceWorker = true,
    hasPushManager = true,
    registration = {
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => makeSubscription()),
      },
      showNotification: vi.fn(async () => undefined),
    },
    readyPromise,
    getRegistration,
    visibilityState = 'visible',
  } = opts

  const NotificationMock = Object.assign(vi.fn(), {
    permission,
    requestPermission,
  })

  const win: Record<string, unknown> = {
    matchMedia: vi.fn(() => ({ matches: standaloneMedia })),
  }
  if (hasNotification) win.Notification = NotificationMock
  if (hasPushManager) win.PushManager = function PushManager() {}

  const nav: Record<string, unknown> = {
    userAgent,
    platform,
    maxTouchPoints,
    standalone: standaloneNav,
  }
  if (hasServiceWorker) {
    nav.serviceWorker = {
      ready: readyPromise ?? Promise.resolve(registration),
      getRegistration: getRegistration ?? vi.fn(async () => registration ?? undefined),
    }
  }

  vi.stubGlobal('window', win)
  vi.stubGlobal('navigator', nav)
  if (hasNotification) {
    vi.stubGlobal('Notification', NotificationMock)
  } else {
    vi.stubGlobal('Notification', undefined)
  }
  vi.stubGlobal('document', { visibilityState })

  return { NotificationMock, win, nav, registration }
}

beforeEach(() => {
  vi.restoreAllMocks()
  resetRestPushCache()
})

afterEach(() => {
  resetRestPushCache()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('urlBase64ToUint8Array', () => {
  it('decodes URL-safe base64 without padding into exact bytes', () => {
    // "hello?world>" in standard base64 is "aGVsbG8/d29ybGQ+", URL-safe is "aGVsbG8_d29ybGQ-"
    const bytes = urlBase64ToUint8Array('aGVsbG8_d29ybGQ-')
    expect(Array.from(bytes)).toEqual(Array.from(new TextEncoder().encode('hello?world>')))
  })

  it('decodes a 65-byte uncompressed VAPID public key', () => {
    const key = urlBase64ToUint8Array(SAMPLE_B64URL)
    expect(key).toBeInstanceOf(Uint8Array)
    expect(key.length).toBe(65)
    expect(key[0]).toBe(0x04)
  })
})

describe('isWebPushSupported', () => {
  it('returns true when Notification, serviceWorker, and PushManager exist', () => {
    stubBrowser()
    expect(isWebPushSupported()).toBe(true)
  })

  it('returns false when PushManager is missing', () => {
    stubBrowser({ hasPushManager: false })
    expect(isWebPushSupported()).toBe(false)
  })

  it('returns false when serviceWorker is missing', () => {
    stubBrowser({ hasServiceWorker: false })
    expect(isWebPushSupported()).toBe(false)
  })
})

describe('isIosNonStandalone', () => {
  it('returns true on iPhone Safari browser tab', () => {
    stubBrowser({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
      platform: 'iPhone',
      standaloneMedia: false,
      standaloneNav: false,
    })
    expect(isIosNonStandalone()).toBe(true)
  })

  it('returns true on iPadOS desktop-mode Safari tab', () => {
    stubBrowser({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
      standaloneMedia: false,
      standaloneNav: false,
    })
    expect(isIosNonStandalone()).toBe(true)
  })

  it('returns false on iPhone installed Home Screen PWA (display-mode: standalone)', () => {
    stubBrowser({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)',
      platform: 'iPhone',
      standaloneMedia: true,
    })
    expect(isIosNonStandalone()).toBe(false)
  })

  it('returns false on iPhone when navigator.standalone is true', () => {
    stubBrowser({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)',
      platform: 'iPhone',
      standaloneNav: true,
    })
    expect(isIosNonStandalone()).toBe(false)
  })

  it('returns false on Android/desktop browsers', () => {
    stubBrowser()
    expect(isIosNonStandalone()).toBe(false)
  })
})

describe('enableWebRestPush', () => {
  it('returns ios-install on iOS non-standalone Safari without calling fetch', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)',
      platform: 'iPhone',
      hasNotification: false,
      hasPushManager: false,
    })

    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'ios-install' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns unsupported when Push APIs are absent on non-iOS browsers', async () => {
    stubBrowser({ hasPushManager: false })
    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('requests Notification permission BEFORE fetching /api/rest-push and subscribes with VAPID key', async () => {
    const callOrder: string[] = []
    const subscribe = vi.fn(async (opts: PushSubscriptionOptionsInit) => {
      callOrder.push('subscribe')
      expect(opts.userVisibleOnly).toBe(true)
      expect(opts.applicationServerKey).toBeInstanceOf(Uint8Array)
      expect((opts.applicationServerKey as Uint8Array).length).toBe(65)
      return makeSubscription()
    })
    const requestPermission = vi.fn(async () => {
      callOrder.push('requestPermission')
      return 'granted' as NotificationPermission
    })
    const fetchSpy = vi.fn(async () => {
      callOrder.push('fetch')
      return new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      permission: 'default',
      requestPermission,
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => null),
          subscribe,
        },
      },
    })

    expect(await enableWebRestPush()).toEqual({ ok: true })
    expect(callOrder).toEqual(['requestPermission', 'fetch', 'subscribe'])
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/rest-push',
      expect.objectContaining({
        method: 'GET',
        headers: { Accept: 'application/json' },
      }),
    )
  })

  it('pre-warmed fast path caches swReg + VAPID key and subscribes with ZERO fetch or getSubscription calls during the tap', async () => {
    const callOrder: string[] = []
    const getSubscription = vi.fn(async () => {
      callOrder.push('getSubscription')
      return null
    })
    const subscribe = vi.fn(async (opts: PushSubscriptionOptionsInit) => {
      callOrder.push('subscribe')
      expect(opts.userVisibleOnly).toBe(true)
      expect(opts.applicationServerKey).toBeInstanceOf(Uint8Array)
      expect((opts.applicationServerKey as Uint8Array).length).toBe(65)
      return makeSubscription()
    })
    const requestPermission = vi.fn(async () => {
      callOrder.push('requestPermission')
      return 'granted' as NotificationPermission
    })
    const fetchSpy = vi.fn(async () => {
      callOrder.push('fetch')
      return new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchSpy)
    const getRegistration = vi.fn(async () => {
      callOrder.push('getRegistration')
      return {
        pushManager: { getSubscription, subscribe },
      }
    })
    stubBrowser({
      permission: 'default',
      requestPermission,
      getRegistration,
      registration: {
        pushManager: { getSubscription, subscribe },
      },
    })

    // Background warm on mount populates SW registration + decoded VAPID key.
    await warmWebRestPush()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    callOrder.length = 0
    fetchSpy.mockClear()
    getRegistration.mockClear()

    // User tap hits the synchronous pre-warmed fast path: permission -> subscribe directly.
    expect(await enableWebRestPush()).toEqual({ ok: true })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(getRegistration).not.toHaveBeenCalled()
    expect(getSubscription).not.toHaveBeenCalled()
    expect(callOrder).toEqual(['requestPermission', 'subscribe'])
  })

  it('cold path NotAllowedError returns retry-tap while populating cache so the 2nd tap succeeds with zero fetches', async () => {
    const existingSub = makeSubscription()
    const notAllowed = Object.assign(new Error('User gesture required'), { name: 'NotAllowedError' })
    const subscribe = vi
      .fn<(_: PushSubscriptionOptionsInit) => Promise<ReturnType<typeof makeSubscription>>>()
      .mockRejectedValueOnce(notAllowed)
      .mockResolvedValueOnce(existingSub)
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchSpy)
    const { NotificationMock } = stubBrowser({
      permission: 'default',
      requestPermission: vi.fn(async () => {
        NotificationMock.permission = 'granted'
        return 'granted' as NotificationPermission
      }),
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => null),
          subscribe,
        },
      },
    })

    // 1st tap (cold): iOS strips gesture token during fetch/SW wait -> retry-tap, cache now warm.
    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'retry-tap' })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // 2nd tap: permission is already granted and cache is warm -> zero fetch(), subscribe succeeds immediately.
    fetchSpy.mockClear()
    expect(await enableWebRestPush()).toEqual({ ok: true })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  it('returns sw-not-ready when navigator.serviceWorker.ready hangs past the 4 s timeout', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), { status: 200 })),
    )
    stubBrowser({
      permission: 'granted',
      getRegistration: vi.fn(async () => undefined),
      readyPromise: new Promise(() => {}),
    })

    const pending = enableWebRestPush()
    await vi.advanceTimersByTimeAsync(4100)
    expect(await pending).toEqual({ ok: false, reason: 'sw-not-ready' })
  })

  it('falls back to an existing push subscription if subscribe rejects while already subscribed', async () => {
    const existing = makeSubscription()
    const subscribe = vi.fn(async () => {
      throw Object.assign(new Error('Already subscribed'), { name: 'InvalidStateError' })
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), { status: 200 })),
    )
    stubBrowser({
      permission: 'granted',
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => existing),
          subscribe,
        },
      },
    })

    expect(await enableWebRestPush()).toEqual({ ok: true })
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  it('returns denied when Notification permission is declined', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      permission: 'default',
      requestPermission: vi.fn(async () => 'denied' as NotificationPermission),
    })

    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'denied' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns server-unavailable when /api/rest-push is disabled or unreachable', async () => {
    stubBrowser({ permission: 'granted' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: false }), { status: 200 })))
    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'server-unavailable' })

    resetRestPushCache()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    expect(await enableWebRestPush()).toEqual({ ok: false, reason: 'server-unavailable' })
  })

  it('returns failed with detail when PushManager.subscribe throws an unexpected error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ enabled: true, publicKey: SAMPLE_B64URL }), { status: 200 })),
    )
    stubBrowser({
      permission: 'granted',
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => null),
          subscribe: vi.fn(async () => {
            throw new Error('push service error')
          }),
        },
      },
    })

    expect(await enableWebRestPush()).toEqual({
      ok: false,
      reason: 'failed',
      detail: 'push service error',
    })
  })
})

describe('scheduleWebRestPush', () => {
  it('posts subscription, delaySeconds, title, and body with keepalive: true', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T12:00:00.000Z'))
    const sub = makeSubscription()
    const fetchSpy = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    const ok = await scheduleWebRestPush({
      endAt: '2026-12-16T12:01:30.000Z',
      exerciseName: 'Bench Press',
      nextLabel: 'Set 3 · 185 lb × 6',
    })
    expect(ok).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('/api/rest-push')
    expect(init?.method).toBe('POST')
    expect(init?.keepalive).toBe(true)
    expect(JSON.parse(String(init?.body))).toEqual({
      action: 'schedule',
      subscription: {
        endpoint: 'https://push.example/sub/abc123',
        keys: { p256dh: 'BKeyP256dhValue', auth: 'AuthSecretValue' },
      },
      delaySeconds: 90,
      title: 'Rest done',
      body: 'Next: Set 3 · 185 lb × 6',
    })
  })

  it('does not double-prefix nextLabel that already starts with Next: and falls back to exerciseName when absent', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T12:00:00.000Z'))
    const sub = makeSubscription()
    const fetchSpy = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response('{}', { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    await scheduleWebRestPush({
      endAt: '2026-12-16T12:01:00.000Z',
      exerciseName: 'Bench Press',
      nextLabel: 'Next: Set 2 · 185 lb × 6',
    })
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).body).toBe(
      'Next: Set 2 · 185 lb × 6',
    )

    await scheduleWebRestPush({
      endAt: '2026-12-16T12:01:00.000Z',
      exerciseName: 'Barbell Row',
      nextLabel: null,
    })
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)).body).toBe(
      'Time for your next set of Barbell Row.',
    )
  })

  it('returns false without fetching when delaySeconds is below 2 or above 900', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T12:00:00.000Z'))
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const sub = makeSubscription()
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    expect(await scheduleWebRestPush({ endAt: '2026-12-16T12:00:01.000Z', exerciseName: 'Squat' })).toBe(false)
    expect(await scheduleWebRestPush({ endAt: '2026-12-16T12:16:00.000Z', exerciseName: 'Squat' })).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns false silently when offline or unsubscribed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T12:00:00.000Z'))
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const sub = makeSubscription()
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    expect(await scheduleWebRestPush({ endAt: '2026-12-16T12:01:00.000Z', exerciseName: 'Squat' })).toBe(false)

    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => null),
          subscribe: vi.fn(async () => sub),
        },
      },
    })
    expect(await scheduleWebRestPush({ endAt: '2026-12-16T12:01:00.000Z', exerciseName: 'Squat' })).toBe(false)
  })
})

describe('cancelWebRestPush and disableWebRestPush', () => {
  it('cancels the current subscription endpoint with keepalive: true and ignores offline errors', async () => {
    const sub = makeSubscription({ endpoint: 'https://push.example/sub/xyz' })
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    await cancelWebRestPush()
    expect(fetchSpy).toHaveBeenCalledWith('/api/rest-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'cancel',
        subscription: { endpoint: 'https://push.example/sub/xyz' },
      }),
    })

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    await expect(cancelWebRestPush()).resolves.toBeUndefined()
  })

  it('disableWebRestPush cancels before unsubscribing', async () => {
    const order: string[] = []
    const unsubscribe = vi.fn(async () => {
      order.push('unsubscribe')
      return true
    })
    const sub = makeSubscription({ unsubscribe })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        order.push('cancel')
        return new Response('{}', { status: 200 })
      }),
    )
    stubBrowser({
      registration: {
        pushManager: {
          getSubscription: vi.fn(async () => sub),
          subscribe: vi.fn(async () => sub),
        },
      },
    })

    await disableWebRestPush()
    expect(order).toEqual(['cancel', 'unsubscribe'])
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})

describe('showLocalRestDoneFallback', () => {
  it('shows notification with tag clifts-rest when hidden and permission is granted', async () => {
    const showNotification = vi.fn(async () => undefined)
    stubBrowser({
      permission: 'granted',
      visibilityState: 'hidden',
      registration: { showNotification },
    })

    expect(
      await showLocalRestDoneFallback({ exerciseName: 'Bench Press', nextLabel: 'Set 2 · 185 lb × 6' }),
    ).toBe(true)
    expect(showNotification).toHaveBeenCalledWith('Rest done', {
      body: 'Next: Set 2 · 185 lb × 6',
      tag: 'clifts-rest',
      icon: '/icons/icon-192.png',
    })
  })

  it('does not show notification when page is visible or permission is not granted', async () => {
    const showNotification = vi.fn(async () => undefined)
    stubBrowser({
      permission: 'granted',
      visibilityState: 'visible',
      registration: { showNotification },
    })
    expect(await showLocalRestDoneFallback({ exerciseName: 'Bench Press' })).toBe(false)

    stubBrowser({
      permission: 'default',
      visibilityState: 'hidden',
      registration: { showNotification },
    })
    expect(await showLocalRestDoneFallback({ exerciseName: 'Bench Press' })).toBe(false)
    expect(showNotification).not.toHaveBeenCalled()
  })
})
