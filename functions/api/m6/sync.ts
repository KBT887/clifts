// Cloudflare Pages Function: /api/m6/sync
// POST -> batch push of up to 50 idempotent workout mutations (requires explicit cloud sync opt-in)
// GET  -> incremental cursor-based pull of the viewer's own workouts + tombstones (HMAC-signed cursor)

import {
  authenticateRequest,
  createRepository,
  emptyResponse,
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
import { isValidUuid, RepoError } from '../../lib/repo.ts'

const MAX_SYNC_BODY_BYTES = 1_500_000
const MAX_BATCH_ITEMS = 50
const CURSOR_SCOPE = 'sync'

export async function onRequestGet({ request, env }: M6Context): Promise<Response> {
  const originErr = validateOrigin(request, env, false)
  if (originErr) return originErr
  try {
    const identity = await authenticateRequest(request, env)
    const repo = createRepository(env)
    const { viewer } = await resolveViewer(repo, env, identity)

    const url = new URL(request.url)
    const afterParam = url.searchParams.get('after')
    const limitParam = url.searchParams.get('limit')
    const limit = limitParam ? Number(limitParam) : 50
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RepoError('VALIDATION', 'limit must be an integer between 1 and 100.')
    }

    const after = afterParam ? await verifyCursor(env, CURSOR_SCOPE, viewer, afterParam) : null
    const page = await repo.changes(viewer, after, limit)

    const last = page.items[page.items.length - 1]
    const cursor = last ? await signCursor(env, CURSOR_SCOPE, viewer, { timeMs: last.updatedAt, id: last.id }) : afterParam

    return jsonResponse(200, {
      items: page.items,
      hasMore: page.next !== null,
      cursor: cursor ?? null,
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
    const body = await readJsonObject(request, MAX_SYNC_BODY_BYTES)
    const repo = createRepository(env)
    const { viewer, profile } = await resolveViewer(repo, env, identity)
    if (profile.cloudSyncOptInAt === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }

    const rawChanges = body.changes
    if (!Array.isArray(rawChanges) || rawChanges.length === 0 || rawChanges.length > MAX_BATCH_ITEMS) {
      throw new RepoError('VALIDATION', `changes must be an array of 1 to ${MAX_BATCH_ITEMS} items.`)
    }

    const results: Array<
      | { id: string; status: 200 | 201 | 202 | 204; replayed: boolean }
      | { id: string; status: 400 | 404 | 409; error: string; code: string; replayed: false }
    > = []

    for (const raw of rawChanges) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new RepoError('VALIDATION', 'Each change must be an object.')
      }
      const item = raw as Record<string, unknown>
      if (!isValidUuid(item.id)) throw new RepoError('VALIDATION', 'Each workout change needs a valid UUID id.')
      if (typeof item.idemKey !== 'string' || item.idemKey.length < 8 || item.idemKey.length > 128) {
        throw new RepoError('VALIDATION', 'Each change needs an idemKey (8-128 chars).')
      }
      if (!Number.isInteger(item.revision) || (item.revision as number) < 1) {
        throw new RepoError('VALIDATION', 'revision must be a positive integer.')
      }
      if (typeof item.finishedAt !== 'number' || !Number.isFinite(item.finishedAt) || item.finishedAt <= 0) {
        throw new RepoError('VALIDATION', 'finishedAt must be a positive epoch timestamp.')
      }
      const deleted = item.deleted === true
      const privateJson =
        deleted || item.privateJson === null || item.privateJson === undefined
          ? null
          : typeof item.privateJson === 'string'
            ? item.privateJson
            : null
      if (!deleted && item.privateJson !== null && item.privateJson !== undefined && typeof item.privateJson !== 'string') {
        throw new RepoError('VALIDATION', 'privateJson must be a string or null.')
      }

      const payload = {
        id: item.id,
        revision: item.revision as number,
        finishedAt: Math.trunc(item.finishedAt),
        privateJson,
        deleted,
      }
      const requestHash = await hashRequestPayload('sync', payload)

      try {
        const receipt = await repo.sync({ ...viewer, key: item.idemKey, requestHash }, payload)
        results.push(receipt)
      } catch (err) {
        if (err instanceof RepoError && (err.status === 400 || err.status === 404 || err.status === 409)) {
          results.push({
            id: item.id,
            status: err.status as 400 | 404 | 409,
            error: err.message,
            code: err.code,
            replayed: false,
          })
          continue
        }
        throw err
      }
    }

    return jsonResponse(200, { results })
  } catch (err) {
    return errorResponse(err)
  }
}

export const onRequest = (ctx: M6Context): Promise<Response> | Response => {
  if (ctx.request.method === 'GET') return onRequestGet(ctx)
  if (ctx.request.method === 'POST') return onRequestPost(ctx)
  return emptyResponse(405, { Allow: 'GET, POST' })
}
