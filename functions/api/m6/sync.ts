// Cloudflare Pages Function: /api/m6/sync
// POST -> batch push of up to 50 discriminated idempotent workout & routine projection mutations
// GET  -> incremental cursor-based pull of the viewer's own workouts + tombstones (HMAC-signed cursor, 410 on expiry)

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
import { isValidUuid, RepoError, type RoutineSyncInput, type WorkoutSummaryInput, type WorkoutSyncInput } from '../../lib/repo.ts'

const MAX_SYNC_BODY_BYTES = 1_500_000
const MAX_BATCH_ITEMS = 50
const CURSOR_SCOPE = 'sync'

type ParsedChange =
  | { kind: 'workout'; idemKey: string; payload: WorkoutSyncInput }
  | { kind: 'routine'; idemKey: string; payload: RoutineSyncInput }

function parseSummaryField(raw: unknown): WorkoutSummaryInput | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new RepoError('VALIDATION', 'summary must be an object or null.')
  const s = raw as Record<string, unknown>
  if (typeof s.dayIso !== 'string' || typeof s.routineName !== 'string') {
    throw new RepoError('VALIDATION', 'summary requires dayIso and routineName.')
  }
  return {
    dayIso: s.dayIso,
    routineName: s.routineName,
    durationMin: typeof s.durationMin === 'number' ? s.durationMin : 0,
    setsCount: typeof s.setsCount === 'number' ? s.setsCount : 0,
    prCount: typeof s.prCount === 'number' ? s.prCount : 0,
    exercises: Array.isArray(s.exercises) ? (s.exercises as WorkoutSummaryInput['exercises']) : [],
    weightsKg: Array.isArray(s.weightsKg) ? (s.weightsKg as number[]) : null,
  }
}

function validateChanges(rawChanges: unknown): ParsedChange[] {
  if (!Array.isArray(rawChanges) || rawChanges.length === 0 || rawChanges.length > MAX_BATCH_ITEMS) {
    throw new RepoError('VALIDATION', `changes must be an array of 1 to ${MAX_BATCH_ITEMS} items.`)
  }
  const out: ParsedChange[] = []
  for (const raw of rawChanges) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new RepoError('VALIDATION', 'Each change must be an object.')
    }
    const item = raw as Record<string, unknown>
    const kind = item.kind === 'routine' ? 'routine' : 'workout'
    if (!isValidUuid(item.id)) throw new RepoError('VALIDATION', 'Each change needs a valid UUID id.')
    if (typeof item.idemKey !== 'string' || item.idemKey.length < 8 || item.idemKey.length > 128) {
      throw new RepoError('VALIDATION', 'Each change needs an idemKey (8-128 chars).')
    }
    if (!Number.isInteger(item.revision) || (item.revision as number) < 1) {
      throw new RepoError('VALIDATION', 'revision must be a positive integer.')
    }

    if (kind === 'routine') {
      const deleted = item.deleted === true
      const name = typeof item.name === 'string' ? item.name : deleted ? 'Routine' : ''
      if (!deleted && !name.trim()) throw new RepoError('VALIDATION', 'Routine change requires a name.')
      if (!deleted && !Array.isArray(item.slots)) throw new RepoError('VALIDATION', 'Routine change requires slots array.')
      out.push({
        kind: 'routine',
        idemKey: item.idemKey,
        payload: {
          id: item.id,
          revision: item.revision as number,
          name,
          slots: deleted ? [] : (item.slots as RoutineSyncInput['slots']),
          deleted,
        },
      })
      continue
    }

    if (typeof item.finishedAt !== 'number' || !Number.isFinite(item.finishedAt) || item.finishedAt <= 0) {
      throw new RepoError('VALIDATION', 'finishedAt must be a positive epoch timestamp.')
    }
    const deleted = item.deleted === true
    if (!deleted && item.privateJson !== null && item.privateJson !== undefined && typeof item.privateJson !== 'string') {
      throw new RepoError('VALIDATION', 'privateJson must be a string or null.')
    }
    out.push({
      kind: 'workout',
      idemKey: item.idemKey,
      payload: {
        id: item.id,
        revision: item.revision as number,
        finishedAt: Math.trunc(item.finishedAt),
        privateJson: deleted ? null : ((item.privateJson as string | null | undefined) ?? null),
        summary: deleted ? null : parseSummaryField(item.summary),
        deleted,
      },
    })
  }
  return out
}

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

    // Validate the complete batch shape before committing the first mutation.
    const parsed = validateChanges(body.changes)

    const results: Array<
      | { id: string; kind: 'workout' | 'routine'; status: 200 | 201 | 202 | 204; replayed: boolean }
      | { id: string; kind: 'workout' | 'routine'; status: 400 | 404 | 409; error: string; code: string; replayed: false }
    > = []

    for (const item of parsed) {
      const requestHash = await hashRequestPayload(`sync:${item.kind}`, item.payload)
      try {
        const receipt =
          item.kind === 'routine'
            ? await repo.syncRoutine({ ...viewer, key: item.idemKey, requestHash }, item.payload)
            : await repo.sync({ ...viewer, key: item.idemKey, requestHash }, item.payload)
        results.push({ ...receipt, kind: item.kind })
      } catch (err) {
        if (err instanceof RepoError && (err.status === 400 || err.status === 404 || err.status === 409)) {
          results.push({
            id: item.payload.id,
            kind: item.kind,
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
