// Cloudflare Pages Function: POST /api/m6/invites
// Generates a 7-day expiring friend invite code; only the salted SHA-256 hash is stored in D1.

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
  errorResponse,
  generateInviteCode,
  hashInviteCode,
  jsonResponse,
  readJsonObject,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../lib/http.ts'
import { RepoError } from '../../lib/repo.ts'

const MAX_INVITE_BODY_BYTES = 1024
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export async function onRequestPost({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    let maxUses = 5
    if (request.headers.get('Content-Type')) {
      const body = await readJsonObject(request, MAX_INVITE_BODY_BYTES)
      if (body.maxUses !== undefined) {
        if (!Number.isInteger(body.maxUses) || (body.maxUses as number) < 1 || (body.maxUses as number) > 20) {
          throw new RepoError('VALIDATION', 'maxUses must be an integer between 1 and 20.')
        }
        maxUses = body.maxUses as number
      }
    }

    const code = generateInviteCode()
    const codeHash = await hashInviteCode(code, env)
    const expiresAt = Date.now() + INVITE_TTL_MS
    const created = await repo.createInvite(viewer, {
      id: crypto.randomUUID(),
      codeHash,
      expiresAt,
      maxUses,
    })

    return jsonResponse(201, {
      id: created.id,
      code,
      expiresAt: created.expiresAt,
      usesLeft: created.usesLeft,
    })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response =>
  ctx.request.method === 'POST' ? onRequestPost(ctx) : emptyResponse(405, { Allow: 'POST' })
