// Lazy-loaded Web Push client for opt-in lock-screen rest timer alerts (Web PWA only).
// Zero external dependencies; never imported by the entry chunk.

export type EnableWebRestPushFailureReason =
  | 'ios-install'
  | 'unsupported'
  | 'denied'
  | 'server-unavailable'
  | 'failed'

export type EnableWebRestPushResult =
  | { ok: true }
  | { ok: false; reason: EnableWebRestPushFailureReason }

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

/**
 * Opts the browser into Web Push rest alerts.
 * MUST be invoked directly inside a user click gesture so iOS Safari's transient activation
 * covers Notification.requestPermission() before any network await.
 */
export async function enableWebRestPush(): Promise<EnableWebRestPushResult> {
  if (isIosNonStandalone()) return { ok: false, reason: 'ios-install' }
  if (!isWebPushSupported()) return { ok: false, reason: 'unsupported' }

  // Request permission FIRST while still inside transient user activation.
  let permission: NotificationPermission
  try {
    if (Notification.permission === 'granted') {
      permission = 'granted'
    } else if (Notification.permission === 'denied') {
      return { ok: false, reason: 'denied' }
    } else {
      permission = await Notification.requestPermission()
    }
  } catch {
    return { ok: false, reason: 'failed' }
  }
  if (permission !== 'granted') return { ok: false, reason: 'denied' }

  let publicKey = ''
  try {
    const res = await fetch(REST_PUSH_ENDPOINT, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return { ok: false, reason: 'server-unavailable' }
    const data = (await res.json()) as { enabled?: unknown; publicKey?: unknown }
    if (data.enabled !== true || typeof data.publicKey !== 'string' || data.publicKey.trim() === '') {
      return { ok: false, reason: 'server-unavailable' }
    }
    publicKey = data.publicKey.trim()
  } catch {
    return { ok: false, reason: 'server-unavailable' }
  }

  try {
    const reg = await navigator.serviceWorker.ready
    if (!reg?.pushManager) return { ok: false, reason: 'unsupported' }
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
    }
    return sub ? { ok: true } : { ok: false, reason: 'failed' }
  } catch {
    return { ok: false, reason: 'failed' }
  }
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
