// Lazy-loaded Web Push client for opt-in lock-screen rest timer alerts (Web PWA only).
// Zero external dependencies; never imported by the entry chunk.

export type EnableWebRestPushFailureReason =
  | 'ios-install'
  | 'unsupported'
  | 'denied'
  | 'server-unavailable'
  | 'retry-tap'
  | 'sw-not-ready'
  | 'failed'

export type EnableWebRestPushResult =
  | { ok: true }
  | { ok: false; reason: EnableWebRestPushFailureReason; detail?: string }

export interface ScheduleWebRestPushInput {
  endAt: string
  exerciseName: string
  nextLabel?: string | null
}

export interface LocalRestDoneFallbackInput {
  exerciseName: string
  nextLabel?: string | null
}

const REST_PUSH_ENDPOINT = '/api/rest-push'
const REST_PUSH_TAG = 'clifts-rest'
const REST_PUSH_ICON = '/icons/icon-192.png'
const MIN_DELAY_SECONDS = 2
const MAX_DELAY_SECONDS = 900
const SW_READY_TIMEOUT_MS = 4000
const VAPID_FETCH_TIMEOUT_MS = 5000

// Pre-warm cache populated on mount so tapping "Rest alerts" on iOS Safari calls
// Notification.requestPermission() -> pushManager.subscribe() without an intervening
// fetch() or serviceWorker.ready await that strips WebKit's transient user activation.
let cachedSwReg: ServiceWorkerRegistration | null = null
let cachedPublicKeyBytes: Uint8Array<ArrayBuffer> | null = null
let cachedServerUnavailable = false
let warmInFlight: Promise<void> | null = null

/** Clears the module-level pre-warm cache (primarily for unit tests). */
export function resetRestPushCache(): void {
  cachedSwReg = null
  cachedPublicKeyBytes = null
  cachedServerUnavailable = false
  warmInFlight = null
}

/** Converts a URL-safe base64 VAPID public key into a Uint8Array suitable for PushManager.subscribe. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const cleaned = base64Url.trim()
  const padding = '='.repeat((4 - (cleaned.length % 4)) % 4)
  const base64 = (cleaned + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const buf = new ArrayBuffer(raw.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** True when the browser exposes Notification, ServiceWorker, and PushManager APIs. */
export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  )
}

/** True on iPhone/iPad when running in Safari browser tabs rather than installed Home Screen standalone mode. */
export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ua = navigator.userAgent ?? ''
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  if (!isIos) return false
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return !standalone
}

function formatRestPushBody(exerciseName: string, nextLabel?: string | null): string {
  const trimmedNext = nextLabel?.trim()
  if (trimmedNext) {
    return /^(next|up next):/i.test(trimmedNext) ? trimmedNext : `Next: ${trimmedNext}`
  }
  const name = exerciseName.trim() || 'your workout'
  return `Time for your next set of ${name}.`
}

function errorName(err: unknown): string {
  return err && typeof err === 'object' && 'name' in err && typeof err.name === 'string' ? err.name.trim() : ''
}

function errorDetail(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined
  const name = errorName(err)
  if (name && name !== 'Error') return name
  const msg = 'message' in err && typeof err.message === 'string' ? err.message.trim() : ''
  if (msg) return msg.slice(0, 80)
  return name || undefined
}

async function waitForSwRegistration(timeoutMs = SW_READY_TIMEOUT_MS): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    const existing = await navigator.serviceWorker.getRegistration?.()
    if (existing?.pushManager && (existing.active || (!existing.installing && !existing.waiting))) {
      return existing
    }
  } catch {
    // Fall through to serviceWorker.ready race.
  }
  let timerId: ReturnType<typeof setTimeout> | undefined
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready.catch(() => null),
      new Promise<null>((resolve) => {
        timerId = setTimeout(() => resolve(null), timeoutMs)
      }),
    ])
    return reg ?? null
  } finally {
    if (timerId !== undefined) clearTimeout(timerId)
  }
}

async function fetchVapidPublicKeyBytes(
  timeoutMs = VAPID_FETCH_TIMEOUT_MS,
): Promise<{ ok: true; keyBytes: Uint8Array<ArrayBuffer> } | { ok: false; disabled: boolean }> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  let timerId: ReturnType<typeof setTimeout> | undefined
  try {
    const init: RequestInit = {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    }
    const res = await Promise.race([
      fetch(REST_PUSH_ENDPOINT, init),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          controller?.abort()
          reject(new Error('timeout'))
        }, timeoutMs)
      }),
    ])
    if (!res.ok) return { ok: false, disabled: false }
    const data = (await res.json()) as { enabled?: unknown; publicKey?: unknown }
    if (data.enabled !== true || typeof data.publicKey !== 'string' || data.publicKey.trim() === '') {
      return { ok: false, disabled: data.enabled === false }
    }
    return { ok: true, keyBytes: urlBase64ToUint8Array(data.publicKey.trim()) }
  } catch {
    return { ok: false, disabled: false }
  } finally {
    if (timerId !== undefined) clearTimeout(timerId)
  }
}

/**
 * Background pre-warm run on mount (no user gesture needed): caches the active Service Worker
 * registration and decoded VAPID public key so the eventual tap can call pushManager.subscribe()
 * without losing iOS Safari's transient user activation.
 */
export async function warmWebRestPush(): Promise<void> {
  if (isIosNonStandalone() || !isWebPushSupported()) return
  if (cachedSwReg?.pushManager && cachedPublicKeyBytes) return
  if (warmInFlight) return warmInFlight
  warmInFlight = (async () => {
    const tasks: Promise<void>[] = []
    if (!cachedSwReg?.pushManager) {
      tasks.push(
        waitForSwRegistration(SW_READY_TIMEOUT_MS).then((reg) => {
          if (reg?.pushManager) cachedSwReg = reg
        }),
      )
    }
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    if (!cachedPublicKeyBytes && !cachedServerUnavailable && !offline) {
      tasks.push(
        fetchVapidPublicKeyBytes(VAPID_FETCH_TIMEOUT_MS).then((result) => {
          if (result.ok) {
            cachedPublicKeyBytes = result.keyBytes
            cachedServerUnavailable = false
          } else if (result.disabled) {
            cachedServerUnavailable = true
          }
        }),
      )
    }
    await Promise.all(tasks)
  })().finally(() => {
    warmInFlight = null
  })
  return warmInFlight
}

async function subscribeWithFallback(
  reg: ServiceWorkerRegistration,
  keyBytes: Uint8Array<ArrayBuffer>,
): Promise<EnableWebRestPushResult> {
  try {
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes,
    })
    if (sub) return { ok: true }
    const existing = await reg.pushManager.getSubscription().catch(() => null)
    return existing ? { ok: true } : { ok: false, reason: 'failed' }
  } catch (err) {
    const existing = await reg.pushManager.getSubscription().catch(() => null)
    if (existing) return { ok: true }
    const name = errorName(err)
    if (name === 'NotAllowedError') {
      return Notification.permission === 'denied'
        ? { ok: false, reason: 'denied' }
        : { ok: false, reason: 'retry-tap' }
    }
    if (name === 'InvalidStateError' && cachedSwReg === reg) {
      cachedSwReg = null
    }
    const detail = errorDetail(err)
    return detail ? { ok: false, reason: 'failed', detail } : { ok: false, reason: 'failed' }
  }
}

/**
 * Opts the browser into Web Push rest alerts.
 * MUST be invoked directly inside a user click gesture so iOS Safari's transient activation
 * covers Notification.requestPermission() and pushManager.subscribe() without intervening awaits.
 */
export async function enableWebRestPush(): Promise<EnableWebRestPushResult> {
  if (isIosNonStandalone()) return { ok: false, reason: 'ios-install' }
  if (!isWebPushSupported()) return { ok: false, reason: 'unsupported' }

  // Pre-warmed fast path: ZERO fetch(), ZERO serviceWorker.ready, ZERO getSubscription()
  // between permission and pushManager.subscribe().
  if (cachedSwReg?.pushManager && cachedPublicKeyBytes) {
    const reg = cachedSwReg
    const keyBytes = cachedPublicKeyBytes
    if (Notification.permission === 'denied') return { ok: false, reason: 'denied' }
    if (Notification.permission !== 'granted') {
      let permission: NotificationPermission
      try {
        permission = await Notification.requestPermission()
      } catch (err) {
        const detail = errorDetail(err)
        return detail ? { ok: false, reason: 'failed', detail } : { ok: false, reason: 'failed' }
      }
      if (permission !== 'granted') return { ok: false, reason: 'denied' }
    }
    return subscribeWithFallback(reg, keyBytes)
  }

  if (cachedServerUnavailable && !cachedPublicKeyBytes) {
    return { ok: false, reason: 'server-unavailable' }
  }

  // Cold path (user tapped before warm finished): request permission FIRST synchronously in click,
  // then populate both caches with bounded timeouts and attempt subscribe (returning 'retry-tap'
  // if iOS Safari dropped gesture activation during the cold fetch/SW wait).
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied' }
  if (Notification.permission !== 'granted') {
    let permission: NotificationPermission
    try {
      permission = await Notification.requestPermission()
    } catch (err) {
      const detail = errorDetail(err)
      return detail ? { ok: false, reason: 'failed', detail } : { ok: false, reason: 'failed' }
    }
    if (permission !== 'granted') return { ok: false, reason: 'denied' }
  }

  const [keyResult, reg] = await Promise.all([
    cachedPublicKeyBytes
      ? Promise.resolve({ ok: true as const, keyBytes: cachedPublicKeyBytes })
      : fetchVapidPublicKeyBytes(VAPID_FETCH_TIMEOUT_MS),
    cachedSwReg?.pushManager ? Promise.resolve(cachedSwReg) : waitForSwRegistration(SW_READY_TIMEOUT_MS),
  ])

  if (reg?.pushManager) cachedSwReg = reg
  if (keyResult.ok) {
    cachedPublicKeyBytes = keyResult.keyBytes
    cachedServerUnavailable = false
  } else if (keyResult.disabled) {
    cachedServerUnavailable = true
  }

  if (!keyResult.ok) return { ok: false, reason: 'server-unavailable' }
  if (!reg) return { ok: false, reason: 'sw-not-ready' }
  if (!reg.pushManager) return { ok: false, reason: 'unsupported' }

  return subscribeWithFallback(reg, keyResult.keyBytes)
}

/** Cancels any pending scheduled rest alert for the current push endpoint (silently ignores offline errors). */
export async function cancelWebRestPush(): Promise<void> {
  if (!isWebPushSupported()) return
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager?.getSubscription()
    if (!sub?.endpoint) return
    await fetch(REST_PUSH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'cancel',
        subscription: { endpoint: sub.endpoint },
      }),
    })
  } catch {
    // Offline or relay unavailable; silently ignore.
  }
}

/** Cancels any pending rest alert and unsubscribes the browser's push subscription. */
export async function disableWebRestPush(): Promise<void> {
  if (!isWebPushSupported()) return
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager?.getSubscription()
    if (!sub) return
    await cancelWebRestPush()
    await sub.unsubscribe()
  } catch {
    // Best-effort cleanup; never block turning alerts off.
  }
}

/** Schedules a one-shot Web Push alert for `endAt` (2..900 s from now). Returns false silently if offline or unsubscribed. */
export async function scheduleWebRestPush({
  endAt,
  exerciseName,
  nextLabel,
}: ScheduleWebRestPushInput): Promise<boolean> {
  const endMs = Date.parse(endAt)
  if (!Number.isFinite(endMs)) return false
  const delaySeconds = Math.round((endMs - Date.now()) / 1000)
  if (delaySeconds < MIN_DELAY_SECONDS || delaySeconds > MAX_DELAY_SECONDS) return false
  if (!isWebPushSupported()) return false
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager?.getSubscription()
    if (!sub) return false
    const subJson = sub.toJSON()
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) return false
    const res = await fetch(REST_PUSH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'schedule',
        subscription: {
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
        },
        delaySeconds,
        title: 'Rest done',
        body: formatRestPushBody(exerciseName, nextLabel),
      }),
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * Local fallback notification when rest finishes naturally while the tab is hidden.
 * Uses the same `clifts-rest` tag as Web Push so browsers replace rather than duplicate.
 */
export async function showLocalRestDoneFallback({
  exerciseName,
  nextLabel,
}: LocalRestDoneFallbackInput): Promise<boolean> {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return false
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return false
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg?.showNotification) return false
    await reg.showNotification('Rest done', {
      body: formatRestPushBody(exerciseName, nextLabel),
      tag: REST_PUSH_TAG,
      icon: REST_PUSH_ICON,
    })
    return true
  } catch {
    return false
  }
}
