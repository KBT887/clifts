// Client-side types for Milestone 6a Online Mode (lazy-loaded online-* chunk only).

export interface AccountProfile {
  userId: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  cloudSyncOptInAt: number | null
  plannedDaysPerWeek: number
  tzOffsetMin: number
  createdAt: number
}

export interface RemoteWorkout {
  id: string
  revision: number
  finishedAt: number
  updatedAt: number
  privateJson: string | null
  deletedAt: number | null
}

export interface SyncBatchItemResult {
  id: string
  status: number
  replayed: boolean
  error?: string
  code?: string
}

export interface FriendSummary {
  userId: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  sinceMs: number
}

export interface FriendRequestSummary {
  userId: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  requestedAt: number
}

export interface BlockedSummary {
  userId: string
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
  userId: string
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

export interface CreatedInvite {
  id: string
  code: string
  expiresAt: number
  usesLeft: number
}

export type AuthProviderMode = 'clerk' | 'local' | 'unconfigured'

export interface AuthSession {
  mode: 'clerk' | 'local'
  subject: string
  suggestedName?: string
}

export interface SyncSummary {
  pendingCount: number
  conflictCount: number
  lastSyncedAt: number | null
  lastError: string | null
  cachedProfile: AccountProfile | null
}
