// Cloudflare Pages Function: /api/m6/follows
// GET  -> keyset-paginated following / followers / incoming / outgoing / blocked lists
// POST -> directed follow mutations & reason-code account reports with MANDATORY client idemKey

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
  enforceRateLimit,
  errorResponse,
  hashRequestPayload,
  jsonResponse,
  readJsonObject,
  resolveViewer,
  signCursor,
  validateOrigin,
  verifyCursor,
  type M6Context,
} from '../../lib/http.ts'
import {
  isValidUuid,
  RepoError,
  type AccountReportReason,
  type FollowInstruction,
  type FollowScope,
} from '../../lib/repo.ts'
import { parseUsernameSyntax } from '../../lib/usernames.ts'

const MAX_FOLLOW_BODY_BYTES = 2048
const SCOPES = new Set<FollowScope>(['following', 'followers', 'incoming', 'outgoing', 'blocked'])

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const url = new URL(request.url)
    const scope = (url.searchParams.get('scope') ?? 'following') as FollowScope
    if (!SCOPES.has(scope)) throw new RepoError('VALIDATION', 'Unsupported scope.')

    if (scope === 'blocked') {
      const blocked = await repo.listBlocked(viewer)
      return jsonResponse(200, { items: blocked, hasMore: false, cursor: null })
    }

    const beforeParam = url.searchParams.get('before')
    const cursorScope = `follows:${scope}`
    const before = beforeParam ? await verifyCursor(env, cursorScope, viewer, beforeParam) : null
    const page = await repo.listFollows(viewer, scope, before, 30)
    const cursor = page.next ? await signCursor(env, cursorScope, viewer, page.next) : null

    return jsonResponse(200, {
      items: page.items,
      hasMore: page.next !== null,
      cursor,
    })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function onRequestPost({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const body = await readJsonObject(request, MAX_FOLLOW_BODY_BYTES)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const limited = enforceRateLimit(`follows:${viewer.tenantId}:${viewer.userId}`, 30, 60_000)
    if (limited) return limited

    // Mandatory client-supplied idempotency key (no silent random fallback).
    if (typeof body.idemKey !== 'string' || body.idemKey.length < 8 || body.idemKey.length > 128) {
      throw new RepoError('VALIDATION', 'idemKey (8-128 chars) is required.')
    }
    const idemKey = body.idemKey
    const action = body.action

    if (action === 'report') {
      const parsed = parseUsernameSyntax(body.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Valid username is required.')
      const reason = body.reasonCode as AccountReportReason
      const requestHash = await hashRequestPayload('report:account', { username: parsed.lower, reason })
      const receipt = await repo.reportAccount({ ...viewer, key: idemKey, requestHash }, parsed.lower, reason)
      return jsonResponse(receipt.status, { receipt })
    }

    let instruction: FollowInstruction
    let hashPayload: Record<string, unknown>

    if (action === 'follow' || action === 'block') {
      const parsed = parseUsernameSyntax(body.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Valid username is required.')
      instruction = { action, username: parsed.lower }
      hashPayload = { action, username: parsed.lower }
    } else if (action === 'approve' || action === 'decline' || action === 'unfollow' || action === 'removeFollower') {
      if (!isValidUuid(body.edgeId)) throw new RepoError('VALIDATION', 'Valid edgeId is required.')
      instruction = { action, edgeId: body.edgeId }
      hashPayload = { action, edgeId: body.edgeId }
    } else if (action === 'unblock') {
      if (!isValidUuid(body.blockId)) throw new RepoError('VALIDATION', 'Valid blockId is required.')
      instruction = { action: 'unblock', blockId: body.blockId }
      hashPayload = { action: 'unblock', blockId: body.blockId }
    } else {
      throw new RepoError('VALIDATION', 'Unsupported follow action.')
    }

    const requestHash = await hashRequestPayload(`follow:${action}`, hashPayload)
    const receipt = await repo.follow({ ...viewer, key: idemKey, requestHash }, instruction)
    return jsonResponse(receipt.status, { receipt })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response => {
  if (ctx.request.method === 'GET') return onRequestGet(ctx)
  if (ctx.request.method === 'POST') return onRequestPost(ctx)
  return emptyResponse(405, { Allow: 'GET, POST' })
}
