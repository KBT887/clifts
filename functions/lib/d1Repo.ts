// Cloudflare D1 implementation of CrewRepository for M6a (@usernames + Private/Public directed follows).
// Uses atomic transactional db.batch() with guarded SQL preconditions, field-specific CAS updates,
// single-batch authorization+retrieval, precomputed consistency, and zero reads of private_json on social routes.

import type { D1Database, D1PreparedStatement } from './d1Types.ts'
import {
  clampPlannedDays,
  clampTzOffsetMin,
  computeConsistencyMetrics,
  FOUNDING_MEMBER_LIMIT,
  isValidUuid,
  RepoError,
  type AccountProfile,
  type AccountProfilePatch,
  type AccountReportReason,
  type BlockedUserItem,
  type Card,
  type Comment,
  type ConsistencyMetrics,
  type ConsistencyRankings,
  type CrewActivityItem,
  type CrewRepository,
  type Cursor,
  type EnrollAccountInput,
  type FollowInstruction,
  type FollowRelationship,
  type FollowScope,
  type FollowSummaryItem,
  type Mutation,
  type Page,
  type ProfileView,
  type RankingEntry,
  type Receipt,
  type RoutineSyncInput,
  type SearchResult,
  type SharedExerciseSummary,
  type SharedRoutineSlot,
  type SharedRoutineView,
  type SharedWorkoutView,
  type Target,
  type UUID,
  type Viewer,
  type Visibility,
  type Workout,
  type WorkoutSummaryInput,
  type WorkoutSyncInput,
} from './repo.ts'
import {
  containsBlockedLanguage,
  isReservedUsername,
  parseSearchPrefix,
  parseUsernameSyntax,
  sanitizeDisplayName,
  sanitizeSharedLabel,
  USERNAME_CHANGE_COOLDOWN_MS,
  USERNAME_RESERVATION_TTL_MS,
} from './usernames.ts'

const MAX_PRIVATE_JSON_BYTES = 512_000
const MAX_SUMMARY_JSON_BYTES = 8_192
const MAX_ROUTINE_JSON_BYTES = 16_384
const DEFAULT_SYNC_PAGE_LIMIT = 50
const FEED_PAGE_LIMIT = 20
const DAY_ISO_RE = /^\d{4}-\d{2}-\d{2}$/

interface UserRow {
  id: string
  username: string
  username_lower: string
  display_name: string
  member_number: number
  visibility: Visibility
  show_weights_public: number
  username_changed_at: number | null
  cloud_sync_opt_in_at: number | null
  profile_sharing_opt_in_at: number | null
  planned_days_per_week: number
  tz_offset_min: number
  privacy_version: number
  audience_epoch: number
  created_at: number
  deleted_at?: number | null
  pending_incoming_count?: number
}

interface ReceiptRow {
  request_hash: string
  result_id: string
  result_status: number
}

interface WorkoutRow {
  id: string
  revision: number
  finished_at: number
  updated_at: number
  private_json: string | null
  deleted_at: number | null
}

function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).byteLength
}

function toProfile(row: UserRow): AccountProfile {
  const memberNumber = Number(row.member_number)
  return {
    userId: row.id,
    username: row.username,
    displayName: row.display_name,
    memberNumber,
    isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
    visibility: row.visibility === 'public' ? 'public' : 'private',
    showWeightsPublic: Number(row.show_weights_public) === 1,
    usernameChangedAt: row.username_changed_at === null ? null : Number(row.username_changed_at),
    cloudSyncOptInAt: row.cloud_sync_opt_in_at === null ? null : Number(row.cloud_sync_opt_in_at),
    profileSharingOptInAt: row.profile_sharing_opt_in_at === null ? null : Number(row.profile_sharing_opt_in_at),
    plannedDaysPerWeek: Number(row.planned_days_per_week),
    tzOffsetMin: Number(row.tz_offset_min),
    privacyVersion: Number(row.privacy_version),
    audienceEpoch: Number(row.audience_epoch),
    pendingIncomingCount: Number(row.pending_incoming_count ?? 0),
    createdAt: Number(row.created_at),
  }
}

function isUniqueError(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message)
}

function isNotNullPreconditionError(err: unknown): boolean {
  return err instanceof Error && /NOT NULL constraint failed:\s*receipts\.result_status/i.test(err.message)
}

function toReceiptStatus(code: number): Receipt['status'] {
  if (code === 200 || code === 201 || code === 202 || code === 204) return code
  return 200
}

function sanitizeSummary(summary: WorkoutSummaryInput, allowWeights: boolean): {
  dayIso: string
  routineName: string
  durationMin: number
  setsCount: number
  prCount: number
  exercisesJson: string
  weightsJson: string | null
} {
  if (!DAY_ISO_RE.test(summary.dayIso)) throw new RepoError('VALIDATION', 'Workout summary dayIso must be YYYY-MM-DD.')
  const routineName = sanitizeSharedLabel(summary.routineName, 80, 'Workout')
  const durationMin = Math.min(1440, Math.max(0, Math.trunc(Number(summary.durationMin) || 0)))
  const setsCount = Math.min(1000, Math.max(0, Math.trunc(Number(summary.setsCount) || 0)))
  const prCount = Math.min(100, Math.max(0, Math.trunc(Number(summary.prCount) || 0)))

  if (!Array.isArray(summary.exercises) || summary.exercises.length > 30) {
    throw new RepoError('VALIDATION', 'Workout summary exercises must be an array of up to 30 items.')
  }
  const cleanExercises: SharedExerciseSummary[] = summary.exercises.map((ex) => {
    const clean: SharedExerciseSummary = {
      name: sanitizeSharedLabel(ex?.name, 60, 'Custom exercise'),
      setsCount: Math.min(100, Math.max(0, Math.trunc(Number(ex?.setsCount) || 0))),
    }
    if (allowWeights && typeof ex?.topWeightKg === 'number' && Number.isFinite(ex.topWeightKg) && ex.topWeightKg >= 0 && ex.topWeightKg <= 2000) {
      clean.topWeightKg = Math.round(ex.topWeightKg * 100) / 100
    }
    return clean
  })

  const exercisesJson = JSON.stringify(cleanExercises)
  let weightsJson: string | null = null
  if (allowWeights && Array.isArray(summary.weightsKg)) {
    const cleanWeights = summary.weightsKg
      .slice(0, 60)
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 2000)
      .map((n) => Math.round(n * 100) / 100)
    if (cleanWeights.length > 0) weightsJson = JSON.stringify(cleanWeights)
  }

  if (utf8Bytes(exercisesJson) + (weightsJson ? utf8Bytes(weightsJson) : 0) > MAX_SUMMARY_JSON_BYTES) {
    throw new RepoError('VALIDATION', 'Workout summary exceeds size limit.')
  }

  return { dayIso: summary.dayIso, routineName, durationMin, setsCount, prCount, exercisesJson, weightsJson }
}

function sanitizeRoutineSlots(slots: readonly SharedRoutineSlot[]): string {
  if (!Array.isArray(slots) || slots.length > 20) {
    throw new RepoError('VALIDATION', 'Routine must contain at most 20 slots.')
  }
  const clean: SharedRoutineSlot[] = slots.map((sl) => ({
    exerciseName: sanitizeSharedLabel(sl?.exerciseName, 60, 'Custom exercise'),
    ...(typeof sl?.exerciseId === 'string' && /^[a-z0-9_]{1,64}$/.test(sl.exerciseId) ? { exerciseId: sl.exerciseId } : {}),
    targetSets: Math.min(20, Math.max(1, Math.trunc(Number(sl?.targetSets) || 1))),
    repMin: Math.min(600, Math.max(1, Math.trunc(Number(sl?.repMin) || 1))),
    repMax: Math.min(600, Math.max(1, Math.trunc(Number(sl?.repMax) || 1))),
    trackingMode: sl?.trackingMode === 'seconds' ? 'seconds' : 'reps',
    ...(typeof sl?.restSeconds === 'number' && Number.isFinite(sl.restSeconds)
      ? { restSeconds: Math.min(600, Math.max(0, Math.trunc(sl.restSeconds))) }
      : {}),
  }))
  const json = JSON.stringify(clean)
  if (utf8Bytes(json) > MAX_ROUTINE_JSON_BYTES) throw new RepoError('VALIDATION', 'Routine payload exceeds size limit.')
  return json
}

const OWNER_SELECT_SQL = `
  SELECT
    u.id, u.username, u.username_lower, u.display_name, u.member_number,
    u.visibility, u.show_weights_public, u.username_changed_at,
    u.cloud_sync_opt_in_at, u.profile_sharing_opt_in_at,
    u.planned_days_per_week, u.tz_offset_min, u.privacy_version, u.audience_epoch,
    u.created_at, u.deleted_at,
    CASE WHEN u.visibility = 'private' THEN (
      SELECT COUNT(*) FROM follows f
      JOIN users req ON req.tenant_id = f.tenant_id AND req.id = f.follower_id AND req.deleted_at IS NULL
      WHERE f.tenant_id = u.tenant_id AND f.followee_id = u.id
        AND f.status = 'pending' AND f.grant_epoch = u.audience_epoch
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND ((b.actor_id = u.id AND b.other_id = req.id) OR (b.actor_id = req.id AND b.other_id = u.id)))
    ) ELSE 0 END AS pending_incoming_count
  FROM users u
`

export class D1CrewRepository implements CrewRepository {
  private readonly db: D1Database
  private readonly now: () => number

  constructor(db: D1Database, now: () => number = () => Date.now()) {
    this.db = db
    this.now = now
  }

  private assertUuid(id: unknown, label: string): UUID {
    if (!isValidUuid(id)) throw new RepoError('VALIDATION', `Invalid ${label}.`)
    return id
  }

  private async readActiveUser(v: Viewer): Promise<UserRow | null> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    return this.db
      .prepare(`${OWNER_SELECT_SQL} WHERE u.tenant_id = ? AND u.id = ? AND u.deleted_at IS NULL`)
      .bind(v.tenantId, v.userId)
      .first<UserRow>()
  }

  private async findReceipt(v: Viewer, operation: string, key: string): Promise<ReceiptRow | null> {
    return this.db
      .prepare(
        `SELECT request_hash, result_id, result_status
         FROM receipts
         WHERE tenant_id = ? AND actor_id = ? AND operation = ? AND idem_key = ?`,
      )
      .bind(v.tenantId, v.userId, operation, key)
      .first<ReceiptRow>()
  }

  private replayReceiptOrThrow(existing: ReceiptRow, requestHash: string): Receipt {
    if (existing.request_hash !== requestHash) {
      throw new RepoError('CONFLICT', 'Idempotency key was already used with a different payload.')
    }
    return {
      id: existing.result_id,
      status: toReceiptStatus(Number(existing.result_status)),
      replayed: true,
    }
  }

  /** Recomputes and upserts the 1-row precomputed consistency projection for a single user. */
  async refreshConsistency(v: Viewer, nowMs: number = this.now()): Promise<ConsistencyMetrics | null> {
    const user = await this.db
      .prepare('SELECT planned_days_per_week, tz_offset_min FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL')
      .bind(v.tenantId, v.userId)
      .first<{ planned_days_per_week: number; tz_offset_min: number }>()
    if (!user) return null

    const rows = await this.db
      .prepare('SELECT finished_at FROM workouts WHERE tenant_id = ? AND user_id = ? AND deleted_at IS NULL')
      .bind(v.tenantId, v.userId)
      .all<{ finished_at: number }>()
    const times = (rows.results ?? []).map((r) => Number(r.finished_at))
    const metrics = computeConsistencyMetrics(times, Number(user.planned_days_per_week), Number(user.tz_offset_min), nowMs)

    await this.db
      .prepare(
        `INSERT INTO user_consistency (
           user_id, tenant_id, streak_weeks, adherence_pct, workouts_28d, workouts_total,
           this_week_workouts, weekly_target, computed_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           streak_weeks = excluded.streak_weeks,
           adherence_pct = excluded.adherence_pct,
           workouts_28d = excluded.workouts_28d,
           workouts_total = excluded.workouts_total,
           this_week_workouts = excluded.this_week_workouts,
           weekly_target = excluded.weekly_target,
           computed_at = excluded.computed_at`,
      )
      .bind(
        v.userId,
        v.tenantId,
        metrics.streakWeeks,
        metrics.adherencePct,
        metrics.workouts28d,
        metrics.workoutsTotal,
        metrics.thisWeekWorkouts,
        metrics.weeklyTarget,
        nowMs,
      )
      .run()

    return metrics
  }

  async checkUsernameAvailable(
    tenantId: UUID,
    usernameLower: string,
    usernameHash: string,
    nowMs: number = this.now(),
  ): Promise<boolean> {
    this.assertUuid(tenantId, 'tenantId')
    const parsed = parseUsernameSyntax(usernameLower)
    if (!parsed || isReservedUsername(parsed.lower) || containsBlockedLanguage(parsed.lower)) return false

    const hit = await this.db
      .prepare(
        `SELECT 1 AS taken FROM users WHERE tenant_id = ? AND username_lower = ?
         UNION ALL
         SELECT 1 AS taken FROM username_reservations WHERE tenant_id = ? AND username_hash = ? AND reserved_until > ?
         LIMIT 1`,
      )
      .bind(tenantId, parsed.lower, tenantId, usernameHash, nowMs)
      .first<{ taken: number }>()
    return !hit
  }

  async enroll(tenantId: UUID, issuer: string, subject: string, input: EnrollAccountInput): Promise<AccountProfile> {
    this.assertUuid(tenantId, 'tenantId')
    const cleanIss = issuer.trim()
    const cleanSub = subject.trim()
    if (!cleanIss || !cleanSub) throw new RepoError('VALIDATION', 'Missing identity issuer or subject.')

    const parsedHandle = parseUsernameSyntax(input.username)
    if (!parsedHandle) throw new RepoError('VALIDATION', 'Username must be 3 to 20 letters, numbers, or underscores starting with a letter.')
    if (isReservedUsername(parsedHandle.lower) || containsBlockedLanguage(parsedHandle.lower)) {
      throw new RepoError('CONFLICT', 'That username is unavailable.')
    }
    if (!input.usernameHash || input.usernameHash.length < 16) {
      throw new RepoError('VALIDATION', 'Missing username reservation hash.')
    }

    const displayName = sanitizeDisplayName(input.displayName)
    if (!displayName) throw new RepoError('VALIDATION', 'Display name must be 1 to 30 clean characters.')

    const visibility: Visibility = input.visibility === 'public' ? 'public' : 'private'
    const nowMs = this.now()
    const candidateUserId = crypto.randomUUID()
    const counterId = crypto.randomUUID()
    const cloudOptInAt = input.cloudSyncOptIn ? nowMs : null
    const sharingOptInAt = input.profileSharingOptIn ?? input.cloudSyncOptIn ? nowMs : null
    const showWeights = input.showWeightsPublic === true ? 1 : 0
    const plannedDays = clampPlannedDays(input.plannedDaysPerWeek, 1)
    const tzOffsetMin = clampTzOffsetMin(input.tzOffsetMin, 0)

    try {
      const results = await this.db.batch<UserRow>([
        this.db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
        this.db.prepare('INSERT OR IGNORE INTO tenant_counters (id, tenant_id, last_member) VALUES (?, ?, 0)').bind(counterId, tenantId),
        // Increment counter ONLY if user does not already exist AND handle is neither taken nor in 90-day reservation cooldown.
        this.db
          .prepare(
            `UPDATE tenant_counters
             SET last_member = last_member + 1
             WHERE tenant_id = ?
               AND NOT EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND issuer = ? AND subject = ?)
               AND NOT EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND username_lower = ?)
               AND NOT EXISTS (SELECT 1 FROM username_reservations WHERE tenant_id = ? AND username_hash = ? AND reserved_until > ?)`,
          )
          .bind(
            tenantId,
            tenantId,
            cleanIss,
            cleanSub,
            tenantId,
            parsedHandle.lower,
            tenantId,
            input.usernameHash,
            nowMs,
          ),
        this.db
          .prepare(
            `INSERT INTO users (
               id, tenant_id, issuer, subject, username, username_lower, display_name, member_number,
               visibility, show_weights_public, cloud_sync_opt_in_at, profile_sharing_opt_in_at,
               planned_days_per_week, tz_offset_min, privacy_version, audience_epoch, created_at
             )
             SELECT ?, ?, ?, ?, ?, ?, ?, tc.last_member, ?, ?, ?, ?, ?, ?, 1, 1, ?
             FROM tenant_counters tc
             WHERE tc.tenant_id = ?
               AND NOT EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND issuer = ? AND subject = ?)
               AND NOT EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND username_lower = ?)
               AND NOT EXISTS (SELECT 1 FROM username_reservations WHERE tenant_id = ? AND username_hash = ? AND reserved_until > ?)`,
          )
          .bind(
            candidateUserId,
            tenantId,
            cleanIss,
            cleanSub,
            parsedHandle.username,
            parsedHandle.lower,
            displayName,
            visibility,
            showWeights,
            cloudOptInAt,
            sharingOptInAt,
            plannedDays,
            tzOffsetMin,
            nowMs,
            tenantId,
            tenantId,
            cleanIss,
            cleanSub,
            tenantId,
            parsedHandle.lower,
            tenantId,
            input.usernameHash,
            nowMs,
          ),
        this.db
          .prepare(
            `INSERT OR IGNORE INTO user_consistency (user_id, tenant_id, weekly_target, computed_at)
             SELECT u.id, u.tenant_id, u.planned_days_per_week, ?
             FROM users u
             WHERE u.tenant_id = ? AND u.issuer = ? AND u.subject = ?`,
          )
          .bind(nowMs, tenantId, cleanIss, cleanSub),
        this.db
          .prepare(`${OWNER_SELECT_SQL} WHERE u.tenant_id = ? AND u.issuer = ? AND u.subject = ? AND u.deleted_at IS NULL`)
          .bind(tenantId, cleanIss, cleanSub),
      ])

      const row = results[5]?.results?.[0]
      if (!row) {
        // Counter was not incremented because username was taken or reserved.
        throw new RepoError('CONFLICT', 'That username is unavailable.')
      }
      return toProfile(row)
    } catch (err) {
      if (err instanceof RepoError) throw err
      if (isUniqueError(err)) {
        const existing = await this.findUserByIdentity(tenantId, cleanIss, cleanSub)
        if (existing) return existing
        throw new RepoError('CONFLICT', 'That username is unavailable.')
      }
      throw new RepoError('UNAVAILABLE', 'Account enrollment failed.')
    }
  }

  async findUserByIdentity(tenantId: UUID, issuer: string, subject: string): Promise<AccountProfile | null> {
    this.assertUuid(tenantId, 'tenantId')
    const row = await this.db
      .prepare(`${OWNER_SELECT_SQL} WHERE u.tenant_id = ? AND u.issuer = ? AND u.subject = ? AND u.deleted_at IS NULL`)
      .bind(tenantId, issuer.trim(), subject.trim())
      .first<UserRow>()
    return row ? toProfile(row) : null
  }

  async getProfile(v: Viewer): Promise<AccountProfile | null> {
    const row = await this.readActiveUser(v)
    return row ? toProfile(row) : null
  }

  /**
   * P0 Fix #1: Field-specific atomic UPDATE touching ONLY supplied columns + privacy_version CAS.
   * Implements Decision 1.A: Public -> Private bumps audience_epoch (O(1) revocation of public-derived follows).
   */
  async updateProfile(v: Viewer, patch: AccountProfilePatch): Promise<AccountProfile> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    const nowMs = this.now()

    const sets: string[] = []
    const binds: unknown[] = []
    const extraGuards: string[] = []
    const extraGuardBinds: unknown[] = []
    let bumpsPrivacyVersion = false
    let needsConsistencyRefresh = false
    let scrubWeights = false
    let reserveOldHandle: { oldHash: string; until: number } | null = null

    if (patch.displayName !== undefined) {
      const clean = sanitizeDisplayName(patch.displayName)
      if (!clean) throw new RepoError('VALIDATION', 'Display name must be 1 to 30 clean characters.')
      sets.push('display_name = ?')
      binds.push(clean)
    }

    if (patch.cloudSyncOptIn !== undefined) {
      sets.push('cloud_sync_opt_in_at = CASE WHEN ? = 1 THEN COALESCE(cloud_sync_opt_in_at, ?) ELSE NULL END')
      binds.push(patch.cloudSyncOptIn ? 1 : 0, nowMs)
      if (patch.profileSharingOptIn === undefined) {
        sets.push('profile_sharing_opt_in_at = CASE WHEN ? = 1 THEN COALESCE(profile_sharing_opt_in_at, ?) ELSE NULL END')
        binds.push(patch.cloudSyncOptIn ? 1 : 0, nowMs)
      }
      bumpsPrivacyVersion = true
    }

    if (patch.profileSharingOptIn !== undefined) {
      sets.push('profile_sharing_opt_in_at = CASE WHEN ? = 1 THEN COALESCE(profile_sharing_opt_in_at, ?) ELSE NULL END')
      binds.push(patch.profileSharingOptIn ? 1 : 0, nowMs)
      bumpsPrivacyVersion = true
    }

    if (patch.visibility !== undefined) {
      if (patch.visibility !== 'private' && patch.visibility !== 'public') {
        throw new RepoError('VALIDATION', 'Visibility must be private or public.')
      }
      // Decision 1.A: Public -> Private increments audience_epoch in one atomic row update,
      // revoking public-derived follows while preserving explicit approvals (grant_epoch = 0).
      sets.push(
        "audience_epoch = audience_epoch + CASE WHEN visibility = 'public' AND ? = 'private' THEN 1 ELSE 0 END",
      )
      binds.push(patch.visibility)
      sets.push('visibility = ?')
      binds.push(patch.visibility)
      bumpsPrivacyVersion = true
    }

    if (patch.showWeightsPublic !== undefined) {
      sets.push('show_weights_public = ?')
      binds.push(patch.showWeightsPublic ? 1 : 0)
      bumpsPrivacyVersion = true
      if (!patch.showWeightsPublic) scrubWeights = true
    }

    if (patch.plannedDaysPerWeek !== undefined) {
      sets.push('planned_days_per_week = ?')
      binds.push(clampPlannedDays(patch.plannedDaysPerWeek, 1))
      needsConsistencyRefresh = true
    }

    if (patch.tzOffsetMin !== undefined) {
      sets.push('tz_offset_min = ?')
      binds.push(clampTzOffsetMin(patch.tzOffsetMin, 0))
      needsConsistencyRefresh = true
    }

    if (patch.username !== undefined) {
      const parsed = parseUsernameSyntax(patch.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Username must be 3 to 20 letters, numbers, or underscores starting with a letter.')
      if (isReservedUsername(parsed.lower) || containsBlockedLanguage(parsed.lower)) {
        throw new RepoError('CONFLICT', 'That username is unavailable.')
      }
      if (!patch.newUsernameHash) throw new RepoError('VALIDATION', 'Missing username reservation hash.')
      const cur = await this.readActiveUser(v)
      if (!cur) throw new RepoError('NOT_FOUND', 'Account not found.')

      if (cur.username_lower !== parsed.lower) {
        if (cur.username_changed_at !== null && nowMs - Number(cur.username_changed_at) < USERNAME_CHANGE_COOLDOWN_MS) {
          throw new RepoError('CONFLICT', 'Usernames can be changed once every 30 days.')
        }
        const available = await this.checkUsernameAvailable(v.tenantId, parsed.lower, patch.newUsernameHash, nowMs)
        if (!available) throw new RepoError('CONFLICT', 'That username is unavailable.')
        if (patch.oldUsernameHash) {
          reserveOldHandle = { oldHash: patch.oldUsernameHash, until: nowMs + USERNAME_RESERVATION_TTL_MS }
        }
        sets.push('username = ?', 'username_lower = ?', 'username_changed_at = ?')
        binds.push(parsed.username, parsed.lower, nowMs)
        extraGuards.push(
          'NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.tenant_id = ? AND u2.username_lower = ? AND u2.id <> ?)',
          'NOT EXISTS (SELECT 1 FROM username_reservations r WHERE r.tenant_id = ? AND r.username_hash = ? AND r.reserved_until > ?)',
        )
        extraGuardBinds.push(v.tenantId, parsed.lower, v.userId, v.tenantId, patch.newUsernameHash, nowMs)
        bumpsPrivacyVersion = true
      } else if (cur.username !== parsed.username) {
        // Case-only tweak doesn't release/reserve a handle.
        sets.push('username = ?')
        binds.push(parsed.username)
      }
    }

    if (sets.length === 0) {
      const cur = await this.readActiveUser(v)
      if (!cur) throw new RepoError('NOT_FOUND', 'Account not found.')
      return toProfile(cur)
    }

    if (bumpsPrivacyVersion) {
      sets.push('privacy_version = privacy_version + 1')
    }

    const whereParts = ['tenant_id = ?', 'id = ?', 'deleted_at IS NULL']
    const whereBinds: unknown[] = [v.tenantId, v.userId]
    if (patch.expectedPrivacyVersion !== undefined) {
      whereParts.push('privacy_version = ?')
      whereBinds.push(Math.trunc(patch.expectedPrivacyVersion))
    }
    whereParts.push(...extraGuards)
    whereBinds.push(...extraGuardBinds)

    const stmts: D1PreparedStatement[] = []
    stmts.push(
      this.db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE ${whereParts.join(' AND ')}`).bind(...binds, ...whereBinds),
    )

    if (reserveOldHandle) {
      const targetNewLower = parseUsernameSyntax(patch.username ?? '')?.lower ?? ''
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO username_reservations (id, tenant_id, username_hash, reserved_until)
             SELECT ?, ?, ?, ?
             WHERE EXISTS (
               SELECT 1 FROM users
               WHERE tenant_id = ? AND id = ? AND username_lower = ? AND deleted_at IS NULL
             )
             ON CONFLICT(tenant_id, username_hash) DO UPDATE SET reserved_until = excluded.reserved_until`,
          )
          .bind(
            crypto.randomUUID(),
            v.tenantId,
            reserveOldHandle.oldHash,
            reserveOldHandle.until,
            v.tenantId,
            v.userId,
            targetNewLower,
          ),
      )
    }

    if (patch.visibility === 'public') {
      // Decision 1.A: Private -> Public promotes current-epoch pending requests to effective Public follows
      // while preserving grant_epoch = audience_epoch (so a later Public -> Private switch revokes them).
      stmts.push(
        this.db
          .prepare(
            `UPDATE follows
             SET status = 'accepted', updated_at = ?
             WHERE tenant_id = ? AND followee_id = ? AND status = 'pending'
               AND EXISTS (
                 SELECT 1 FROM users u
                 WHERE u.tenant_id = follows.tenant_id
                   AND u.id = follows.followee_id
                   AND u.deleted_at IS NULL
                   AND u.visibility = 'public'
                   AND u.audience_epoch = follows.grant_epoch
               )`,
          )
          .bind(nowMs, v.tenantId, v.userId),
      )
    }

    if (scrubWeights) {
      // Immediately clear previously projected weights on withdrawal (only if UPDATE succeeded).
      stmts.push(
        this.db
          .prepare(
            `UPDATE workout_summaries
             SET weights_json = NULL
             WHERE tenant_id = ? AND user_id = ?
               AND EXISTS (
                 SELECT 1 FROM users u
                 WHERE u.tenant_id = ? AND u.id = ? AND u.show_weights_public = 0 AND u.deleted_at IS NULL
               )`,
          )
          .bind(v.tenantId, v.userId, v.tenantId, v.userId),
      )
    }

    stmts.push(
      this.db
        .prepare(`${OWNER_SELECT_SQL} WHERE u.tenant_id = ? AND u.id = ? AND u.deleted_at IS NULL`)
        .bind(v.tenantId, v.userId),
    )

    let results
    try {
      results = await this.db.batch<UserRow>(stmts)
    } catch (err) {
      if (isUniqueError(err)) throw new RepoError('CONFLICT', 'That username is unavailable.')
      throw new RepoError('UNAVAILABLE', 'Could not update account.')
    }

    const updateChanges = Number(results[0]?.meta?.changes ?? 0)
    const updatedRow = results[results.length - 1]?.results?.[0]
    if (!updatedRow) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (updateChanges === 0) {
      if (patch.expectedPrivacyVersion !== undefined) {
        throw new RepoError('CONFLICT', 'Privacy settings changed on another device. Refresh and try again.')
      }
      if (patch.username !== undefined) {
        throw new RepoError('CONFLICT', 'That username is unavailable.')
      }
    }

    if (needsConsistencyRefresh) {
      await this.refreshConsistency(v, nowMs)
    }
    return toProfile(updatedRow)
  }

  async deleteAccount(
    v: Viewer,
    subjectHash: string,
    usernameHash: string,
    nowMs: number = this.now(),
  ): Promise<{ deleted: boolean; memberNumber: number | null }> {
    const existing = await this.readActiveUser(v)
    if (!existing) return { deleted: false, memberNumber: null }

    const cleanSubHash = subjectHash.trim()
    const cleanUserHash = usernameHash.trim()
    if (!cleanSubHash || !cleanUserHash) throw new RepoError('VALIDATION', 'Missing hashes for erasure ledger.')
    const memberNumber = Number(existing.member_number)
    const reservedUntil = nowMs + USERNAME_RESERVATION_TTL_MS

    // Child-before-parent erasure keeps PRAGMA foreign_keys = ON clean, quarantines handle hash for 90 days,
    // and leaves tenant_counters.last_member untouched so deleted member numbers are never reissued.
    await this.db.batch([
      this.db
        .prepare(
          `DELETE FROM comment_likes
           WHERE tenant_id = ? AND (
             user_id = ?
             OR comment_id IN (
               SELECT c.id FROM comments c
               WHERE c.tenant_id = ? AND (
                 c.user_id = ?
                 OR c.checkin_id IN (SELECT ch.id FROM checkins ch WHERE ch.tenant_id = ? AND ch.user_id = ?)
               )
             )
           )`,
        )
        .bind(v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.userId),
      this.db
        .prepare(
          `DELETE FROM likes
           WHERE tenant_id = ? AND (
             user_id = ?
             OR checkin_id IN (SELECT id FROM checkins WHERE tenant_id = ? AND user_id = ?)
           )`,
        )
        .bind(v.tenantId, v.userId, v.tenantId, v.userId),
      this.db.prepare('UPDATE reports SET reporter_id = NULL WHERE tenant_id = ? AND reporter_id = ?').bind(v.tenantId, v.userId),
      this.db
        .prepare(
          `DELETE FROM reports
           WHERE tenant_id = ? AND (
             checkin_id IN (SELECT id FROM checkins WHERE tenant_id = ? AND user_id = ?)
             OR comment_id IN (
               SELECT c.id FROM comments c
               WHERE c.tenant_id = ? AND (
                 c.user_id = ?
                 OR c.checkin_id IN (SELECT ch.id FROM checkins ch WHERE ch.tenant_id = ? AND ch.user_id = ?)
               )
             )
           )`,
        )
        .bind(v.tenantId, v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.userId),
      this.db
        .prepare('UPDATE account_reports SET reporter_id = NULL WHERE tenant_id = ? AND reporter_id = ?')
        .bind(v.tenantId, v.userId),
      this.db
        .prepare('DELETE FROM account_reports WHERE tenant_id = ? AND target_user_id = ?')
        .bind(v.tenantId, v.userId),
      this.db
        .prepare(
          `DELETE FROM comments
           WHERE tenant_id = ? AND parent_comment_id IS NOT NULL AND (
             user_id = ?
             OR checkin_id IN (SELECT id FROM checkins WHERE tenant_id = ? AND user_id = ?)
             OR parent_comment_id IN (SELECT id FROM comments WHERE tenant_id = ? AND user_id = ?)
           )`,
        )
        .bind(v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.userId),
      this.db
        .prepare(
          `DELETE FROM comments
           WHERE tenant_id = ? AND (
             user_id = ?
             OR checkin_id IN (SELECT id FROM checkins WHERE tenant_id = ? AND user_id = ?)
           )`,
        )
        .bind(v.tenantId, v.userId, v.tenantId, v.userId),
      this.db.prepare('DELETE FROM checkins WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM workout_summaries WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM user_routines WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM user_consistency WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM workouts WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM receipts WHERE tenant_id = ? AND actor_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM blocks WHERE tenant_id = ? AND (actor_id = ? OR other_id = ?)').bind(v.tenantId, v.userId, v.userId),
      this.db.prepare('DELETE FROM follows WHERE tenant_id = ? AND (follower_id = ? OR followee_id = ?)').bind(v.tenantId, v.userId, v.userId),
      this.db
        .prepare(
          `INSERT INTO username_reservations (id, tenant_id, username_hash, reserved_until)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(tenant_id, username_hash) DO UPDATE SET reserved_until = excluded.reserved_until`,
        )
        .bind(crypto.randomUUID(), v.tenantId, cleanUserHash, reservedUntil),
      this.db
        .prepare(
          `INSERT INTO deletion_ledger (id, tenant_id, user_id, subject_hash, member_number, username_hash, username_reserved_until, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), v.tenantId, v.userId, cleanSubHash, memberNumber, cleanUserHash, reservedUntil, nowMs),
      this.db.prepare('DELETE FROM users WHERE tenant_id = ? AND id = ?').bind(v.tenantId, v.userId),
    ])

    return { deleted: true, memberNumber }
  }

  async sync(m: Mutation, change: WorkoutSyncInput): Promise<Receipt> {
    this.assertUuid(m.tenantId, 'tenantId')
    this.assertUuid(m.userId, 'userId')
    this.assertUuid(change.id, 'workout.id')
    if (!m.key || m.key.length > 128) throw new RepoError('VALIDATION', 'Invalid idempotency key.')
    if (!m.requestHash || m.requestHash.length > 128) throw new RepoError('VALIDATION', 'Invalid request hash.')
    if (!Number.isInteger(change.revision) || change.revision < 1) {
      throw new RepoError('VALIDATION', 'Workout revision must be a positive integer.')
    }
    if (!Number.isFinite(change.finishedAt) || change.finishedAt <= 0) {
      throw new RepoError('VALIDATION', 'Workout finishedAt must be a valid epoch timestamp.')
    }
    if (change.privateJson !== null && (typeof change.privateJson !== 'string' || utf8Bytes(change.privateJson) > MAX_PRIVATE_JSON_BYTES)) {
      throw new RepoError('VALIDATION', 'Workout payload exceeds size limit.')
    }

    const user = await this.readActiveUser(m)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (user.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }

    const priorReceipt = await this.findReceipt(m, 'sync', m.key)
    if (priorReceipt) return this.replayReceiptOrThrow(priorReceipt, m.requestHash)

    const nowMs = this.now()
    const deletedAt = change.deleted ? nowMs : null
    const privateJson = change.deleted ? null : change.privateJson
    const receiptId = crypto.randomUUID()
    const allowWeights = Number(user.show_weights_public) === 1
    const cleanSummary = !change.deleted && change.summary ? sanitizeSummary(change.summary, allowWeights) : null

    const stmts: D1PreparedStatement[] = [
      this.db
        .prepare(
          `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
           VALUES (
             ?, ?, ?, 'sync', ?, ?, ?,
             CASE
               WHEN EXISTS (
                 SELECT 1 FROM users
                 WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL AND cloud_sync_opt_in_at IS NOT NULL
               )
               AND NOT EXISTS (
                 SELECT 1 FROM workouts
                 WHERE id = ? AND (tenant_id <> ? OR user_id <> ? OR revision >= ?)
               )
               THEN 200
               ELSE NULL
             END,
             ?
           )`,
        )
        .bind(
          receiptId,
          m.tenantId,
          m.userId,
          m.key,
          m.requestHash,
          change.id,
          m.tenantId,
          m.userId,
          change.id,
          m.tenantId,
          m.userId,
          change.revision,
          nowMs,
        ),
      this.db
        .prepare(
          `INSERT INTO workouts (id, tenant_id, user_id, revision, finished_at, updated_at, private_json, deleted_at)
           VALUES (
             ?, ?, ?, ?, ?,
             CASE
               WHEN COALESCE((SELECT MAX(updated_at) FROM workouts WHERE tenant_id = ? AND user_id = ?), 0) >= ?
               THEN (SELECT MAX(updated_at) FROM workouts WHERE tenant_id = ? AND user_id = ?) + 1
               ELSE ?
             END,
             ?, ?
           )
           ON CONFLICT(id) DO UPDATE SET
             revision = excluded.revision,
             finished_at = excluded.finished_at,
             updated_at = excluded.updated_at,
             private_json = excluded.private_json,
             deleted_at = excluded.deleted_at
           WHERE workouts.tenant_id = excluded.tenant_id
             AND workouts.user_id = excluded.user_id
             AND excluded.revision > workouts.revision`,
        )
        .bind(
          change.id,
          m.tenantId,
          m.userId,
          change.revision,
          Math.trunc(change.finishedAt),
          m.tenantId,
          m.userId,
          nowMs,
          m.tenantId,
          m.userId,
          nowMs,
          privateJson,
          deletedAt,
        ),
    ]

    if (cleanSummary) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO workout_summaries (
               id, tenant_id, user_id, workout_id, revision, finished_at, day_iso,
               routine_name, duration_min, sets_count, pr_count, exercises_json, weights_json, updated_at
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(tenant_id, user_id, workout_id) DO UPDATE SET
               revision = excluded.revision,
               finished_at = excluded.finished_at,
               day_iso = excluded.day_iso,
               routine_name = excluded.routine_name,
               duration_min = excluded.duration_min,
               sets_count = excluded.sets_count,
               pr_count = excluded.pr_count,
               exercises_json = excluded.exercises_json,
               weights_json = excluded.weights_json,
               updated_at = excluded.updated_at
             WHERE excluded.revision > workout_summaries.revision`,
          )
          .bind(
            crypto.randomUUID(),
            m.tenantId,
            m.userId,
            change.id,
            change.revision,
            Math.trunc(change.finishedAt),
            cleanSummary.dayIso,
            cleanSummary.routineName,
            cleanSummary.durationMin,
            cleanSummary.setsCount,
            cleanSummary.prCount,
            cleanSummary.exercisesJson,
            cleanSummary.weightsJson,
            nowMs,
          ),
      )
    } else {
      // Tombstone or workout without sharing summary immediately clears any stale summary projection.
      stmts.push(
        this.db
          .prepare('DELETE FROM workout_summaries WHERE tenant_id = ? AND user_id = ? AND workout_id = ?')
          .bind(m.tenantId, m.userId, change.id),
      )
    }

    try {
      await this.db.batch(stmts)
      await this.refreshConsistency(m, nowMs)
      return { id: change.id, status: 200, replayed: false }
    } catch (err) {
      if (isUniqueError(err)) {
        const currentUser = await this.readActiveUser(m)
        if (!currentUser) throw new RepoError('NOT_FOUND', 'Account not found.')
        if (currentUser.cloud_sync_opt_in_at === null) throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
        const raced = await this.findReceipt(m, 'sync', m.key)
        if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
      }
      if (isNotNullPreconditionError(err)) {
        const ownerRow = await this.db
          .prepare('SELECT tenant_id, user_id, revision FROM workouts WHERE id = ?')
          .bind(change.id)
          .first<{ tenant_id: string; user_id: string; revision: number }>()
        if (ownerRow && (ownerRow.tenant_id !== m.tenantId || ownerRow.user_id !== m.userId)) {
          throw new RepoError('NOT_FOUND', 'Resource not found.')
        }
        if (ownerRow && Number(ownerRow.revision) >= change.revision) {
          throw new RepoError('CONFLICT', `Stale workout revision (server has ${ownerRow.revision}).`)
        }
        const refreshed = await this.readActiveUser(m)
        if (!refreshed) throw new RepoError('NOT_FOUND', 'Account not found.')
        if (refreshed.cloud_sync_opt_in_at === null) {
          throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
        }
      }
      if (err instanceof RepoError) throw err
      throw new RepoError('UNAVAILABLE', 'Workout sync failed.')
    }
  }

  async syncRoutine(m: Mutation, input: RoutineSyncInput): Promise<Receipt> {
    this.assertUuid(m.tenantId, 'tenantId')
    this.assertUuid(m.userId, 'userId')
    this.assertUuid(input.id, 'routine.id')
    if (!m.key || m.key.length > 128) throw new RepoError('VALIDATION', 'Invalid idempotency key.')
    if (!Number.isInteger(input.revision) || input.revision < 1) {
      throw new RepoError('VALIDATION', 'Routine revision must be a positive integer.')
    }

    const user = await this.readActiveUser(m)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (user.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }

    const prior = await this.findReceipt(m, 'sync:routine', m.key)
    if (prior) return this.replayReceiptOrThrow(prior, m.requestHash)

    const nowMs = this.now()
    const deletedAt = input.deleted ? nowMs : null
    const cleanName = sanitizeSharedLabel(input.name, 40, 'Routine')
    const slotsJson = input.deleted ? '[]' : sanitizeRoutineSlots(input.slots)
    const receiptId = crypto.randomUUID()

    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
             VALUES (
               ?, ?, ?, 'sync:routine', ?, ?, ?,
               CASE
                 WHEN EXISTS (
                   SELECT 1 FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL AND cloud_sync_opt_in_at IS NOT NULL
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM user_routines WHERE id = ? AND (tenant_id <> ? OR user_id <> ? OR revision >= ?)
                 )
                 THEN 200
                 ELSE NULL
               END,
               ?
             )`,
          )
          .bind(
            receiptId,
            m.tenantId,
            m.userId,
            m.key,
            m.requestHash,
            input.id,
            m.tenantId,
            m.userId,
            input.id,
            m.tenantId,
            m.userId,
            input.revision,
            nowMs,
          ),
        this.db
          .prepare(
            `INSERT INTO user_routines (id, tenant_id, user_id, revision, name, slots_json, updated_at, deleted_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               revision = excluded.revision,
               name = excluded.name,
               slots_json = excluded.slots_json,
               updated_at = excluded.updated_at,
               deleted_at = excluded.deleted_at
             WHERE user_routines.tenant_id = excluded.tenant_id
               AND user_routines.user_id = excluded.user_id
               AND excluded.revision > user_routines.revision`,
          )
          .bind(input.id, m.tenantId, m.userId, input.revision, cleanName, slotsJson, nowMs, deletedAt),
      ])
      return { id: input.id, status: 200, replayed: false }
    } catch (err) {
      if (isUniqueError(err)) {
        const raced = await this.findReceipt(m, 'sync:routine', m.key)
        if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
      }
      if (isNotNullPreconditionError(err)) {
        const ownerRow = await this.db
          .prepare('SELECT tenant_id, user_id, revision FROM user_routines WHERE id = ?')
          .bind(input.id)
          .first<{ tenant_id: string; user_id: string; revision: number }>()
        if (ownerRow && (ownerRow.tenant_id !== m.tenantId || ownerRow.user_id !== m.userId)) {
          throw new RepoError('NOT_FOUND', 'Resource not found.')
        }
        if (ownerRow && Number(ownerRow.revision) >= input.revision) {
          throw new RepoError('CONFLICT', `Stale routine revision (server has ${ownerRow.revision}).`)
        }
        throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
      }
      if (err instanceof RepoError) throw err
      throw new RepoError('UNAVAILABLE', 'Routine sync failed.')
    }
  }

  async changes(v: Viewer, after: Cursor | null, limit: number = DEFAULT_SYNC_PAGE_LIMIT): Promise<Page<Workout>> {
    const user = await this.readActiveUser(v)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (user.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }
    const pageLimit = Math.min(100, Math.max(1, Math.trunc(limit)))

    const res = after
      ? await this.db
          .prepare(
            `SELECT id, revision, finished_at, updated_at, private_json, deleted_at
             FROM workouts
             WHERE tenant_id = ? AND user_id = ?
               AND (updated_at > ? OR (updated_at = ? AND id > ?))
             ORDER BY updated_at ASC, id ASC
             LIMIT ?`,
          )
          .bind(v.tenantId, v.userId, after.timeMs, after.timeMs, this.assertUuid(after.id, 'cursor.id'), pageLimit + 1)
          .all<WorkoutRow>()
      : await this.db
          .prepare(
            `SELECT id, revision, finished_at, updated_at, private_json, deleted_at
             FROM workouts
             WHERE tenant_id = ? AND user_id = ?
             ORDER BY updated_at ASC, id ASC
             LIMIT ?`,
          )
          .bind(v.tenantId, v.userId, pageLimit + 1)
          .all<WorkoutRow>()

    const rows = res.results ?? []
    const hasMore = rows.length > pageLimit
    const slice = hasMore ? rows.slice(0, pageLimit) : rows
    const items: Workout[] = slice.map((r) => ({
      id: r.id,
      revision: Number(r.revision),
      finishedAt: Number(r.finished_at),
      updatedAt: Number(r.updated_at),
      privateJson: r.private_json,
      deletedAt: r.deleted_at === null ? null : Number(r.deleted_at),
    }))
    const last = items[items.length - 1]
    return {
      items,
      next: hasMore && last ? { timeMs: last.updatedAt, id: last.id } : null,
    }
  }

  /**
   * Decision 2.A: Covering B-tree prefix search on users_search for Public accounts;
   * Private accounts appear ONLY on exact full @username match as a minimal stub (zero displayName/founding/stats).
   */
  async searchUsers(v: Viewer, prefixLower: string): Promise<SearchResult[]> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    const q = parseSearchPrefix(prefixLower)
    if (!q) throw new RepoError('VALIDATION', 'Enter at least 3 handle characters to search.')
    const qHi = `${q}{`

    interface SearchRow {
      username: string
      username_lower: string
      visibility: Visibility
      display_name: string
      member_number: number
      rel: 'none' | 'pending' | 'following'
    }

    const res = await this.db
      .prepare(
        `SELECT
           u.username, u.username_lower, u.visibility, u.display_name, u.member_number,
           COALESCE((
             SELECT CASE
               WHEN f.status = 'accepted' AND f.grant_epoch = 0 THEN 'following'
               WHEN u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted') THEN 'following'
               WHEN u.visibility = 'private' AND f.grant_epoch = u.audience_epoch AND f.status = 'pending' THEN 'pending'
               ELSE 'none'
             END
             FROM follows f
             WHERE f.tenant_id = u.tenant_id AND f.follower_id = ? AND f.followee_id = u.id
           ), 'none') AS rel
         FROM users u
         WHERE u.tenant_id = ?
           AND u.deleted_at IS NULL
           AND u.username_lower >= ?
           AND u.username_lower < ?
           AND u.id <> ?
           AND (u.visibility = 'public' OR u.username_lower = ?)
           AND EXISTS (SELECT 1 FROM users v WHERE v.tenant_id = ? AND v.id = ? AND v.deleted_at IS NULL)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = ? AND b.other_id = u.id)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = u.id AND b.other_id = ?)
         ORDER BY CASE WHEN u.username_lower = ? THEN 0 ELSE 1 END, u.username_lower ASC
         LIMIT 10`,
      )
      .bind(
        v.userId,
        v.tenantId,
        q,
        qHi,
        v.userId,
        q,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
        q,
      )
      .all<SearchRow>()

    return (res.results ?? []).map((r): SearchResult => {
      if (r.visibility === 'private') {
        return {
          username: r.username,
          visibility: 'private',
          relationship: r.rel,
        }
      }
      const memberNumber = Number(r.member_number)
      return {
        username: r.username,
        visibility: 'public',
        displayName: r.display_name,
        memberNumber,
        isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
        relationship: r.rel,
      }
    })
  }

  /**
   * P0 Fix #2: Single atomic db.batch() combining target resolution, authorization predicates,
   * consistency stats, shareable routines, and recent allowlisted workout summaries.
   * Conceals missing, deleted, cross-tenant, and blocked (either direction) accounts identically as null (404).
   */
  async viewProfile(v: Viewer, usernameLower: string, asOther = false): Promise<ProfileView | null> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    const parsed = parseUsernameSyntax(usernameLower)
    if (!parsed) return null
    const lower = parsed.lower
    const previewAsOther = asOther ? 1 : 0

    interface TargetHeaderRow {
      id: string
      username: string
      display_name: string
      member_number: number
      visibility: Visibility
      show_weights_public: number
      cloud_sync_opt_in_at: number | null
      profile_sharing_opt_in_at: number | null
      audience_epoch: number
      is_self: number
      edge_id: string | null
      relationship: FollowRelationship
      is_authorized: number
      is_mutual: number
      streak_weeks: number | null
      adherence_pct: number | null
      workouts_28d: number | null
      workouts_total: number | null
      this_week_workouts: number | null
      weekly_target: number | null
    }

    interface RoutineRow {
      id: string
      name: string
      slots_json: string
      updated_at: number
    }

    interface SummaryRow {
      workout_id: string
      day_iso: string
      routine_name: string
      duration_min: number
      sets_count: number
      pr_count: number
      exercises_json: string
      weights_json: string | null
    }

    const authPredicate = `
      (
        (u.id = ? AND ? = 0)
        OR (
          u.cloud_sync_opt_in_at IS NOT NULL
          AND u.profile_sharing_opt_in_at IS NOT NULL
          AND (
            u.visibility = 'public'
            OR EXISTS (
              SELECT 1 FROM follows fa
              WHERE fa.tenant_id = u.tenant_id AND fa.follower_id = ? AND fa.followee_id = u.id
                AND fa.status = 'accepted' AND fa.grant_epoch = 0
            )
          )
        )
      )
    `

    const results = await this.db.batch([
      // 1. Target identity + relationship + precomputed consistency
      this.db
        .prepare(
          `SELECT
             u.id, u.username, u.display_name, u.member_number, u.visibility, u.show_weights_public,
             u.cloud_sync_opt_in_at, u.profile_sharing_opt_in_at, u.audience_epoch,
             CASE WHEN u.id = ? AND ? = 0 THEN 1 ELSE 0 END AS is_self,
             f.id AS edge_id,
             CASE
               WHEN u.id = ? AND ? = 0 THEN 'self'
               WHEN f.status = 'accepted' AND f.grant_epoch = 0 THEN 'following'
               WHEN u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted') THEN 'following'
               WHEN u.visibility = 'private' AND f.grant_epoch = u.audience_epoch AND f.status = 'pending' THEN 'pending'
               ELSE 'none'
             END AS relationship,
             CASE WHEN ${authPredicate} THEN 1 ELSE 0 END AS is_authorized,
             CASE
               WHEN u.id = ? THEN 0
               WHEN EXISTS (
                 SELECT 1 FROM follows fb
                 WHERE fb.tenant_id = u.tenant_id AND fb.follower_id = u.id AND fb.followee_id = ?
                   AND (
                     (fb.status = 'accepted' AND fb.grant_epoch = 0)
                     OR (v.visibility = 'public' AND fb.grant_epoch = v.audience_epoch AND fb.status IN ('pending', 'accepted'))
                   )
               ) AND (
                 (f.status = 'accepted' AND f.grant_epoch = 0)
                 OR (u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted'))
               )
               THEN 1 ELSE 0
             END AS is_mutual,
             uc.streak_weeks, uc.adherence_pct, uc.workouts_28d, uc.workouts_total, uc.this_week_workouts, uc.weekly_target
           FROM users u
           JOIN users v ON v.tenant_id = u.tenant_id AND v.id = ? AND v.deleted_at IS NULL
           LEFT JOIN follows f ON f.tenant_id = u.tenant_id AND f.follower_id = ? AND f.followee_id = u.id
           LEFT JOIN user_consistency uc ON uc.tenant_id = u.tenant_id AND uc.user_id = u.id
           WHERE u.tenant_id = ? AND u.username_lower = ? AND u.deleted_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = ? AND b.other_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = u.id AND b.other_id = ?)`,
        )
        .bind(
          v.userId,
          previewAsOther,
          v.userId,
          previewAsOther,
          v.userId,
          previewAsOther,
          v.userId,
          v.userId,
          v.userId,
          v.userId,
          v.userId,
          v.tenantId,
          lower,
          v.userId,
          v.userId,
        ),
      // 2. Authorized shareable routines (repeats full ACL inside SQL!)
      this.db
        .prepare(
          `SELECT r.id, r.name, r.slots_json, r.updated_at
           FROM user_routines r
           JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id AND u.deleted_at IS NULL
           WHERE u.tenant_id = ? AND u.username_lower = ? AND r.deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM users v WHERE v.tenant_id = u.tenant_id AND v.id = ? AND v.deleted_at IS NULL)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = ? AND b.other_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = u.id AND b.other_id = ?)
             AND ${authPredicate}
           ORDER BY r.updated_at DESC, r.id ASC
           LIMIT 12`,
        )
        .bind(v.tenantId, lower, v.userId, v.userId, v.userId, v.userId, previewAsOther, v.userId),
      // 3. Authorized recent 10 workout summaries (repeats full ACL + SQL-level weights masking!)
      this.db
        .prepare(
          `SELECT
             s.workout_id, s.day_iso, s.routine_name, s.duration_min, s.sets_count, s.pr_count, s.exercises_json,
             CASE WHEN u.show_weights_public = 1 THEN s.weights_json ELSE NULL END AS weights_json
           FROM workout_summaries s
           JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id AND u.deleted_at IS NULL
           WHERE u.tenant_id = ? AND u.username_lower = ?
             AND EXISTS (SELECT 1 FROM users v WHERE v.tenant_id = u.tenant_id AND v.id = ? AND v.deleted_at IS NULL)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = ? AND b.other_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND b.actor_id = u.id AND b.other_id = ?)
             AND ${authPredicate}
           ORDER BY s.finished_at DESC, s.id DESC
           LIMIT 10`,
        )
        .bind(v.tenantId, lower, v.userId, v.userId, v.userId, v.userId, previewAsOther, v.userId),
    ])

    const header = (results[0]?.results?.[0] as unknown as TargetHeaderRow | undefined) ?? null
    if (!header) return null

    // Unauthorized Private viewer gets strict minimal stub (zero displayName, founding, stats, routines, or workouts).
    if (Number(header.is_authorized) !== 1) {
      return {
        kind: 'private',
        username: header.username,
        relationship: header.relationship === 'pending' ? 'pending' : 'none',
        edgeId: header.relationship === 'pending' ? header.edge_id : null,
      }
    }

    const memberNumber = Number(header.member_number)
    const showWeights = Number(header.show_weights_public) === 1
    const routines: SharedRoutineView[] = ((results[1]?.results ?? []) as unknown as RoutineRow[]).map((r) => ({
      id: r.id,
      name: r.name,
      slots: JSON.parse(r.slots_json) as SharedRoutineSlot[],
      updatedAt: Number(r.updated_at),
    }))
    const recentWorkouts: SharedWorkoutView[] = ((results[2]?.results ?? []) as unknown as SummaryRow[]).map((s) => {
      const rawEx = JSON.parse(s.exercises_json) as SharedExerciseSummary[]
      const exercises = showWeights ? rawEx : rawEx.map(({ name, setsCount }) => ({ name, setsCount }))
      return {
        id: s.workout_id,
        dayIso: s.day_iso,
        routineName: s.routine_name,
        durationMin: Number(s.duration_min),
        setsCount: Number(s.sets_count),
        prCount: Number(s.pr_count),
        exercises,
        weightsKg: showWeights && s.weights_json ? (JSON.parse(s.weights_json) as number[]) : null,
      }
    })

    const consistency: ConsistencyMetrics | null =
      header.streak_weeks !== null
        ? {
            streakWeeks: Number(header.streak_weeks),
            adherencePct: Number(header.adherence_pct ?? 0),
            workouts28d: Number(header.workouts_28d ?? 0),
            workoutsTotal: Number(header.workouts_total ?? 0),
            thisWeekWorkouts: Number(header.this_week_workouts ?? 0),
            weeklyTarget: Number(header.weekly_target ?? 1),
          }
        : null

    return {
      kind: 'shared',
      username: header.username,
      displayName: header.display_name,
      memberNumber,
      isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
      visibility: header.visibility,
      relationship: header.relationship,
      isMutual: Number(header.is_mutual) === 1,
      edgeId: header.edge_id,
      showWeightsPublic: showWeights,
      consistency,
      routines,
      recentWorkouts,
    }
  }

  async follow(m: Mutation, instruction: FollowInstruction): Promise<Receipt> {
    this.assertUuid(m.tenantId, 'tenantId')
    this.assertUuid(m.userId, 'userId')
    if (!m.key || m.key.length < 8 || m.key.length > 128) throw new RepoError('VALIDATION', 'Invalid idempotency key.')
    if (!m.requestHash || m.requestHash.length > 128) throw new RepoError('VALIDATION', 'Invalid request hash.')

    const actor = await this.readActiveUser(m)
    if (!actor) throw new RepoError('NOT_FOUND', 'Account not found.')

    const op = `follow:${instruction.action}`
    const prior = await this.findReceipt(m, op, m.key)
    if (prior) return this.replayReceiptOrThrow(prior, m.requestHash)

    const nowMs = this.now()
    const receiptId = crypto.randomUUID()

    if (instruction.action === 'follow') {
      const parsed = parseUsernameSyntax(instruction.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Invalid username.')

      const target = await this.db
        .prepare(
          `SELECT u.id, u.visibility, u.audience_epoch,
                  f.id AS existing_edge_id, f.status AS existing_status, f.grant_epoch AS existing_grant_epoch
           FROM users u
           LEFT JOIN follows f ON f.tenant_id = u.tenant_id AND f.follower_id = ? AND f.followee_id = u.id
           WHERE u.tenant_id = ? AND u.username_lower = ? AND u.deleted_at IS NULL AND u.id <> ?
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = u.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?)))`,
        )
        .bind(m.userId, m.tenantId, parsed.lower, m.userId, m.userId, m.userId)
        .first<{
          id: string
          visibility: Visibility
          audience_epoch: number
          existing_edge_id: string | null
          existing_status: string | null
          existing_grant_epoch: number | null
        }>()
      if (!target) throw new RepoError('NOT_FOUND', 'Account not found.')

      const alreadyActive =
        target.existing_edge_id !== null &&
        (target.existing_status === 'accepted' || target.existing_status === 'pending') &&
        (Number(target.existing_grant_epoch) === 0 || Number(target.existing_grant_epoch) === Number(target.audience_epoch))
      const newEdgeId = alreadyActive && target.existing_edge_id ? target.existing_edge_id : crypto.randomUUID()
      const expectedStatus = alreadyActive
        ? target.existing_status === 'accepted'
          ? 200
          : 201
        : target.visibility === 'public'
          ? 200
          : 201

      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM users u
                     WHERE u.tenant_id = ? AND u.id = ? AND u.deleted_at IS NULL AND u.id <> ?
                   )
                   AND NOT EXISTS (
                     SELECT 1 FROM blocks b
                     WHERE b.tenant_id = ? AND ((b.actor_id = ? AND b.other_id = ?) OR (b.actor_id = ? AND b.other_id = ?))
                   )
                   THEN ?
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(
              receiptId,
              m.tenantId,
              m.userId,
              op,
              m.key,
              m.requestHash,
              newEdgeId,
              m.tenantId,
              target.id,
              m.userId,
              m.tenantId,
              m.userId,
              target.id,
              target.id,
              m.userId,
              expectedStatus,
              nowMs,
            ),
          // Visibility & audience_epoch are read inside SQL; active edges are NOT demoted!
          this.db
            .prepare(
              `INSERT INTO follows (id, tenant_id, follower_id, followee_id, status, grant_epoch, updated_at)
               SELECT
                 ?, ?, ?, u.id,
                 CASE WHEN u.visibility = 'public' THEN 'accepted' ELSE 'pending' END,
                 u.audience_epoch,
                 ?
               FROM users u
               WHERE u.tenant_id = ? AND u.id = ? AND u.deleted_at IS NULL AND u.id <> ?
                 AND NOT EXISTS (
                   SELECT 1 FROM blocks b
                   WHERE b.tenant_id = u.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?))
                 )
               ON CONFLICT(tenant_id, follower_id, followee_id) DO UPDATE SET
                 id = excluded.id,
                 status = excluded.status,
                 grant_epoch = excluded.grant_epoch,
                 updated_at = excluded.updated_at
               WHERE follows.status = 'removed'
                  OR (follows.grant_epoch > 0 AND follows.grant_epoch <> excluded.grant_epoch)`,
            )
            .bind(newEdgeId, m.tenantId, m.userId, nowMs, m.tenantId, target.id, m.userId, m.userId, m.userId),
        ])
        return { id: newEdgeId, status: expectedStatus, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Account not found.')
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not follow account.')
      }
    }

    if (instruction.action === 'approve' || instruction.action === 'decline') {
      const edgeId = this.assertUuid(instruction.edgeId, 'edgeId')
      const isApprove = instruction.action === 'approve'

      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM follows f
                     JOIN users owner ON owner.tenant_id = f.tenant_id AND owner.id = f.followee_id
                       AND owner.visibility = 'private' AND owner.deleted_at IS NULL
                     JOIN users req ON req.tenant_id = f.tenant_id AND req.id = f.follower_id AND req.deleted_at IS NULL
                     WHERE f.tenant_id = ? AND f.id = ? AND f.followee_id = ?
                       AND f.status = 'pending' AND f.grant_epoch = owner.audience_epoch
                       AND NOT EXISTS (
                         SELECT 1 FROM blocks b
                         WHERE b.tenant_id = f.tenant_id
                           AND ((b.actor_id = f.followee_id AND b.other_id = f.follower_id) OR (b.actor_id = f.follower_id AND b.other_id = f.followee_id))
                       )
                   )
                   THEN 200
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, edgeId, m.tenantId, edgeId, m.userId, nowMs),
          this.db
            .prepare(
              isApprove
                ? `UPDATE follows
                   SET status = 'accepted', grant_epoch = 0, updated_at = ?
                   WHERE tenant_id = ? AND id = ? AND followee_id = ? AND status = 'pending'`
                : `UPDATE follows
                   SET status = 'removed', grant_epoch = 1, updated_at = ?
                   WHERE tenant_id = ? AND id = ? AND followee_id = ? AND status = 'pending'`,
            )
            .bind(nowMs, m.tenantId, edgeId, m.userId),
        ])
        return { id: edgeId, status: 200, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Follow request not found.')
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not update follow request.')
      }
    }

    if (instruction.action === 'unfollow' || instruction.action === 'removeFollower') {
      const edgeId = this.assertUuid(instruction.edgeId, 'edgeId')
      const actorColumn = instruction.action === 'unfollow' ? 'follower_id' : 'followee_id'

      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM follows
                     WHERE tenant_id = ? AND id = ? AND ${actorColumn} = ? AND status IN ('pending', 'accepted')
                   )
                   THEN 200
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, edgeId, m.tenantId, edgeId, m.userId, nowMs),
          this.db
            .prepare(
              `UPDATE follows
               SET status = 'removed', grant_epoch = 1, updated_at = ?
               WHERE tenant_id = ? AND id = ? AND ${actorColumn} = ? AND status IN ('pending', 'accepted')`,
            )
            .bind(nowMs, m.tenantId, edgeId, m.userId),
        ])
        return { id: edgeId, status: 200, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Relationship not found.')
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not update relationship.')
      }
    }

    if (instruction.action === 'block') {
      const parsed = parseUsernameSyntax(instruction.username)
      if (!parsed) throw new RepoError('VALIDATION', 'Invalid username.')

      const target = await this.db
        .prepare('SELECT id FROM users WHERE tenant_id = ? AND username_lower = ? AND deleted_at IS NULL AND id <> ?')
        .bind(m.tenantId, parsed.lower, m.userId)
        .first<{ id: string }>()
      if (!target) throw new RepoError('NOT_FOUND', 'Account not found.')

      const blockId = crypto.randomUUID()
      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL AND id <> ?)
                   THEN 200
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, blockId, m.tenantId, target.id, m.userId, nowMs),
          this.db
            .prepare('INSERT OR IGNORE INTO blocks (id, tenant_id, actor_id, other_id, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(blockId, m.tenantId, m.userId, target.id, nowMs),
          // Atomically sever directed follows in BOTH directions.
          this.db
            .prepare(
              `UPDATE follows
               SET status = 'removed', grant_epoch = 1, updated_at = ?
               WHERE tenant_id = ?
                 AND ((follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?))`,
            )
            .bind(nowMs, m.tenantId, m.userId, target.id, target.id, m.userId),
        ])
        return { id: blockId, status: 200, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Account not found.')
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not block user.')
      }
    }

    if (instruction.action !== 'unblock') {
      throw new RepoError('VALIDATION', 'Unsupported follow action.')
    }

    // unblock: removes only the actor's block row; never restores prior follows.
    const blockId = this.assertUuid(instruction.blockId, 'blockId')
    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
             VALUES (
               ?, ?, ?, ?, ?, ?, ?,
               CASE
                 WHEN EXISTS (SELECT 1 FROM blocks WHERE tenant_id = ? AND id = ? AND actor_id = ?)
                 THEN 200
                 ELSE NULL
               END,
               ?
             )`,
          )
          .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, blockId, m.tenantId, blockId, m.userId, nowMs),
        this.db.prepare('DELETE FROM blocks WHERE tenant_id = ? AND id = ? AND actor_id = ?').bind(m.tenantId, blockId, m.userId),
      ])
      return { id: blockId, status: 200, replayed: false }
    } catch (err) {
      if (isUniqueError(err)) {
        const raced = await this.findReceipt(m, op, m.key)
        if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
      }
      if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Block not found.')
      if (err instanceof RepoError) throw err
      throw new RepoError('UNAVAILABLE', 'Could not unblock user.')
    }
  }

  async listFollows(
    v: Viewer,
    scope: Exclude<FollowScope, 'blocked'>,
    before: Cursor | null,
    limit = 30,
  ): Promise<Page<FollowSummaryItem>> {
    const actor = await this.readActiveUser(v)
    if (!actor) throw new RepoError('NOT_FOUND', 'Account not found.')
    const pageLimit = Math.min(50, Math.max(1, Math.trunc(limit)))
    const cursorClause = before ? 'AND (f.updated_at < ? OR (f.updated_at = ? AND f.id < ?))' : ''

    interface FollowRow {
      edge_id: string
      username: string
      display_name: string
      member_number: number
      visibility: Visibility
      is_mutual: number
      updated_at: number
    }

    let sql: string
    const params: unknown[] = []

    if (scope === 'following') {
      sql = `
        SELECT
          f.id AS edge_id, u.username, u.display_name, u.member_number, u.visibility, f.updated_at,
          CASE WHEN EXISTS (
            SELECT 1 FROM follows rev
            WHERE rev.tenant_id = f.tenant_id AND rev.follower_id = u.id AND rev.followee_id = ?
              AND (
                (rev.status = 'accepted' AND rev.grant_epoch = 0)
                OR (me.visibility = 'public' AND rev.grant_epoch = me.audience_epoch AND rev.status IN ('pending', 'accepted'))
              )
          ) THEN 1 ELSE 0 END AS is_mutual
        FROM follows f
        JOIN users me ON me.tenant_id = f.tenant_id AND me.id = f.follower_id AND me.deleted_at IS NULL
        JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.followee_id AND u.deleted_at IS NULL
        WHERE f.tenant_id = ? AND f.follower_id = ?
          AND (
            (f.status = 'accepted' AND f.grant_epoch = 0)
            OR (u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted'))
          )
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?)))
          ${cursorClause}
        ORDER BY f.updated_at DESC, f.id DESC
        LIMIT ?
      `
      params.push(v.userId, v.tenantId, v.userId, v.userId, v.userId)
    } else if (scope === 'followers') {
      sql = `
        SELECT
          f.id AS edge_id, u.username, u.display_name, u.member_number, u.visibility, f.updated_at,
          CASE WHEN EXISTS (
            SELECT 1 FROM follows rev
            WHERE rev.tenant_id = f.tenant_id AND rev.follower_id = ? AND rev.followee_id = u.id
              AND (
                (rev.status = 'accepted' AND rev.grant_epoch = 0)
                OR (u.visibility = 'public' AND rev.grant_epoch = u.audience_epoch AND rev.status IN ('pending', 'accepted'))
              )
          ) THEN 1 ELSE 0 END AS is_mutual
        FROM follows f
        JOIN users me ON me.tenant_id = f.tenant_id AND me.id = f.followee_id AND me.deleted_at IS NULL
        JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.follower_id AND u.deleted_at IS NULL
        WHERE f.tenant_id = ? AND f.followee_id = ?
          AND (
            (f.status = 'accepted' AND f.grant_epoch = 0)
            OR (me.visibility = 'public' AND f.grant_epoch = me.audience_epoch AND f.status IN ('pending', 'accepted'))
          )
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?)))
          ${cursorClause}
        ORDER BY f.updated_at DESC, f.id DESC
        LIMIT ?
      `
      params.push(v.userId, v.tenantId, v.userId, v.userId, v.userId)
    } else if (scope === 'incoming') {
      sql = `
        SELECT
          f.id AS edge_id, u.username, u.display_name, u.member_number, u.visibility, f.updated_at, 0 AS is_mutual
        FROM follows f
        JOIN users me ON me.tenant_id = f.tenant_id AND me.id = f.followee_id AND me.deleted_at IS NULL AND me.visibility = 'private'
        JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.follower_id AND u.deleted_at IS NULL
        WHERE f.tenant_id = ? AND f.followee_id = ?
          AND f.status = 'pending' AND f.grant_epoch = me.audience_epoch
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?)))
          ${cursorClause}
        ORDER BY f.updated_at DESC, f.id DESC
        LIMIT ?
      `
      params.push(v.tenantId, v.userId, v.userId, v.userId)
    } else {
      // outgoing pending requests to Private accounts
      sql = `
        SELECT
          f.id AS edge_id, u.username, u.display_name, u.member_number, u.visibility, f.updated_at, 0 AS is_mutual
        FROM follows f
        JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.followee_id AND u.deleted_at IS NULL AND u.visibility = 'private'
        WHERE f.tenant_id = ? AND f.follower_id = ?
          AND f.status = 'pending' AND f.grant_epoch = u.audience_epoch
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND ((b.actor_id = ? AND b.other_id = u.id) OR (b.actor_id = u.id AND b.other_id = ?)))
          ${cursorClause}
        ORDER BY f.updated_at DESC, f.id DESC
        LIMIT ?
      `
      params.push(v.tenantId, v.userId, v.userId, v.userId)
    }

    if (before) params.push(before.timeMs, before.timeMs, this.assertUuid(before.id, 'cursor.id'))
    params.push(pageLimit + 1)

    const res = await this.db.prepare(sql).bind(...params).all<FollowRow>()
    const rows = res.results ?? []
    const hasMore = rows.length > pageLimit
    const slice = hasMore ? rows.slice(0, pageLimit) : rows

    const items: FollowSummaryItem[] = slice.map((r) => {
      // Outgoing requests to unapproved Private accounts conceal displayName & founding number!
      const concealPrivate = scope === 'outgoing' && r.visibility === 'private'
      const memberNumber = concealPrivate ? null : Number(r.member_number)
      return {
        edgeId: r.edge_id,
        username: r.username,
        displayName: concealPrivate ? null : r.display_name,
        memberNumber,
        isFoundingMember: memberNumber !== null && memberNumber <= FOUNDING_MEMBER_LIMIT,
        visibility: r.visibility,
        isMutual: Number(r.is_mutual) === 1,
        updatedAt: Number(r.updated_at),
      }
    })
    const last = items[items.length - 1]
    return { items, next: hasMore && last ? { timeMs: last.updatedAt, id: last.edgeId } : null }
  }

  async listBlocked(v: Viewer): Promise<BlockedUserItem[]> {
    const actor = await this.readActiveUser(v)
    if (!actor) throw new RepoError('NOT_FOUND', 'Account not found.')

    const res = await this.db
      .prepare(
        `SELECT b.id AS block_id, u.username, b.created_at
         FROM blocks b
         JOIN users u ON u.tenant_id = b.tenant_id AND u.id = b.other_id AND u.deleted_at IS NULL
         WHERE b.tenant_id = ? AND b.actor_id = ?
         ORDER BY b.created_at DESC`,
      )
      .bind(v.tenantId, v.userId)
      .all<{ block_id: string; username: string; created_at: number }>()

    return (res.results ?? []).map((b) => ({
      blockId: b.block_id,
      username: b.username,
      blockedAt: Number(b.created_at),
    }))
  }

  async reportAccount(m: Mutation, usernameLower: string, reasonCode: AccountReportReason): Promise<Receipt> {
    this.assertUuid(m.tenantId, 'tenantId')
    this.assertUuid(m.userId, 'userId')
    if (!m.key || m.key.length < 8 || m.key.length > 128) throw new RepoError('VALIDATION', 'Invalid idempotency key.')
    if (reasonCode !== 'offensive_handle' && reasonCode !== 'impersonation' && reasonCode !== 'harassment') {
      throw new RepoError('VALIDATION', 'Invalid report reason.')
    }
    const parsed = parseUsernameSyntax(usernameLower)
    if (!parsed) throw new RepoError('VALIDATION', 'Invalid username.')

    const prior = await this.findReceipt(m, 'report:account', m.key)
    if (prior) return this.replayReceiptOrThrow(prior, m.requestHash)

    const target = await this.db
      .prepare('SELECT id FROM users WHERE tenant_id = ? AND username_lower = ? AND deleted_at IS NULL AND id <> ?')
      .bind(m.tenantId, parsed.lower, m.userId)
      .first<{ id: string }>()
    if (!target) throw new RepoError('NOT_FOUND', 'Account not found.')

    const nowMs = this.now()
    const reportId = crypto.randomUUID()
    const receiptId = crypto.randomUUID()

    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
             VALUES (
               ?, ?, ?, 'report:account', ?, ?, ?,
               CASE
                 WHEN EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL)
                  AND EXISTS (SELECT 1 FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL AND id <> ?)
                 THEN 201
                 ELSE NULL
               END,
               ?
             )`,
          )
          .bind(
            receiptId,
            m.tenantId,
            m.userId,
            m.key,
            m.requestHash,
            reportId,
            m.tenantId,
            m.userId,
            m.tenantId,
            target.id,
            m.userId,
            nowMs,
          ),
        this.db
          .prepare(
            `INSERT INTO account_reports (id, tenant_id, reporter_id, target_user_id, reason_code, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(reportId, m.tenantId, m.userId, target.id, reasonCode, nowMs),
      ])
      return { id: reportId, status: 201, replayed: false }
    } catch (err) {
      if (isUniqueError(err)) {
        const raced = await this.findReceipt(m, 'report:account', m.key)
        if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
      }
      if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Account not found.')
      throw new RepoError('UNAVAILABLE', 'Could not submit report.')
    }
  }

  /**
   * Decision 3.A + P0 Fix #2 & P1 Fix:
   * Single-statement authorized rankings across self + effectively followed accounts using precomputed user_consistency
   * (zero N+1 queries, zero D1 100-parameter IN limit, zero weights read). Returns top 20 + viewer's own row.
   */
  async rankings(v: Viewer, nowMs: number = this.now()): Promise<ConsistencyRankings> {
    const viewer = await this.readActiveUser(v)
    if (!viewer) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (viewer.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }

    interface RankRow {
      user_id: string
      username: string
      display_name: string
      member_number: number
      is_self: number
      is_mutual: number
      streak_weeks: number
      adherence_pct: number
      workouts_28d: number
      workouts_total: number
      this_week_workouts: number
      weekly_target: number
    }

    const res = await this.db
      .prepare(
        `WITH authorized(uid, is_self, is_mutual) AS (
           SELECT ?, 1, 0
           UNION ALL
           SELECT
             u.id,
             0,
             CASE WHEN EXISTS (
               SELECT 1 FROM follows rev
               WHERE rev.tenant_id = f.tenant_id AND rev.follower_id = u.id AND rev.followee_id = ?
                 AND (
                   (rev.status = 'accepted' AND rev.grant_epoch = 0)
                   OR (me.visibility = 'public' AND rev.grant_epoch = me.audience_epoch AND rev.status IN ('pending', 'accepted'))
                 )
             ) THEN 1 ELSE 0 END
           FROM follows f
           JOIN users me ON me.tenant_id = f.tenant_id AND me.id = f.follower_id AND me.deleted_at IS NULL
           JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.followee_id
             AND u.deleted_at IS NULL AND u.cloud_sync_opt_in_at IS NOT NULL AND u.profile_sharing_opt_in_at IS NOT NULL
           WHERE f.tenant_id = ? AND f.follower_id = ?
             AND (
               (f.status = 'accepted' AND f.grant_epoch = 0)
               OR (u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted'))
             )
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND b.actor_id = ? AND b.other_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND b.actor_id = u.id AND b.other_id = ?)
         )
         SELECT
           u.id AS user_id, u.username, u.display_name, u.member_number,
           a.is_self, a.is_mutual,
           COALESCE(uc.streak_weeks, 0) AS streak_weeks,
           COALESCE(uc.adherence_pct, 0) AS adherence_pct,
           COALESCE(uc.workouts_28d, 0) AS workouts_28d,
           COALESCE(uc.workouts_total, 0) AS workouts_total,
           COALESCE(uc.this_week_workouts, 0) AS this_week_workouts,
           COALESCE(uc.weekly_target, u.planned_days_per_week) AS weekly_target
         FROM authorized a
         JOIN users u ON u.tenant_id = ? AND u.id = a.uid AND u.deleted_at IS NULL
         LEFT JOIN user_consistency uc ON uc.tenant_id = u.tenant_id AND uc.user_id = u.id
         ORDER BY streak_weeks DESC, adherence_pct DESC, workouts_28d DESC, u.member_number ASC`,
      )
      .bind(v.userId, v.userId, v.tenantId, v.userId, v.userId, v.userId, v.tenantId)
      .all<RankRow>()

    const all: RankingEntry[] = (res.results ?? []).map((r) => {
      const memberNumber = Number(r.member_number)
      return {
        username: r.username,
        displayName: r.display_name,
        memberNumber,
        isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
        isSelf: Number(r.is_self) === 1,
        isMutual: Number(r.is_mutual) === 1,
        streakWeeks: Number(r.streak_weeks),
        adherencePct: Number(r.adherence_pct),
        workouts28d: Number(r.workouts_28d),
        workoutsTotal: Number(r.workouts_total),
        thisWeekWorkouts: Number(r.this_week_workouts),
        weeklyTarget: Number(r.weekly_target),
      }
    })

    // Keep top 20 + guarantee the viewer's own row is always included.
    const top20 = all.slice(0, 20)
    if (!top20.some((e) => e.isSelf)) {
      const selfRow = all.find((e) => e.isSelf)
      if (selfRow) top20.push(selfRow)
    }

    return { generatedAt: nowMs, windowDays: 28, entries: top20 }
  }

  /**
   * M6a Tab 4 Feed > Crew activity stream: allowlisted text-only workout summaries from self + effectively followed lifters.
   * Zero photos, zero comments (M6b), day-only dates, weights strictly gated by owner's show_weights_public flag.
   */
  async crewActivity(v: Viewer, limit = 20): Promise<CrewActivityItem[]> {
    const viewer = await this.readActiveUser(v)
    if (!viewer) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (viewer.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }
    const maxItems = Math.min(30, Math.max(1, Math.trunc(limit)))

    interface ActivityRow {
      workout_id: string
      username: string
      display_name: string
      member_number: number
      show_weights_public: number
      is_self: number
      is_mutual: number
      day_iso: string
      routine_name: string
      duration_min: number
      sets_count: number
      pr_count: number
      exercises_json: string
      weights_json: string | null
    }

    const res = await this.db
      .prepare(
        `WITH authorized(uid, is_self, is_mutual) AS (
           SELECT ?, 1, 0
           UNION ALL
           SELECT
             u.id,
             0,
             CASE WHEN EXISTS (
               SELECT 1 FROM follows rev
               WHERE rev.tenant_id = f.tenant_id AND rev.follower_id = u.id AND rev.followee_id = ?
                 AND (
                   (rev.status = 'accepted' AND rev.grant_epoch = 0)
                   OR (me.visibility = 'public' AND rev.grant_epoch = me.audience_epoch AND rev.status IN ('pending', 'accepted'))
                 )
             ) THEN 1 ELSE 0 END
           FROM follows f
           JOIN users me ON me.tenant_id = f.tenant_id AND me.id = f.follower_id AND me.deleted_at IS NULL
           JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.followee_id
             AND u.deleted_at IS NULL AND u.cloud_sync_opt_in_at IS NOT NULL AND u.profile_sharing_opt_in_at IS NOT NULL
           WHERE f.tenant_id = ? AND f.follower_id = ?
             AND (
               (f.status = 'accepted' AND f.grant_epoch = 0)
               OR (u.visibility = 'public' AND f.grant_epoch = u.audience_epoch AND f.status IN ('pending', 'accepted'))
             )
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND b.actor_id = ? AND b.other_id = u.id)
             AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = f.tenant_id AND b.actor_id = u.id AND b.other_id = ?)
         )
         SELECT
           s.workout_id, u.username, u.display_name, u.member_number, u.show_weights_public,
           a.is_self, a.is_mutual,
           s.day_iso, s.routine_name, s.duration_min, s.sets_count, s.pr_count, s.exercises_json,
           CASE WHEN u.show_weights_public = 1 THEN s.weights_json ELSE NULL END AS weights_json
         FROM authorized a
         JOIN users u ON u.tenant_id = ? AND u.id = a.uid AND u.deleted_at IS NULL
         JOIN workout_summaries s ON s.tenant_id = u.tenant_id AND s.user_id = u.id
         ORDER BY s.finished_at DESC, s.id DESC
         LIMIT ?`,
      )
      .bind(v.userId, v.userId, v.tenantId, v.userId, v.userId, v.userId, v.tenantId, maxItems)
      .all<ActivityRow>()

    return (res.results ?? []).map((r) => {
      const memberNumber = Number(r.member_number)
      const showWeights = Number(r.show_weights_public) === 1
      const rawEx = JSON.parse(r.exercises_json) as SharedExerciseSummary[]
      const exercises = showWeights ? rawEx : rawEx.map(({ name, setsCount }) => ({ name, setsCount }))
      return {
        id: r.workout_id,
        username: r.username,
        displayName: r.display_name,
        memberNumber,
        isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
        isSelf: Number(r.is_self) === 1,
        isMutual: Number(r.is_mutual) === 1,
        dayIso: r.day_iso,
        routineName: r.routine_name,
        durationMin: Number(r.duration_min),
        setsCount: Number(r.sets_count),
        prCount: Number(r.pr_count),
        exercises,
        weightsKg: showWeights && r.weights_json ? (JSON.parse(r.weights_json) as number[]) : null,
      }
    })
  }

  // --- M6b Crew Feed contract methods (strict mutual ACLs + separate crew_opt_in_at; write paths locked until lawyer review) ---

  async feed(v: Viewer, before: Cursor | null): Promise<Page<Card>> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')

    interface FeedRow {
      id: string
      user_id: string
      published_at: number
      routine_name: string
      sets_count: number
      duration_min: number
      pr_count: number
      caption: string
      weights_json: string | null
      likes_count: number
      comments_count: number
      photo_key: string | null
    }

    const tupleFilter = before ? 'AND (c.published_at < ? OR (c.published_at = ? AND c.id < ?))' : ''
    const params: unknown[] = [v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.userId]
    if (before) params.push(before.timeMs, before.timeMs, this.assertUuid(before.id, 'cursor.id'))
    params.push(FEED_PAGE_LIMIT + 1)

    // M6b photo/comment feed requires strictly MUTUAL accepted follows + BOTH users' crew_opt_in_at!
    const res = await this.db
      .prepare(
        `WITH mutuals(uid) AS (
           SELECT f1.followee_id
           FROM follows f1
           JOIN follows f2 ON f2.tenant_id = f1.tenant_id AND f2.follower_id = f1.followee_id AND f2.followee_id = f1.follower_id
           JOIN users u ON u.tenant_id = f1.tenant_id AND u.id = f1.followee_id
           JOIN users me ON me.tenant_id = f1.tenant_id AND me.id = f1.follower_id
           WHERE f1.tenant_id = ? AND f1.follower_id = ?
             AND ((f1.status = 'accepted' AND f1.grant_epoch = 0) OR (u.visibility = 'public' AND f1.grant_epoch = u.audience_epoch AND f1.status IN ('pending', 'accepted')))
             AND ((f2.status = 'accepted' AND f2.grant_epoch = 0) OR (me.visibility = 'public' AND f2.grant_epoch = me.audience_epoch AND f2.status IN ('pending', 'accepted')))
         )
         SELECT c.id, c.user_id, c.published_at, c.routine_name, c.sets_count, c.duration_min,
                c.pr_count, c.caption, c.weights_json, c.likes_count, c.comments_count, c.photo_key
         FROM mutuals m
         JOIN checkins c ON c.tenant_id = ? AND c.user_id = m.uid
         JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
         JOIN users v ON v.tenant_id = c.tenant_id AND v.id = ?
         WHERE c.status = 'published' AND c.deleted_at IS NULL
           AND u.deleted_at IS NULL AND u.crew_opt_in_at IS NOT NULL
           AND v.deleted_at IS NULL AND v.crew_opt_in_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = ? AND b.other_id = m.uid)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = m.uid AND b.other_id = ?)
           ${tupleFilter}
         ORDER BY c.published_at DESC, c.id DESC
         LIMIT ?`,
      )
      .bind(...params)
      .all<FeedRow>()

    const rows = res.results ?? []
    const hasMore = rows.length > FEED_PAGE_LIMIT
    const slice = hasMore ? rows.slice(0, FEED_PAGE_LIMIT) : rows
    const items: Card[] = slice.map((r) => ({
      id: r.id,
      authorId: r.user_id,
      publishedAt: Number(r.published_at),
      caption: r.caption,
      routineName: r.routine_name,
      setsCount: Number(r.sets_count),
      durationMin: Number(r.duration_min),
      prCount: Number(r.pr_count),
      weights: r.weights_json ? (JSON.parse(r.weights_json) as number[]) : null,
      likesCount: Number(r.likes_count),
      commentsCount: Number(r.comments_count),
      hasPhoto: Boolean(r.photo_key),
    }))
    const last = items[items.length - 1]
    return { items, next: hasMore && last ? { timeMs: last.publishedAt, id: last.id } : null }
  }

  async comments(v: Viewer, postId: UUID, parentId: UUID | null, before: Cursor | null): Promise<Page<Comment>> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    this.assertUuid(postId, 'postId')
    if (parentId !== null) this.assertUuid(parentId, 'parentId')

    interface CommentRow {
      id: string
      user_id: string
      parent_comment_id: string | null
      body: string
      created_at: number
      likes_count: number
    }

    // P1 Fix: single statement joining parent check-in authorization directly with comment retrieval.
    const parentClause = parentId === null ? 'cm.parent_comment_id IS NULL' : 'cm.parent_comment_id = ?'
    const tupleClause = before ? 'AND (cm.created_at < ? OR (cm.created_at = ? AND cm.id < ?))' : ''
    const params: unknown[] = [v.userId, v.tenantId, postId, v.userId, v.userId, v.userId, v.userId, v.userId]
    if (parentId !== null) params.push(parentId)
    params.push(v.tenantId, v.userId, v.tenantId, v.userId)
    if (before) params.push(before.timeMs, before.timeMs, this.assertUuid(before.id, 'cursor.id'))
    params.push(FEED_PAGE_LIMIT + 1)

    const res = await this.db
      .prepare(
        `SELECT cm.id, cm.user_id, cm.parent_comment_id, cm.body, cm.created_at, cm.likes_count
         FROM comments cm
         JOIN checkins c ON c.tenant_id = cm.tenant_id AND c.id = cm.checkin_id
         JOIN users author ON author.tenant_id = c.tenant_id AND author.id = c.user_id AND author.deleted_at IS NULL AND author.crew_opt_in_at IS NOT NULL
         JOIN users viewer ON viewer.tenant_id = c.tenant_id AND viewer.id = ? AND viewer.deleted_at IS NULL AND viewer.crew_opt_in_at IS NOT NULL
         JOIN users commenter ON commenter.tenant_id = cm.tenant_id AND commenter.id = cm.user_id AND commenter.deleted_at IS NULL
         WHERE cm.tenant_id = ? AND cm.checkin_id = ? AND c.status = 'published' AND c.deleted_at IS NULL
           AND cm.status = 'published' AND cm.deleted_at IS NULL
           AND (
             c.user_id = ?
             OR (
               EXISTS (SELECT 1 FROM follows f1 WHERE f1.tenant_id = c.tenant_id AND f1.follower_id = ? AND f1.followee_id = c.user_id AND f1.status = 'accepted' AND f1.grant_epoch = 0)
               AND EXISTS (SELECT 1 FROM follows f2 WHERE f2.tenant_id = c.tenant_id AND f2.follower_id = c.user_id AND f2.followee_id = ? AND f2.status = 'accepted' AND f2.grant_epoch = 0)
             )
           )
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = c.tenant_id AND ((b.actor_id = ? AND b.other_id = c.user_id) OR (b.actor_id = c.user_id AND b.other_id = ?)))
           AND ${parentClause}
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = ? AND b.other_id = cm.user_id)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = cm.user_id AND b.other_id = ?)
           ${tupleClause}
         ORDER BY cm.created_at DESC, cm.id DESC
         LIMIT ?`,
      )
      .bind(...params)
      .all<CommentRow>()

    const rows = res.results ?? []
    const hasMore = rows.length > FEED_PAGE_LIMIT
    const slice = hasMore ? rows.slice(0, FEED_PAGE_LIMIT) : rows
    const items: Comment[] = slice.map((r) => ({
      id: r.id,
      authorId: r.user_id,
      parentId: r.parent_comment_id,
      body: r.body,
      createdAt: Number(r.created_at),
      likesCount: Number(r.likes_count),
    }))
    const last = items[items.length - 1]
    return { items, next: hasMore && last ? { timeMs: last.createdAt, id: last.id } : null }
  }

  async authorizedMedia(v: Viewer, postId: UUID): Promise<{ key: string; expiresAt: number } | null> {
    this.assertUuid(v.tenantId, 'tenantId')
    this.assertUuid(v.userId, 'userId')
    this.assertUuid(postId, 'postId')
    const nowMs = this.now()
    const row = await this.db
      .prepare(
        `SELECT c.photo_key, c.photo_expires_at
         FROM checkins c
         JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id AND u.deleted_at IS NULL AND u.crew_opt_in_at IS NOT NULL
         JOIN users v ON v.tenant_id = c.tenant_id AND v.id = ? AND v.deleted_at IS NULL AND v.crew_opt_in_at IS NOT NULL
         WHERE c.tenant_id = ? AND c.id = ?
           AND c.status = 'published' AND c.deleted_at IS NULL
           AND c.photo_key IS NOT NULL AND c.photo_expires_at IS NOT NULL AND c.photo_expires_at > ?
           AND (
             c.user_id = ?
             OR (
               EXISTS (SELECT 1 FROM follows f1 WHERE f1.tenant_id = c.tenant_id AND f1.follower_id = ? AND f1.followee_id = c.user_id AND f1.status = 'accepted' AND f1.grant_epoch = 0)
               AND EXISTS (SELECT 1 FROM follows f2 WHERE f2.tenant_id = c.tenant_id AND f2.follower_id = c.user_id AND f2.followee_id = ? AND f2.status = 'accepted' AND f2.grant_epoch = 0)
             )
           )
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE b.tenant_id = c.tenant_id
               AND ((b.actor_id = ? AND b.other_id = c.user_id) OR (b.actor_id = c.user_id AND b.other_id = ?))
           )`,
      )
      .bind(v.userId, v.tenantId, postId, nowMs, v.userId, v.userId, v.userId, v.userId, v.userId)
      .first<{ photo_key: string; photo_expires_at: number }>()
    if (!row) return null
    return { key: row.photo_key, expiresAt: Number(row.photo_expires_at) }
  }

  async checkIn(_m: Mutation, _input: { workoutId: UUID; caption: string; showWeights: boolean; uploadId?: UUID }): Promise<Receipt> {
    throw new RepoError('UNAVAILABLE', 'Crew check-ins launch in Milestone 6b after legal review.')
  }

  async comment(_m: Mutation, _postId: UUID, _body: string, _parentId: UUID | null): Promise<Receipt> {
    throw new RepoError('UNAVAILABLE', 'Crew comments launch in Milestone 6b after legal review.')
  }

  async like(_m: Mutation, _target: Target, _active: boolean): Promise<Receipt> {
    throw new RepoError('UNAVAILABLE', 'Crew likes launch in Milestone 6b after legal review.')
  }

  async remove(_m: Mutation, _target: Target): Promise<Receipt> {
    throw new RepoError('UNAVAILABLE', 'Crew removal launches in Milestone 6b after legal review.')
  }

  async reportAndHide(_m: Mutation, _target: Target, _reasonCode: string): Promise<Receipt> {
    throw new RepoError('UNAVAILABLE', 'Crew reporting launches in Milestone 6b after legal review.')
  }
}
