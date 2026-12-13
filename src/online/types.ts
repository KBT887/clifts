// Client-side types for Milestone 6a Online Mode (lazy-loaded online-* chunk only).

import type { AllowlistedRoutineSlot, AllowlistedWorkoutSummary } from '../db/syncQueue'

export type Visibility = 'private' | 'public'
export type FollowRelationship = 'none' | 'pending' | 'following' | 'self'
export type FollowScope = 'following' | 'followers' | 'incoming' | 'outgoing' | 'blocked'
export type AccountReportReason = 'offensive_handle' | 'impersonation' | 'harassment'

export interface AccountProfile {
  userId: string
  username: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  visibility: Visibility
  showWeightsPublic: boolean
  usernameChangedAt: number | null
  cloudSyncOptInAt: number | null
  profileSharingOptInAt: number | null
  plannedDaysPerWeek: number
  tzOffsetMin: number
  privacyVersion: number
  audienceEpoch: number
  pendingIncomingCount: number
  createdAt: number
}

export interface UsernameCheckResult {
  available: boolean
  normalized?: string
  reason?: 'invalid'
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
  kind: 'workout' | 'routine'
  id: string
  status: number
  replayed: boolean
  error?: string
  code?: string
}

export interface ConsistencyMetrics {
  streakWeeks: number
  adherencePct: number
  workouts28d: number
  workoutsTotal: number
  thisWeekWorkouts: number
  weeklyTarget: number
}

export interface SharedRoutineView {
  id: string
  name: string
  slots: AllowlistedRoutineSlot[]
  updatedAt: number
}

export interface SharedWorkoutView extends AllowlistedWorkoutSummary {
  id: string
}

export interface CrewActivityItem extends SharedWorkoutView {
  username: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  isSelf: boolean
  isMutual: boolean
}

export type SearchResult =
  | {
      username: string
      visibility: 'public'
      displayName: string
      memberNumber: number
      isFoundingMember: boolean
      relationship: Exclude<FollowRelationship, 'self'>
    }
  | {
      username: string
      visibility: 'private'
      relationship: Exclude<FollowRelationship, 'self'>
    }

export type ProfileView =
  | {
      kind: 'private'
      username: string
      relationship: 'none' | 'pending'
      edgeId: string | null
    }
  | {
      kind: 'shared'
      username: string
      displayName: string
      memberNumber: number
      isFoundingMember: boolean
      visibility: Visibility
      relationship: FollowRelationship
      isMutual: boolean
      edgeId: string | null
      showWeightsPublic: boolean
      consistency: ConsistencyMetrics | null
      routines: SharedRoutineView[]
      recentWorkouts: SharedWorkoutView[]
    }

export interface FollowSummaryItem {
  edgeId: string
  username: string
  displayName: string | null
  memberNumber: number | null
  isFoundingMember: boolean
  visibility: Visibility
  isMutual: boolean
  updatedAt: number
}

export interface BlockedUserItem {
  blockId: string
  username: string
  blockedAt: number
}

export interface RankingEntry extends ConsistencyMetrics {
  username: string
  displayName: string
  memberNumber: number
  isFoundingMember: boolean
  isSelf: boolean
  isMutual: boolean
}

export interface ConsistencyRankings {
  generatedAt: number
  windowDays: number
  entries: RankingEntry[]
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
  blockedByForeignOwner: boolean
}
