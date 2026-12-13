// Swappable M6 persistence contract (D1 today, PostgreSQL later).
// Binding types, SQL dialect details, and driver errors stay strictly inside adapter implementations.

export type UUID = string
export type Viewer = Readonly<{ tenantId: UUID; userId: UUID }>
export type Mutation = Viewer & { key: string; requestHash: string }
export type Cursor = Readonly<{ timeMs: number; id: UUID }>
export type Page<T> = { items: T[]; next: Cursor | null }
export type Receipt = { id: UUID; status: 200 | 201 | 202 | 204; replayed: boolean }
export type Target = { kind: 'checkin' | 'comment'; id: UUID }

export const FOUNDING_MEMBER_LIMIT = 10_000
export const DEFAULT_TENANT_ID: UUID = '00000000-0000-4000-8000-000000000001'

export type RepoErrorCode = 'NOT_FOUND' | 'CONFLICT' | 'FORBIDDEN' | 'VALIDATION' | 'RATE_LIMITED' | 'UNAVAILABLE'

export class RepoError extends Error {
  readonly code: RepoErrorCode
  readonly status: number
  constructor(code: RepoErrorCode, message: string) {
    super(message)
    this.name = 'RepoError'
    this.code = code
    this.status =
      code === 'NOT_FOUND'
        ? 404
        : code === 'CONFLICT'
          ? 409
          : code === 'FORBIDDEN'
            ? 403
            : code === 'VALIDATION'
              ? 400
              : code === 'RATE_LIMITED'
                ? 429
                : 503
  }
}

export interface AccountProfile {
  userId: UUID
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  cloudSyncOptInAt: number | null
  plannedDaysPerWeek: number
  tzOffsetMin: number
  createdAt: number
}

export interface AccountProfilePatch {
  displayName?: string
  cloudSyncOptIn?: boolean
  plannedDaysPerWeek?: number
  tzOffsetMin?: number
}

export interface Workout {
  id: UUID
  revision: number
  finishedAt: number
  updatedAt: number
  privateJson: string | null
  deletedAt: number | null
}

export interface WorkoutSyncInput {
  id: UUID
  revision: number
  finishedAt: number
  privateJson: string | null
  deleted?: boolean
}

export interface FriendSummary {
  userId: UUID
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  sinceMs: number
}

export interface FriendRequestSummary {
  userId: UUID
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  requestedAt: number
}

export interface BlockedSummary {
  userId: UUID
  displayName: string
  blockedAt: number
}

export interface FriendList {
  friends: FriendSummary[]
  incoming: FriendRequestSummary[]
  outgoing: FriendRequestSummary[]
  blocked: BlockedSummary[]
}

export interface RankingEntry {
  userId: UUID
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  isSelf: boolean
  streakWeeks: number
  adherencePct: number
  workouts28d: number
  workoutsTotal: number
  thisWeekWorkouts: number
  weeklyTarget: number
}

export interface ConsistencyRankings {
  generatedAt: number
  windowDays: number
  entries: RankingEntry[]
}

export type Card = {
  id: UUID
  authorId: UUID
  publishedAt: number
  caption: string
  routineName: string
  setsCount: number
  durationMin: number
  prCount: number
  weights: number[] | null
  likesCount: number
  commentsCount: number
  hasPhoto: boolean
}

export type Comment = {
  id: UUID
  authorId: UUID
  parentId: UUID | null
  body: string
  createdAt: number
  likesCount: number
}

export type FriendshipInstruction =
  | { action: 'redeem'; codeHash: string }
  | { action: 'accept' | 'remove' | 'block' | 'unblock'; otherId: UUID }

export interface CrewRepository {
  // --- M6a: Accounts, Founding #1-#10,000, Multi-Device Cloud Sync, Mutual Friends & Consistency Rankings ---
  enroll(
    tenantId: UUID,
    issuer: string,
    subject: string,
    name: string,
    opts?: { cloudSyncOptIn?: boolean; plannedDaysPerWeek?: number; tzOffsetMin?: number },
  ): Promise<AccountProfile>
  findUserByIdentity(tenantId: UUID, issuer: string, subject: string): Promise<AccountProfile | null>
  getProfile(v: Viewer): Promise<AccountProfile | null>
  updateProfile(v: Viewer, patch: AccountProfilePatch): Promise<AccountProfile>
  deleteAccount(v: Viewer, subjectHash: string, nowMs?: number): Promise<{ deleted: boolean; memberNumber: number | null }>

  sync(m: Mutation, change: WorkoutSyncInput): Promise<Receipt>
  changes(v: Viewer, after: Cursor | null, limit?: number): Promise<Page<Workout>>

  createInvite(
    v: Viewer,
    input: { id: UUID; codeHash: string; expiresAt: number; maxUses: number },
  ): Promise<{ id: UUID; expiresAt: number; usesLeft: number }>
  friendship(m: Mutation, instruction: FriendshipInstruction): Promise<Receipt>
  listFriends(v: Viewer): Promise<FriendList>
  rankings(v: Viewer, nowMs?: number): Promise<ConsistencyRankings>

  // --- M6b: Private Crew Feed, 1-Level Comments & Private R2 Media (contract ready, endpoints ship in M6b) ---
  feed(v: Viewer, before: Cursor | null): Promise<Page<Card>>
  checkIn(m: Mutation, input: { workoutId: UUID; caption: string; showWeights: boolean; uploadId?: UUID }): Promise<Receipt>
  comments(v: Viewer, postId: UUID, parentId: UUID | null, before: Cursor | null): Promise<Page<Comment>>
  comment(m: Mutation, postId: UUID, body: string, parentId: UUID | null): Promise<Receipt>
  like(m: Mutation, target: Target, active: boolean): Promise<Receipt>
  remove(m: Mutation, target: Target): Promise<Receipt>
  reportAndHide(m: Mutation, target: Target, reasonCode: string): Promise<Receipt>
  authorizedMedia(v: Viewer, postId: UUID): Promise<{ key: string; expiresAt: number } | null>
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isValidUuid(raw: unknown): raw is UUID {
  return typeof raw === 'string' && UUID_RE.test(raw)
}

export function cleanDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\s+/g, ' ').trim().slice(0, 30)
}

export function clampPlannedDays(raw: unknown, fallback = 1): number {
  const n = typeof raw === 'number' && Number.isInteger(raw) ? raw : fallback
  return Math.min(7, Math.max(1, n))
}

export function clampTzOffsetMin(raw: unknown, fallback = 0): number {
  const n = typeof raw === 'number' && Number.isInteger(raw) ? raw : fallback
  return Math.min(840, Math.max(-840, n))
}

export function orderedPair(a: UUID, b: UUID): [UUID, UUID] {
  return a < b ? [a, b] : [b, a]
}

const WEEK_MS = 7 * 86_400_000
const DAY_MS = 86_400_000

/** Monday 00:00:00 in the user's fixed local UTC offset, represented as shifted UTC epoch ms. */
export function localWeekStartMs(utcMs: number, tzOffsetMin: number): number {
  const shifted = new Date(utcMs + tzOffsetMin * 60_000)
  const dayIdx = (shifted.getUTCDay() + 6) % 7 // 0 = Mon ... 6 = Sun
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - dayIdx)
}

export interface ConsistencyMetrics {
  streakWeeks: number
  adherencePct: number
  workouts28d: number
  workoutsTotal: number
  thisWeekWorkouts: number
  weeklyTarget: number
}

/**
 * Pure server-side consistency calculation matching `src/lib/analytics.ts` `weeklyStreak`:
 * - Weekly streak: consecutive Monday-Sunday local weeks meeting `plannedDaysPerWeek` (unfinished current week never breaks streak).
 * - Workouts (28d / total): completed non-deleted workouts (ignoring spoofed future timestamps > now + 24 h).
 * - Plan adherence (rolling 4 weeks): each week capped at `target` so single-week bursts cannot game missed weeks.
 * Zero lift weights are ever read or exposed.
 */
export function computeConsistencyMetrics(
  finishedAtMs: readonly number[],
  plannedDaysPerWeek: number,
  tzOffsetMin: number,
  nowMs: number,
): ConsistencyMetrics {
  const target = clampPlannedDays(plannedDaysPerWeek, 1)
  const offset = clampTzOffsetMin(tzOffsetMin, 0)
  const maxAllowed = nowMs + DAY_MS
  const windowStart = nowMs - 28 * DAY_MS
  const thisWeekStart = localWeekStartMs(nowMs, offset)

  const perWeek = new Map<number, number>()
  let workouts28d = 0
  let workoutsTotal = 0
  let earliestWeekStart: number | null = null

  for (const ts of finishedAtMs) {
    if (!Number.isFinite(ts) || ts <= 0 || ts > maxAllowed) continue
    workoutsTotal++
    if (ts >= windowStart) workouts28d++
    const wk = localWeekStartMs(ts, offset)
    perWeek.set(wk, (perWeek.get(wk) ?? 0) + 1)
    if (earliestWeekStart === null || wk < earliestWeekStart) earliestWeekStart = wk
  }

  const thisWeekWorkouts = perWeek.get(thisWeekStart) ?? 0
  let streakWeeks = thisWeekWorkouts >= target ? 1 : 0
  let cursor = thisWeekStart - WEEK_MS
  while ((perWeek.get(cursor) ?? 0) >= target) {
    streakWeeks++
    cursor -= WEEK_MS
  }

  let adherencePct = 0
  if (earliestWeekStart !== null) {
    const weeksSinceFirst = Math.floor((thisWeekStart - earliestWeekStart) / WEEK_MS) + 1
    const activeWeeks = Math.min(4, Math.max(1, weeksSinceFirst))
    let cappedDone = 0
    for (let i = 0; i < activeWeeks; i++) {
      cappedDone += Math.min(target, perWeek.get(thisWeekStart - i * WEEK_MS) ?? 0)
    }
    adherencePct = Math.min(100, Math.round((cappedDone / (activeWeeks * target)) * 100))
  }

  return {
    streakWeeks,
    adherencePct,
    workouts28d,
    workoutsTotal,
    thisWeekWorkouts,
    weeklyTarget: target,
  }
}
