// Authenticated HTTP client for /api/m6/* Cloudflare Pages Functions.
// Never sends credentials to third-party origins; retries once with a refreshed token on 401.

import { getAuthToken } from './auth'
import type {
  AccountProfile,
  ConsistencyRankings,
  CreatedInvite,
  FriendList,
  RemoteWorkout,
  SyncBatchItemResult,
} from './types'

export class CloudApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly retryAfterSec: number | null

  constructor(status: number, message: string, code?: string, retryAfterSec: number | null = null) {
    super(message)
    this.name = 'CloudApiError'
    this.status = status
    this.code = code
    this.retryAfterSec = retryAfterSec
  }
}

const REQUEST_TIMEOUT_MS = 12_000

function parseRetryAfter(res: Response): number | null {
  const raw = res.headers.get('Retry-After')
  if (!raw) return null
  const secs = Number(raw)
  return Number.isFinite(secs) && secs > 0 ? Math.ceil(secs) : null
}

async function authedFetch<T>(
  path: string,
  init: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown },
  allowRefresh = true,
): Promise<T> {
  const token = await getAuthToken(!allowRefresh)
  if (!token) throw new CloudApiError(401, 'Sign in to sync your workouts.')

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  }
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(path, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new CloudApiError(0, 'Could not reach C\' Lifts sync. Your workouts stay safe on this device.')
  }

  if (res.status === 401 && allowRefresh) {
    return authedFetch<T>(path, init, false)
  }

  const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok) {
    const msg =
      typeof parsed?.error === 'string'
        ? parsed.error
        : res.status === 429
          ? 'Sync is busy right now. Try again shortly.'
          : res.status >= 500
            ? 'Sync service is temporarily unavailable.'
            : 'Request could not be completed.'
    throw new CloudApiError(
      res.status,
      msg,
      typeof parsed?.code === 'string' ? parsed.code : undefined,
      parseRetryAfter(res),
    )
  }

  return parsed as T
}

export async function fetchAccountProfile(): Promise<AccountProfile | null> {
  try {
    const data = await authedFetch<{ profile: AccountProfile }>('/api/m6/account', { method: 'GET' })
    return data.profile
  } catch (err) {
    if (err instanceof CloudApiError && err.status === 404) return null
    throw err
  }
}

export async function enrollAccount(input: {
  displayName: string
  cloudSyncOptIn: boolean
  plannedDaysPerWeek: number
  tzOffsetMin: number
}): Promise<{ profile: AccountProfile; created: boolean }> {
  return authedFetch<{ profile: AccountProfile; created: boolean }>('/api/m6/account', {
    method: 'POST',
    body: input,
  })
}

export async function patchAccountProfile(patch: {
  displayName?: string
  cloudSyncOptIn?: boolean
  plannedDaysPerWeek?: number
  tzOffsetMin?: number
}): Promise<AccountProfile> {
  const data = await authedFetch<{ profile: AccountProfile }>('/api/m6/account', {
    method: 'PATCH',
    body: patch,
  })
  return data.profile
}

export async function deleteCloudAccount(): Promise<{ deleted: boolean; memberNumber: number | null; clerkDeleted: boolean | null }> {
  return authedFetch('/api/m6/account', { method: 'DELETE' })
}

export interface SyncPushChange {
  id: string
  revision: number
  finishedAt: number
  privateJson: string | null
  deleted: boolean
  idemKey: string
}

export async function pushSyncBatch(changes: SyncPushChange[]): Promise<{ results: SyncBatchItemResult[] }> {
  return authedFetch<{ results: SyncBatchItemResult[] }>('/api/m6/sync', {
    method: 'POST',
    body: { changes },
  })
}

export async function pullSyncChanges(afterCursor: string | null, limit = 50): Promise<{
  items: RemoteWorkout[]
  hasMore: boolean
  cursor: string | null
}> {
  const qs = new URLSearchParams({ limit: String(limit) })
  if (afterCursor) qs.set('after', afterCursor)
  return authedFetch(`/api/m6/sync?${qs.toString()}`, { method: 'GET' })
}

export async function createFriendInvite(maxUses = 5): Promise<CreatedInvite> {
  return authedFetch<CreatedInvite>('/api/m6/invites', {
    method: 'POST',
    body: { maxUses },
  })
}

export async function fetchFriends(): Promise<FriendList> {
  return authedFetch<FriendList>('/api/m6/friends', { method: 'GET' })
}

export async function mutateFriendship(
  payload:
    | { action: 'redeem'; code: string; idemKey?: string }
    | { action: 'accept' | 'remove' | 'block' | 'unblock'; otherId: string; idemKey?: string },
): Promise<{ receipt: { id: string; status: number; replayed: boolean } }> {
  return authedFetch('/api/m6/friends', {
    method: 'POST',
    body: { ...payload, idemKey: payload.idemKey ?? crypto.randomUUID() },
  })
}

export async function fetchConsistencyRankings(): Promise<ConsistencyRankings> {
  return authedFetch<ConsistencyRankings>('/api/m6/rankings', { method: 'GET' })
}
