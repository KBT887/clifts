// Cloudflare Pages Function: /api/m6/friends
// GET  -> list mutually accepted friends, pending incoming/outgoing requests, and blocked users
// POST -> idempotent friendship transitions (redeem | accept | remove | block | unblock)

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
  errorResponse,
  hashInviteCode,
  hashRequestPayload,
  jsonResponse,
  normalizeInviteCode,
  readJsonObject,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../lib/http.ts'
import { isValidUuid, RepoError, type FriendshipInstruction } from '../../lib/repo.ts'

const MAX_FRIENDS_BODY_BYTES = 2048

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)
    const data = await repo.listFriends(viewer)
    return jsonResponse(200, data)
  } catch (err) {
    return errorResponse(err)
  }
}

export async function onRequestPost({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const body = await readJsonObject(request, MAX_FRIENDS_BODY_BYTES)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const action = body.action
    const idemKey = typeof body.idemKey === 'string' && body.idemKey.length >= 8 && body.idemKey.length <= 128
      ? body.idemKey
      : crypto.randomUUID()

    let instruction: FriendshipInstruction
    let hashPayload: Record<string, unknown>

    if (action === 'redeem') {
      const code = normalizeInviteCode(body.code)
      if (!code) throw new RepoError('VALIDATION', 'Enter a valid invite code (for example CL-XXXX-XXXX).')
      const codeHash = await hashInviteCode(code, env)
      instruction = { action: 'redeem', codeHash }
      hashPayload = { action, codeHash }
    } else if (action === 'accept' || action === 'remove' || action === 'block' || action === 'unblock') {
      if (!isValidUuid(body.otherId)) throw new RepoError('VALIDATION', 'Invalid friend identifier.')
      instruction = { action, otherId: body.otherId }
      hashPayload = { action, otherId: body.otherId }
    } else {
      throw new RepoError('VALIDATION', 'Unsupported friend action.')
    }

    const requestHash = await hashRequestPayload(`friend:${action}`, hashPayload)
    const receipt = await repo.friendship({ ...viewer, key: idemKey, requestHash }, instruction)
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
