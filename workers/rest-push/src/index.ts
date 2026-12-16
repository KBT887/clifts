// Standalone Cloudflare Worker + SQLite Durable Object (`clifts-rest-push`) for rest-timer Web Push alerts.
// Framework-free: only the Workers Durable Object primitives used here are typed inline.
// Zero persistent user data: storage is deleted immediately when the alarm fires or on cancel.

import {
  base64UrlDecode,
  isAllowedPushEndpoint,
  sendWebPush,
  type PushSubscriptionData,
} from './webpush'

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<boolean>
  deleteAll(): Promise<void>
  getAlarm(): Promise<number | null>
  setAlarm(scheduledTime: number | Date): Promise<void>
  deleteAlarm(): Promise<void>
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike
}

export interface Env {
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
}

export interface PendingRestPush {
  subscription: PushSubscriptionData
  title: string
  body: string
  tag: string
  url: string
  fireAtMs: number
}

const PENDING_KEY = 'pending'
const MAX_SCHEDULE_DELAY_MS = 24 * 60 * 60 * 1000
const MAX_TITLE_CHARS = 200
const MAX_BODY_CHARS = 500
const MAX_TAG_CHARS = 100
const MAX_URL_CHARS = 300
const NO_STORE = { 'Cache-Control': 'no-store' } as const

function empty(status: number, headers?: Record<string, string>): Response {
  return new Response(null, { status, headers: { ...NO_STORE, ...headers } })
}

function isValidP256dh(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const bytes = base64UrlDecode(value)
    return bytes.byteLength === 65 && bytes[0] === 0x04
  } catch {
    return false
  }
}

function isValidAuth(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    return base64UrlDecode(value).byteLength === 16
  } catch {
    return false
  }
}

function parsePendingPayload(raw: unknown): PendingRestPush | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>

  const sub = rec.subscription
  if (typeof sub !== 'object' || sub === null || Array.isArray(sub)) return null
  const subRec = sub as Record<string, unknown>
  if (typeof subRec.endpoint !== 'string' || !isAllowedPushEndpoint(subRec.endpoint)) return null

  const keys = subRec.keys
  if (typeof keys !== 'object' || keys === null || Array.isArray(keys)) return null
  const keysRec = keys as Record<string, unknown>
  if (!isValidP256dh(keysRec.p256dh) || !isValidAuth(keysRec.auth)) return null

  const { title, body, tag = 'clifts-rest', url = '/', fireAtMs } = rec
  if (typeof title !== 'string' || title.trim().length === 0 || title.length > MAX_TITLE_CHARS) return null
  if (typeof body !== 'string' || body.length > MAX_BODY_CHARS) return null
  if (typeof tag !== 'string' || tag.length > MAX_TAG_CHARS) return null
  if (typeof url !== 'string' || url.length > MAX_URL_CHARS) return null
  if (typeof fireAtMs !== 'number' || !Number.isFinite(fireAtMs)) return null
  if (fireAtMs <= 0 || fireAtMs > Date.now() + MAX_SCHEDULE_DELAY_MS) return null

  return {
    subscription: {
      endpoint: subRec.endpoint,
      keys: {
        p256dh: keysRec.p256dh,
        auth: keysRec.auth,
      },
    },
    title,
    body,
    tag,
    url,
    fireAtMs,
  }
}

export class RestTimerAlarmDO {
  private readonly state: DurableObjectStateLike
  private readonly env: Env
  private readonly fetchImpl?: typeof fetch

  constructor(state: DurableObjectStateLike, env: Env, fetchImpl?: typeof fetch) {
    this.state = state
    this.env = env
    this.fetchImpl = fetchImpl
  }

  async fetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname

    if (pathname === '/schedule') {
      if (request.method !== 'POST') return empty(405, { Allow: 'POST' })
      let parsedJson: unknown
      try {
        parsedJson = await request.json()
      } catch {
        return empty(400)
      }
      const pending = parsePendingPayload(parsedJson)
      if (!pending) return empty(400)

      await this.state.storage.put(PENDING_KEY, pending)
      await this.state.storage.setAlarm(pending.fireAtMs)
      return empty(202)
    }

    if (pathname === '/cancel') {
      if (request.method !== 'POST') return empty(405, { Allow: 'POST' })
      await this.state.storage.deleteAlarm()
      await this.state.storage.deleteAll()
      return empty(200)
    }

    return empty(404)
  }

  async alarm(): Promise<void> {
    const pending = await this.state.storage.get<PendingRestPush>(PENDING_KEY)
    // Delete all state immediately so no subscription or workout text persists after alarm fires.
    await this.state.storage.deleteAll()

    if (!pending) return

    const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = this.env
    if (!publicKey || !privateKey || !subject) return
    if (!isAllowedPushEndpoint(pending.subscription.endpoint)) return

    try {
      const res = await sendWebPush({
        subscription: pending.subscription,
        payload: {
          title: pending.title,
          body: pending.body,
          tag: pending.tag,
          url: pending.url,
        },
        vapid: { subject, publicKey, privateKey },
        fetchImpl: this.fetchImpl ?? fetch,
      })
      // 404/410 = expired/unsubscribed push registration; swallow cleanly without retrying.
      if (res.status === 404 || res.status === 410 || !res.ok) {
        return
      }
    } catch {
      // Storage is already cleared; swallow transport errors so the alarm does not retry forever.
    }
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response('Not found', { status: 404, headers: NO_STORE })
  },
}
