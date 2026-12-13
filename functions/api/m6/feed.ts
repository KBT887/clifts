// Cloudflare Pages Function: GET /api/m6/feed
// M6a Tab 4 Feed > Crew text-only activity stream (allowlisted workout summaries from self + followed accounts).
// Zero photos and zero free-text comments (those remain locked for M6b after lawyer review).

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
  errorResponse,
  jsonResponse,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../lib/http.ts'

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)
    const items = await repo.crewActivity(viewer, 20)
    return jsonResponse(200, { items })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response =>
  ctx.request.method === 'GET' ? onRequestGet(ctx) : emptyResponse(405, { Allow: 'GET' })
