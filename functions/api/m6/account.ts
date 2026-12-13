// Cloudflare Pages Function: /api/m6/account
// GET    -> fetch owner profile, OR `?checkUsername=<handle>` availability check (authenticated)
// POST   -> idempotently enroll verified identity with required @username + Private (default) / Public + Founding #1-#10,000
// PATCH  -> field-specific atomic updates (displayName, username rename, visibility with audience_epoch, showWeightsPublic, cloudSyncOptIn, schedule)
// DELETE -> full D1 erasure + 90-day hashed handle quarantine + deletion ledger + Clerk Backend API deletion hook

import {
  authenticateRequest,
  createRepository,
  deleteClerkUserIfConfigured,
  emptyResponse,
  enforceRateLimit,
  errorResponse,
  hashIdentitySubject,
  hashUsernameForReservation,
  jsonResponse,
  readJsonObject,
  resolveTenantId,
  resolveViewer,
  validateOrigin,
  type M6Context,
} from '../../lib/http.ts'
import { RepoError, type AccountProfilePatch, type Visibility } from '../../lib/repo.ts'
import { parseUsernameSyntax } from '../../lib/usernames.ts'

const MAX_ACCOUNT_BODY_BYTES = 4096

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const tenantId = resolveTenantId(env)

    const url = new URL(request.url)
    const checkHandle = url.searchParams.get('checkUsername')
    if (checkHandle !== null) {
      const limited = enforceRateLimit(`check:${tenantId}:${identity.subject}`, 20, 60_000)
      if (limited) return limited
      const parsed = parseUsernameSyntax(checkHandle)
      if (!parsed) return jsonResponse(200, { available: false, reason: 'invalid' })
      const hash = await hashUsernameForReservation(tenantId, parsed.lower, env)
      const available = await repo.checkUsernameAvailable(tenantId, parsed.lower, hash)
      return jsonResponse(200, { available, normalized: parsed.username })
    }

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

    const existing = await repo.findUserByIdentity(tenantId, identity.issuer, identity.subject)
    if (existing) {
      return jsonResponse(200, { profile: existing, created: false })
    }

    const parsedHandle = parseUsernameSyntax(body.username)
    if (!parsedHandle) {
      throw new RepoError('VALIDATION', 'Choose a username (3–20 letters, numbers, or underscores starting with a letter).')
    }
    const displayName = typeof body.displayName === 'string' ? body.displayName : ''
    const visibility: Visibility = body.visibility === 'public' ? 'public' : 'private'
    if (body.visibility !== undefined && body.visibility !== 'private' && body.visibility !== 'public') {
      throw new RepoError('VALIDATION', 'visibility must be private or public.')
    }
    if (body.cloudSyncOptIn !== undefined && typeof body.cloudSyncOptIn !== 'boolean') {
      throw new RepoError('VALIDATION', 'cloudSyncOptIn must be a boolean.')
    }
    if (body.profileSharingOptIn !== undefined && typeof body.profileSharingOptIn !== 'boolean') {
      throw new RepoError('VALIDATION', 'profileSharingOptIn must be a boolean.')
    }
    if (body.showWeightsPublic !== undefined && typeof body.showWeightsPublic !== 'boolean') {
      throw new RepoError('VALIDATION', 'showWeightsPublic must be a boolean.')
    }
    if (body.plannedDaysPerWeek !== undefined && !Number.isInteger(body.plannedDaysPerWeek)) {
      throw new RepoError('VALIDATION', 'plannedDaysPerWeek must be an integer.')
    }
    if (body.tzOffsetMin !== undefined && !Number.isInteger(body.tzOffsetMin)) {
      throw new RepoError('VALIDATION', 'tzOffsetMin must be an integer.')
    }

    const usernameHash = await hashUsernameForReservation(tenantId, parsedHandle.lower, env)
    const profile = await repo.enroll(tenantId, identity.issuer, identity.subject, {
      username: parsedHandle.username,
      usernameHash,
      displayName,
      visibility,
      cloudSyncOptIn: body.cloudSyncOptIn === true,
      profileSharingOptIn: body.profileSharingOptIn === true || body.cloudSyncOptIn === true,
      showWeightsPublic: body.showWeightsPublic === true,
      plannedDaysPerWeek: body.plannedDaysPerWeek as number | undefined,
      tzOffsetMin: body.tzOffsetMin as number | undefined,
    })

    return jsonResponse(201, { profile, created: true })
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
    const { viewer, profile: current } = await resolveViewer(repo, env, identity)

    const patch: AccountProfilePatch = {}
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string') throw new RepoError('VALIDATION', 'displayName must be a string.')
      patch.displayName = body.displayName
    }
    if (body.visibility !== undefined) {
      if (body.visibility !== 'private' && body.visibility !== 'public') {
        throw new RepoError('VALIDATION', 'visibility must be private or public.')
      }
      patch.visibility = body.visibility
    }
    if (body.showWeightsPublic !== undefined) {
      if (typeof body.showWeightsPublic !== 'boolean') throw new RepoError('VALIDATION', 'showWeightsPublic must be a boolean.')
      patch.showWeightsPublic = body.showWeightsPublic
    }
    if (body.cloudSyncOptIn !== undefined) {
      if (typeof body.cloudSyncOptIn !== 'boolean') throw new RepoError('VALIDATION', 'cloudSyncOptIn must be a boolean.')
      patch.cloudSyncOptIn = body.cloudSyncOptIn
    }
    if (body.profileSharingOptIn !== undefined) {
      if (typeof body.profileSharingOptIn !== 'boolean') throw new RepoError('VALIDATION', 'profileSharingOptIn must be a boolean.')
      patch.profileSharingOptIn = body.profileSharingOptIn
    }
    if (body.plannedDaysPerWeek !== undefined) {
      if (!Number.isInteger(body.plannedDaysPerWeek)) throw new RepoError('VALIDATION', 'plannedDaysPerWeek must be an integer.')
      patch.plannedDaysPerWeek = body.plannedDaysPerWeek as number
    }
    if (body.tzOffsetMin !== undefined) {
      if (!Number.isInteger(body.tzOffsetMin)) throw new RepoError('VALIDATION', 'tzOffsetMin must be an integer.')
      patch.tzOffsetMin = body.tzOffsetMin as number
    }
    if (body.expectedPrivacyVersion !== undefined) {
      if (!Number.isInteger(body.expectedPrivacyVersion) || (body.expectedPrivacyVersion as number) < 1) {
        throw new RepoError('VALIDATION', 'expectedPrivacyVersion must be a positive integer.')
      }
      patch.expectedPrivacyVersion = body.expectedPrivacyVersion as number
    }
    if (body.username !== undefined) {
      const parsed = parseUsernameSyntax(body.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Username must be 3 to 20 letters, numbers, or underscores starting with a letter.')
      patch.username = parsed.username
      patch.newUsernameHash = await hashUsernameForReservation(viewer.tenantId, parsed.lower, env)
      patch.oldUsernameHash = await hashUsernameForReservation(viewer.tenantId, current.username.toLowerCase(), env)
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

    const [subjectHash, usernameHash] = await Promise.all([
      hashIdentitySubject(tenantId, identity.issuer, identity.subject, env),
      hashUsernameForReservation(tenantId, profile.username.toLowerCase(), env),
    ])
    const erased = await repo.deleteAccount({ tenantId, userId: profile.userId }, subjectHash, usernameHash)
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
