// Cloudflare Pages Function: GET /api/m6/profiles/:username
// Authenticated-only profile view. Returns full allowlisted projection for Public / approved Private / self,
// strict minimal locked stub for unauthorized Private, or concealed 404 for missing/deleted/blocked accounts.

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
  enforceRateLimit,
  errorResponse,
  jsonResponse,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../../lib/http.ts'

function extractUsernameParam(ctx: M6Context): string {
  const raw = ctx.params?.username
  if (typeof raw === 'string' && raw) return decodeURIComponent(raw)
  const parts = new URL(ctx.request.url).pathname.split('/').filter(Boolean)
  const last = parts[parts.length - 1] ?? ''
  return decodeURIComponent(last)
}

export async function onRequestGet(ctx: M6Context): Promise<Response> {
  const originErr = validateOrigin(ctx.request, ctx.env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(ctx.request, ctx.env)
    const repo = createRepository(ctx.env)
    const { viewer } = await resolveViewer(repo, ctx.env, identity)

    const limited = enforceRateLimit(`profile:${viewer.tenantId}:${viewer.userId}`, 60, 60_000)
    if (limited) return limited

    const username = extractUsernameParam(ctx)
    const previewAsOther = new URL(ctx.request.url).searchParams.get('preview') === 'other'
    const profile = await repo.viewProfile(viewer, username, previewAsOther)
    if (!profile) return jsonResponse(404, { error: 'Account not found.', code: 'NOT_FOUND' })
    return jsonResponse(200, { profile })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response =>
  ctx.request.method === 'GET' ? onRequestGet(ctx) : emptyResponse(405, { Allow: 'GET' })
