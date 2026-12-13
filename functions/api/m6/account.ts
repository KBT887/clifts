// Cloudflare Pages Function: /api/m6/account
// GET    -> fetch enrolled account profile (404 if not yet enrolled)
// POST   -> idempotently enroll verified identity & allocate serialized Founding #1-#10,000 member number
// PATCH  -> update displayName, cloudSyncOptIn, plannedDaysPerWeek, tzOffsetMin
// DELETE -> full erasure of D1 rows + deletion ledger + Clerk Backend API deletion hook

import {
  authenticateRequest,
  createRepository,
  deleteClerkUserIfConfigured,
  emptyResponse,
  errorResponse,
  hashIdentitySubject,
  jsonResponse,
  readJsonObject,
  resolveTenantId,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../lib/http.ts'
import { RepoError, type AccountProfilePatch } from '../../lib/repo.ts'

const MAX_ACCOUNT_BODY_BYTES = 4096

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const tenantId = resolveTenantId(env)
    const profile = await repo.findUserByIdentity(tenantId, identity.issuer, identity.subject)
    if (!profile) return jsonResponse(404, { error: 'Account not enrolled.', code: 'NOT_FOUND' })
    return jsonResponse(200, { profile })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function onRequestPost({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const body = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES)
    const repo = createRepository(env)
    const tenantId = resolveTenantId(env)

    const displayName = typeof body.displayName === 'string' ? body.displayName : ''
    if (body.cloudSyncOptIn !== undefined && typeof body.cloudSyncOptIn !== 'boolean') {
      throw new RepoError('VALIDATION', 'cloudSyncOptIn must be a boolean.')
    }
    if (body.plannedDaysPerWeek !== undefined && !Number.isInteger(body.plannedDaysPerWeek)) {
      throw new RepoError('VALIDATION', 'plannedDaysPerWeek must be an integer.')
    }
    if (body.tzOffsetMin !== undefined && !Number.isInteger(body.tzOffsetMin)) {
      throw new RepoError('VALIDATION', 'tzOffsetMin must be an integer.')
    }

    const existing = await repo.findUserByIdentity(tenantId, identity.issuer, identity.subject)
    const profile = await repo.enroll(tenantId, identity.issuer, identity.subject, displayName, {
      cloudSyncOptIn: body.cloudSyncOptIn === true,
      plannedDaysPerWeek: body.plannedDaysPerWeek as number | undefined,
      tzOffsetMin: body.tzOffsetMin as number | undefined,
    })

    return jsonResponse(existing ? 200 : 201, { profile, created: !existing })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function onRequestPatch({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const body = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const patch: AccountProfilePatch = {}
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string') throw new RepoError('VALIDATION', 'displayName must be a string.')
      patch.displayName = body.displayName
    }
    if (body.cloudSyncOptIn !== undefined) {
      if (typeof body.cloudSyncOptIn !== 'boolean') throw new RepoError('VALIDATION', 'cloudSyncOptIn must be a boolean.')
      patch.cloudSyncOptIn = body.cloudSyncOptIn
    }
    if (body.plannedDaysPerWeek !== undefined) {
      if (!Number.isInteger(body.plannedDaysPerWeek)) throw new RepoError('VALIDATION', 'plannedDaysPerWeek must be an integer.')
      patch.plannedDaysPerWeek = body.plannedDaysPerWeek as number
    }
    if (body.tzOffsetMin !== undefined) {
      if (!Number.isInteger(body.tzOffsetMin)) throw new RepoError('VALIDATION', 'tzOffsetMin must be an integer.')
      patch.tzOffsetMin = body.tzOffsetMin as number
    }

    const profile = await repo.updateProfile(viewer, patch)
    return jsonResponse(200, { profile })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function onRequestDelete({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, true)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const tenantId = resolveTenantId(env)
    const profile = await repo.findUserByIdentity(tenantId, identity.issuer, identity.subject)
    if (!profile) return jsonResponse(404, { error: 'Account not found.', code: 'NOT_FOUND' })

    const subjectHash = await hashIdentitySubject(tenantId, identity.issuer, identity.subject, env)
    const erased = await repo.deleteAccount({ tenantId, userId: profile.userId }, subjectHash)
    const clerk = await deleteClerkUserIfConfigured(identity.subject, env)

    return jsonResponse(200, {
      deleted: erased.deleted,
      memberNumber: erased.memberNumber,
      clerkDeleted: clerk.attempted ? clerk.ok : null,
    })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response => {
  switch (ctx.request.method) {
    case 'GET':
      return onRequestGet(ctx)
    case 'POST':
      return onRequestPost(ctx)
    case 'PATCH':
      return onRequestPatch(ctx)
    case 'DELETE':
      return onRequestDelete(ctx)
    default:
      return emptyResponse(405, { Allow: 'GET, POST, PATCH, DELETE' })
  }
}
