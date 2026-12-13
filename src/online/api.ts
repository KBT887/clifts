// Authenticated HTTP client for /api/m6/* Cloudflare Pages Functions.
// Never sends credentials to third-party origins; retries once with a refreshed token on 401.

import type { AllowlistedRoutineSlot, AllowlistedWorkoutSummary } from '../db/syncQueue'
import { getAuthToken } from './auth'
import type {
  AccountProfile,
  AccountReportReason,
  BlockedUserItem,
  ConsistencyRankings,
  CrewActivityItem,
  FollowScope,
  FollowSummaryItem,
  ProfileView,
  RemoteWorkout,
  SearchResult,
  SyncBatchItemResult,
  UsernameCheckResult,
  Visibility,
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

function combineSignals(external?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  if (!external) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([external, timeout])
  return external
}

async function authedFetch<T>(
  path: string,
  init: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal },
  allowRefresh = true,
): Promise<T> {
  const token = await getAuthToken(!allowRefresh)
  if (!token) throw new CloudApiError(401, 'Sign in to use C\' Lifts online features.')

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
      signal: combineSignals(init.signal),
    })
  } catch (err) {
    if (init.signal?.aborted) throw err
    throw new CloudApiError(0, 'Could not reach C\' Lifts online. Your workouts stay safe on this device.')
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
          ? 'Too many requests right now. Try again shortly.'
          : res.status >= 500
            ? 'Online service is temporarily unavailable.'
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

export async function checkUsernameAvailable(username: string, signal?: AbortSignal): Promise<UsernameCheckResult> {
  const qs = new URLSearchParams({ checkUsername: username })
  return authedFetch<UsernameCheckResult>(`/api/m6/account?${qs.toString()}`, { method: 'GET', signal })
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
  username: string
  displayName: string
  visibility: Visibility
  cloudSyncOptIn: boolean
  profileSharingOptIn?: boolean
  showWeightsPublic?: boolean
  plannedDaysPerWeek: number
  tzOffsetMin: number
}): Promise<{ profile: AccountProfile; created: boolean }> {
  return authedFetch<{ profile: AccountProfile; created: boolean }>('/api/m6/account', {
    method: 'POST',
    body: input,
  })
}

export async function patchAccountProfile(patch: {
  username?: string
  displayName?: string
  visibility?: Visibility
  showWeightsPublic?: boolean
  cloudSyncOptIn?: boolean
  profileSharingOptIn?: boolean
  plannedDaysPerWeek?: number
  tzOffsetMin?: number
  expectedPrivacyVersion?: number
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

export type SyncPushChange =
  | {
      kind: 'workout'
      id: string
      revision: number
      finishedAt: number
      privateJson: string | null
      summary?: AllowlistedWorkoutSummary | null
      deleted: boolean
      idemKey: string
    }
  | {
      kind: 'routine'
      id: string
      revision: number
      name: string
      slots: AllowlistedRoutineSlot[]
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

export async function searchUsers(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const qs = new URLSearchParams({ q: query })
  const data = await authedFetch<{ results: SearchResult[] }>(`/api/m6/search?${qs.toString()}`, {
    method: 'GET',
    signal,
  })
  return data.results
}

export async function fetchUserProfile(username: string, previewAsOther = false): Promise<ProfileView | null> {
  try {
    const clean = encodeURIComponent(username.replace(/^@/, '').trim().toLowerCase())
    const suffix = previewAsOther ? '?preview=other' : ''
    const data = await authedFetch<{ profile: ProfileView }>(`/api/m6/profiles/${clean}${suffix}`, { method: 'GET' })
    return data.profile
  } catch (err) {
    if (err instanceof CloudApiError && err.status === 404) return null
    throw err
  }
}

export async function fetchFollows(
  scope: Exclude<FollowScope, 'blocked'>,
  cursor: string | null = null,
  limit = 30,
): Promise<{ items: FollowSummaryItem[]; hasMore: boolean; cursor: string | null }> {
  const qs = new URLSearchParams({ scope, limit: String(limit) })
  if (cursor) qs.set('after', cursor)
  return authedFetch(`/api/m6/follows?${qs.toString()}`, { method: 'GET' })
}

export async function fetchBlockedUsers(): Promise<BlockedUserItem[]> {
  const data = await authedFetch<{ items: BlockedUserItem[] }>('/api/m6/follows?scope=blocked', { method: 'GET' })
  return data.items
}

export async function mutateFollow(
  payload:
    | { action: 'follow'; username: string; idemKey?: string }
    | { action: 'approve' | 'decline' | 'unfollow' | 'removeFollower'; edgeId: string; idemKey?: string }
    | { action: 'block'; username: string; idemKey?: string }
    | { action: 'unblock'; blockId: string; idemKey?: string },
): Promise<{ receipt: { id: string; status: number; replayed: boolean } }> {
  return authedFetch('/api/m6/follows', {
    method: 'POST',
    body: { ...payload, idemKey: payload.idemKey ?? crypto.randomUUID() },
  })
}

export async function reportUserAccount(
  username: string,
  reasonCode: AccountReportReason,
  idemKey?: string,
): Promise<{ receipt: { id: string; status: number; replayed: boolean } }> {
  return authedFetch('/api/m6/follows', {
    method: 'POST',
    body: { action: 'report', username, reasonCode, idemKey: idemKey ?? crypto.randomUUID() },
  })
}

export async function fetchConsistencyRankings(): Promise<ConsistencyRankings> {
  return authedFetch<ConsistencyRankings>('/api/m6/rankings', { method: 'GET' })
}

export async function fetchCrewFeed(limit = 20): Promise<CrewActivityItem[]> {
  const qs = new URLSearchParams({ limit: String(limit) })
  const data = await authedFetch<{ items: CrewActivityItem[] }>(`/api/m6/feed?${qs.toString()}`, { method: 'GET' })
  return data.items
}
