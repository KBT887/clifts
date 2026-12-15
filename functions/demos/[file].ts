// Cloudflare Pages Function: GET/HEAD /demos/:file.
// Cloudflare Pages static asset serving can answer Range requests with 200 OK instead of 206 Partial Content,
// which stops first-visit iOS Safari <video> playback before the Service Worker takes control.
// This handler serves spec-compliant 206 Partial Content (RFC 9110) and immutable cache headers for /demos/*.
// Function responses bypass `public/_headers`, so the site's security headers are attached here too.
import { SECURITY_HEADERS } from '../_shared/headers'

interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
}

export interface DemoEnv {
  ASSETS?: AssetsBinding
}

interface Context {
  request: Request
  env: DemoEnv
}

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
const NO_STORE = { 'Cache-Control': 'no-store', ...SECURITY_HEADERS } as const
const DEMO_FILE_RE = /^\/demos\/[a-z0-9_-]+\.[a-f0-9]+\.(mp4|webp)$/i

export interface ByteRange {
  start: number
  end: number
}

/**
 * Parses a single RFC 9110 byte range (`bytes=start-end`, `bytes=start-`, `bytes=-suffix`).
 * Returns `'invalid'` if syntax is unsupported/multi-range (caller falls back to 200),
 * `'unsatisfiable'` for out-of-bounds ranges (caller returns 416), or `{ start, end }` inclusive.
 */
export function parseByteRange(header: string, total: number): ByteRange | 'invalid' | 'unsatisfiable' {
  const m = header.trim().match(/^bytes=(\d*)-(\d*)$/i)
  if (!m) return 'invalid'
  const [, startStr, endStr] = m
  if (startStr === '' && endStr === '') return 'invalid'
  if (total <= 0) return 'unsatisfiable'

  if (startStr === '') {
    const suffix = Number(endStr)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'unsatisfiable'
    return { start: Math.max(0, total - suffix), end: total - 1 }
  }

  const start = Number(startStr)
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return 'unsatisfiable'
  if (endStr === '') return { start, end: total - 1 }

  const rawEnd = Number(endStr)
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) return 'invalid'
  return { start, end: Math.min(rawEnd, total - 1) }
}

function contentTypeFor(pathname: string, assetType: string | null): string {
  if (assetType && (assetType.startsWith('video/') || assetType.startsWith('image/'))) return assetType
  return pathname.toLowerCase().endsWith('.mp4') ? 'video/mp4' : 'image/webp'
}

function baseHeaders(pathname: string, asset: Response): Headers {
  const headers = new Headers()
  headers.set('Content-Type', contentTypeFor(pathname, asset.headers.get('Content-Type')))
  headers.set('Accept-Ranges', 'bytes')
  headers.set('Cache-Control', IMMUTABLE_CACHE)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'no-referrer')
  // Same CSP / HSTS / Permissions-Policy every static route gets from public/_headers.
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
  const etag = asset.headers.get('ETag')
  if (etag) headers.set('ETag', etag)
  return headers
}

function ifRangeAllowsPartial(ifRange: string | null, etag: string | null): boolean {
  if (!ifRange) return true
  const trimmed = ifRange.trim()
  if (!trimmed || !etag) return false
  // Strong ETag comparison per RFC 9110 §13.1.5: weak validators never match If-Range.
  if (trimmed.startsWith('W/') || etag.startsWith('W/')) return false
  return trimmed === etag
}

export async function onRequest({ request, env }: Context): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...NO_STORE, Allow: 'GET, HEAD' } })
  }

  const url = new URL(request.url)
  if (!DEMO_FILE_RE.test(url.pathname)) {
    return new Response(null, { status: 404, headers: NO_STORE })
  }

  if (!env.ASSETS) {
    return new Response(null, { status: 503, headers: NO_STORE })
  }

  // Always fetch the full underlying asset cleanly (without Range) so ASSETS never returns a partial or SPA fallback.
  const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }))
  if (!asset.ok) {
    return new Response(null, { status: asset.status === 404 ? 404 : asset.status, headers: NO_STORE })
  }

  const assetType = asset.headers.get('Content-Type') ?? ''
  // Guard against Cloudflare Pages SPA fallback returning index.html (200 text/html) for missing files.
  if (!assetType.startsWith('video/') && !assetType.startsWith('image/')) {
    return new Response(null, { status: 404, headers: NO_STORE })
  }

  const headers = baseHeaders(url.pathname, asset)
  const rangeHeader = request.headers.get('Range')
  const etag = asset.headers.get('ETag')

  if (!rangeHeader || !ifRangeAllowsPartial(request.headers.get('If-Range'), etag)) {
    const length = asset.headers.get('Content-Length')
    if (length) headers.set('Content-Length', length)
    if (request.method === 'HEAD') {
      await asset.body?.cancel()
      return new Response(null, { status: 200, headers })
    }
    return new Response(asset.body, { status: 200, headers })
  }

  const buf = await asset.arrayBuffer()
  const total = buf.byteLength
  const parsed = parseByteRange(rangeHeader, total)

  if (parsed === 'invalid') {
    headers.set('Content-Length', String(total))
    return new Response(request.method === 'HEAD' ? null : buf, { status: 200, headers })
  }

  if (parsed === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${total}`)
    headers.set('Content-Length', '0')
    return new Response(null, { status: 416, headers })
  }

  const slice = buf.slice(parsed.start, parsed.end + 1)
  headers.set('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`)
  headers.set('Content-Length', String(slice.byteLength))
  return new Response(request.method === 'HEAD' ? null : slice, { status: 206, headers })
}
