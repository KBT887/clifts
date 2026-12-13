// Cloudflare Pages Function: GET /api/m6/rankings
// Server-computed consistency rankings (streaks, workouts completed, plan adherence)
// strictly scoped to self + actively followed, unblocked accounts. Zero lift weights ever exposed.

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
    const rankings = await repo.rankings(viewer)
    return jsonResponse(200, rankings)
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response =>
  ctx.request.method === 'GET' ? onRequestGet(ctx) : emptyResponse(405, { Allow: 'GET' })
