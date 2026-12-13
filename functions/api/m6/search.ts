// Cloudflare Pages Function: GET /api/m6/search?q=<handle>
// Authenticated-only @username search (Decision 2.A):
// - Public accounts match by prefix (>= 3 chars, covering index users_search, LIMIT 10)
// - Private accounts appear ONLY on exact full handle match as a strict minimal stub (zero displayName/founding/stats)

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
} from '../../lib/http.ts'

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const limited = enforceRateLimit(`search:${viewer.tenantId}:${viewer.userId}`, 30, 60_000)
    if (limited) return limited

    const q = new URL(request.url).searchParams.get('q') ?? ''
    const results = await repo.searchUsers(viewer, q)
    return jsonResponse(200, { results })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response =>
  ctx.request.method === 'GET' ? onRequestGet(ctx) : emptyResponse(405, { Allow: 'GET' })
