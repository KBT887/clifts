// Cloudflare Pages Function: POST /api/feedback. Anonymous feedback relayed to a private Discord-compatible webhook.
// Framework-free: only the bits of the Workers runtime it uses are typed here. Never log the body, IP or hash.

interface KV {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export interface Env {
  FEEDBACK_WEBHOOK_URL?: string
  IP_SALT?: string
  SITE_ORIGIN?: string
  FEEDBACK_KV?: KV
}

interface Context {
  request: Request
  env: Env
}

const CATEGORIES = ['bug', 'feature', 'lift-request'] as const
const MAX_BODY_BYTES = 4096
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 3

const empty = (status: number, headers?: Record<string, string>) => new Response(null, { status, headers })

/** Body as text, or null once it passes `max` bytes (read in chunks, so a huge body is never buffered). */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return new Blob(chunks as BlobPart[]).text()
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Discord-safe text: inside a code block nothing renders as a link or mention, backticks cannot close the block,
 * and a zero-width space after every @ stops @everyone even if the block were broken. allowed_mentions is the backstop.
 */
export function webhookContent(category: string, message: string, appVersion: string): string {
  const safe = message.replace(/`/g, 'ˋ').replace(/@/g, '@​')
  return `**Feedback** · ${category}${appVersion ? ` · v${appVersion}` : ''}\n\`\`\`text\n${safe}\n\`\`\``
}

const TITLE_LABEL: Record<string, string> = { bug: 'Bug', feature: 'Idea', 'lift-request': 'Missing lift' }

/** Forum post title (Discord caps it at 100). The webhook targets a forum channel, which requires one per message. */
export function threadTitle(category: string, message: string): string {
  const oneLine = message.replace(/\s+/g, ' ').trim().replace(/@/g, '@​')
  const head = `${TITLE_LABEL[category] ?? 'Feedback'}: `
  const room = 100 - head.length
  return head + (oneLine.length > room ? `${oneLine.slice(0, room - 1)}…` : oneLine)
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const { FEEDBACK_WEBHOOK_URL: webhook, IP_SALT: salt, SITE_ORIGIN: origin, FEEDBACK_KV: kv } = env
  if (!webhook || !salt || !origin || !kv) return empty(503)
  if (request.headers.get('Origin') !== origin) return empty(403)
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return empty(400)

  const text = await readCapped(request, MAX_BODY_BYTES)
  if (text === null) return empty(400)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return empty(400)
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return empty(400)
  const { category, message, appVersion = '', website = '' } = body as Record<string, unknown>
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return empty(400)
  if (typeof message !== 'string' || message.trim().length < 10 || message.length > 1500) return empty(400)
  if (typeof appVersion !== 'string' || !/^[\w.+-]{0,40}$/.test(appVersion)) return empty(400)
  if (typeof website !== 'string') return empty(400)
  // Honeypot: a bot filled the hidden field. Look successful, send nothing.
  if (website !== '') return empty(204)

  // Daily salt: the same IP maps to a new key every UTC day, so no long-lived identifier is stored.
  const day = new Date().toISOString().slice(0, 10)
  const key = `rl:${await sha256Hex(`${salt}:${day}:${request.headers.get('CF-Connecting-IP') ?? ''}`)}`
  const now = Date.now()
  let hits: number[] = []
  try {
    const parsed: unknown = JSON.parse((await kv.get(key)) ?? '[]')
    if (Array.isArray(parsed)) hits = parsed.filter((t): t is number => typeof t === 'number' && now - t < WINDOW_MS)
  } catch {
    // A corrupt counter starts fresh rather than blocking the sender forever.
  }
  if (hits.length >= MAX_PER_WINDOW) {
    const retryAfter = Math.max(1, Math.ceil((Math.min(...hits) + WINDOW_MS - now) / 1000))
    return empty(429, { 'Retry-After': String(retryAfter) })
  }
  await kv.put(key, JSON.stringify([...hits, now]), { expirationTtl: WINDOW_MS / 1000 })

  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: webhookContent(category as string, message, appVersion),
        thread_name: threadTitle(category as string, message),
        username: "C' Lifts feedback",
        allowed_mentions: { parse: [] },
      }),
    })
    if (!res.ok) return empty(502)
  } catch {
    return empty(502)
  }
  return empty(204)
}

/** Every other method. */
export const onRequest = ({ request, env }: Context): Promise<Response> | Response =>
  request.method === 'POST' ? onRequestPost({ request, env }) : empty(405, { Allow: 'POST' })
