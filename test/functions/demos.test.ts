import { describe, expect, it } from 'vitest'
import { onRequest, parseByteRange, type DemoEnv } from '../../functions/demos/[file]'

const SAMPLE_BYTES = Uint8Array.from({ length: 1000 }, (_, i) => i % 251)
const SAMPLE_ETAG = '"ae06f66d818ec0faa661b600a3699ff2"'

function makeEnv(opts: { status?: number; contentType?: string; body?: Uint8Array<ArrayBuffer>; etag?: string } = {}): DemoEnv {
  const { status = 200, contentType = 'video/mp4', body = SAMPLE_BYTES, etag = SAMPLE_ETAG } = opts
  return {
    ASSETS: {
      fetch: async () => {
        const headers = new Headers({
          'Content-Type': contentType,
          'Content-Length': String(body.byteLength),
        })
        if (etag) headers.set('ETag', etag)
        return new Response(status === 200 ? body : null, { status, headers })
      },
    },
  }
}

function makeReq(
  pathname = '/demos/barbell_bench_press.245edd94.mp4',
  init: { method?: string; headers?: Record<string, string> } = {},
) {
  return new Request(`https://staging.clifts.pages.dev${pathname}`, {
    method: init.method ?? 'GET',
    headers: init.headers,
  })
}

describe('parseByteRange', () => {
  it('parses Safari 2-byte probe, explicit ranges, open-ended ranges, and suffix ranges', () => {
    expect(parseByteRange('bytes=0-1', 1000)).toEqual({ start: 0, end: 1 })
    expect(parseByteRange('bytes=0-9999', 1000)).toEqual({ start: 0, end: 999 })
    expect(parseByteRange('bytes=500-', 1000)).toEqual({ start: 500, end: 999 })
    expect(parseByteRange('bytes=-16', 1000)).toEqual({ start: 984, end: 999 })
    expect(parseByteRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 })
  })

  it('flags out-of-bounds as unsatisfiable and malformed/multi-range as invalid', () => {
    expect(parseByteRange('bytes=1000-1005', 1000)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=-0', 1000)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=0-1', 0)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=0-1, 4-5', 1000)).toBe('invalid')
    expect(parseByteRange('bytes=50-10', 1000)).toBe('invalid')
    expect(parseByteRange('items=0-1', 1000)).toBe('invalid')
  })
})

describe('GET/HEAD /demos/:file', () => {
  it('serves 206 Partial Content for iOS Safari bytes=0-1 probe with exact bytes and headers', async () => {
    const res = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { headers: { Range: 'bytes=0-1' } }),
      env: makeEnv(),
    })
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Range')).toBe('bytes 0-1/1000')
    expect(res.headers.get('Content-Length')).toBe('2')
    expect(res.headers.get('Accept-Ranges')).toBe('bytes')
    expect(res.headers.get('Content-Type')).toBe('video/mp4')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(SAMPLE_BYTES.slice(0, 2))
  })

  it('serves 206 Partial Content for mid-file and suffix ranges', async () => {
    const mid = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { headers: { Range: 'bytes=100-199' } }),
      env: makeEnv(),
    })
    expect(mid.status).toBe(206)
    expect(mid.headers.get('Content-Range')).toBe('bytes 100-199/1000')
    expect(new Uint8Array(await mid.arrayBuffer())).toEqual(SAMPLE_BYTES.slice(100, 200))

    const tail = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { headers: { Range: 'bytes=-25' } }),
      env: makeEnv(),
    })
    expect(tail.status).toBe(206)
    expect(tail.headers.get('Content-Range')).toBe('bytes 975-999/1000')
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(SAMPLE_BYTES.slice(975))
  })

  it('serves full 200 OK with Accept-Ranges and immutable caching when no Range header is sent', async () => {
    const res = await onRequest({ request: makeReq(), env: makeEnv() })
    expect(res.status).toBe(200)
    expect(res.headers.get('Accept-Ranges')).toBe('bytes')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    // Function responses bypass public/_headers, so the security headers must be attached here.
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=')
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(SAMPLE_BYTES)
  })

  it('supports HEAD requests with empty body and accurate Content-Length', async () => {
    const headFull = await onRequest({ request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { method: 'HEAD' }), env: makeEnv() })
    expect(headFull.status).toBe(200)
    expect(headFull.headers.get('Content-Length')).toBe('1000')
    expect(headFull.headers.get('Accept-Ranges')).toBe('bytes')
    expect((await headFull.arrayBuffer()).byteLength).toBe(0)

    const headRange = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { method: 'HEAD', headers: { Range: 'bytes=0-1' } }),
      env: makeEnv(),
    })
    expect(headRange.status).toBe(206)
    expect(headRange.headers.get('Content-Range')).toBe('bytes 0-1/1000')
    expect(headRange.headers.get('Content-Length')).toBe('2')
    expect((await headRange.arrayBuffer()).byteLength).toBe(0)
  })

  it('returns 416 Range Not Satisfiable for out-of-bounds ranges', async () => {
    const res = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { headers: { Range: 'bytes=2000-2500' } }),
      env: makeEnv(),
    })
    expect(res.status).toBe(416)
    expect(res.headers.get('Content-Range')).toBe('bytes */1000')
  })

  it('respects If-Range ETag validation (206 on match, 200 on mismatch)', async () => {
    const match = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', {
        headers: { Range: 'bytes=0-9', 'If-Range': SAMPLE_ETAG },
      }),
      env: makeEnv(),
    })
    expect(match.status).toBe(206)

    const mismatch = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', {
        headers: { Range: 'bytes=0-9', 'If-Range': '"different"' },
      }),
      env: makeEnv(),
    })
    expect(mismatch.status).toBe(200)
    expect((await mismatch.arrayBuffer()).byteLength).toBe(1000)
  })

  it('falls back to 200 OK on multi-range or invalid Range syntax', async () => {
    const res = await onRequest({
      request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { headers: { Range: 'bytes=0-1, 4-5' } }),
      env: makeEnv(),
    })
    expect(res.status).toBe(200)
    expect((await res.arrayBuffer()).byteLength).toBe(1000)
  })

  it('rejects non-GET/HEAD with 405 and SPA HTML fallbacks or invalid filenames with 404', async () => {
    const post = await onRequest({ request: makeReq('/demos/barbell_bench_press.245edd94.mp4', { method: 'POST' }), env: makeEnv() })
    expect(post.status).toBe(405)
    expect(post.headers.get('Allow')).toBe('GET, HEAD')

    const badName = await onRequest({ request: makeReq('/demos/not-hashed.txt'), env: makeEnv() })
    expect(badName.status).toBe(404)

    const htmlFallback = await onRequest({
      request: makeReq('/demos/missing_lift.12345678.mp4'),
      env: makeEnv({ contentType: 'text/html; charset=utf-8' }),
    })
    expect(htmlFallback.status).toBe(404)
  })
})
