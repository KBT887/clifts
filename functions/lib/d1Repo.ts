// Cloudflare D1 implementation of CrewRepository.
// Uses transactional db.batch() with guarded SQL preconditions (no interactive BEGIN/COMMIT)
// and ANSI-compatible SQL so a future PostgreSQL adapter can satisfy the exact same contract suite.

import type { D1Database } from './d1Types.ts'
import {
  clampPlannedDays,
  clampTzOffsetMin,
  cleanDisplayName,
  computeConsistencyMetrics,
  FOUNDING_MEMBER_LIMIT,
  isValidUuid,
  orderedPair,
  RepoError,
  type AccountProfile,
  type AccountProfilePatch,
  type BlockedSummary,
  type Card,
  type Comment,
  type ConsistencyRankings,
  type CrewRepository,
  type Cursor,
  type FriendList,
  type FriendRequestSummary,
  type FriendshipInstruction,
  type FriendSummary,
  type Mutation,
  type Page,
  type RankingEntry,
  type Receipt,
  type Target,
  type UUID,
  type Viewer,
  type Workout,
  type WorkoutSyncInput,
} from './repo.ts'

const MAX_PRIVATE_JSON_BYTES = 512_000
const DEFAULT_SYNC_PAGE_LIMIT = 50
const FEED_PAGE_LIMIT = 20

interface UserRow {
  id: string
  display_name: string
  member_number: number
  cloud_sync_opt_in_at: number | null
  planned_days_per_week: number
  tz_offset_min: number
  created_at: number
  deleted_at?: number | null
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

function toProfile(row: UserRow): AccountProfile {
  const memberNumber = Number(row.member_number)
  return {
    userId: row.id,
    displayName: row.display_name,
    memberNumber,
    isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
    cloudSyncOptInAt: row.cloud_sync_opt_in_at === null ? null : Number(row.cloud_sync_opt_in_at),
    plannedDaysPerWeek: Number(row.planned_days_per_week),
    tzOffsetMin: Number(row.tz_offset_min),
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
      .prepare(
        `SELECT id, display_name, member_number, cloud_sync_opt_in_at, planned_days_per_week, tz_offset_min, created_at, deleted_at
         FROM users
         WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`,
      )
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

  async enroll(
    tenantId: UUID,
    issuer: string,
    subject: string,
    name: string,
    opts?: { cloudSyncOptIn?: boolean; plannedDaysPerWeek?: number; tzOffsetMin?: number },
  ): Promise<AccountProfile> {
    this.assertUuid(tenantId, 'tenantId')
    const cleanIss = issuer.trim()
    const cleanSub = subject.trim()
    const displayName = cleanDisplayName(name)
    if (!cleanIss || !cleanSub) throw new RepoError('VALIDATION', 'Missing identity issuer or subject.')
    if (!displayName) throw new RepoError('VALIDATION', 'Display name must be 1 to 30 characters.')

    const nowMs = this.now()
    const candidateUserId = crypto.randomUUID()
    const counterId = crypto.randomUUID()
    const optInAt = opts?.cloudSyncOptIn ? nowMs : null
    const plannedDays = clampPlannedDays(opts?.plannedDaysPerWeek, 1)
    const tzOffsetMin = clampTzOffsetMin(opts?.tzOffsetMin, 0)

    try {
      const results = await this.db.batch<UserRow>([
        this.db.prepare('INSERT OR IGNORE INTO tenants (id) VALUES (?)').bind(tenantId),
        this.db.prepare('INSERT OR IGNORE INTO tenant_counters (id, tenant_id, last_member) VALUES (?, ?, 0)').bind(counterId, tenantId),
        this.db
          .prepare(
            `UPDATE tenant_counters
             SET last_member = last_member + 1
             WHERE tenant_id = ?
               AND NOT EXISTS (
                 SELECT 1 FROM users WHERE tenant_id = ? AND issuer = ? AND subject = ?
               )`,
          )
          .bind(tenantId, tenantId, cleanIss, cleanSub),
        this.db
          .prepare(
            `INSERT INTO users (
               id, tenant_id, issuer, subject, display_name, member_number,
               cloud_sync_opt_in_at, planned_days_per_week, tz_offset_min, created_at
             )
             SELECT ?, ?, ?, ?, ?, tc.last_member, ?, ?, ?, ?
             FROM tenant_counters tc
             WHERE tc.tenant_id = ?
               AND NOT EXISTS (
                 SELECT 1 FROM users WHERE tenant_id = ? AND issuer = ? AND subject = ?
               )`,
          )
          .bind(
            candidateUserId,
            tenantId,
            cleanIss,
            cleanSub,
            displayName,
            optInAt,
            plannedDays,
            tzOffsetMin,
            nowMs,
            tenantId,
            tenantId,
            cleanIss,
            cleanSub,
          ),
        this.db
          .prepare(
            `SELECT id, display_name, member_number, cloud_sync_opt_in_at, planned_days_per_week, tz_offset_min, created_at
             FROM users
             WHERE tenant_id = ? AND issuer = ? AND subject = ? AND deleted_at IS NULL`,
          )
          .bind(tenantId, cleanIss, cleanSub),
      ])

      const row = results[4]?.results?.[0]
      if (!row) throw new RepoError('UNAVAILABLE', 'Account enrollment could not be confirmed.')
      return toProfile(row)
    } catch (err) {
      if (err instanceof RepoError) throw err
      if (isUniqueError(err)) {
        const existing = await this.findUserByIdentity(tenantId, cleanIss, cleanSub)
        if (existing) return existing
      }
      throw new RepoError('UNAVAILABLE', 'Account enrollment failed.')
    }
  }

  async findUserByIdentity(tenantId: UUID, issuer: string, subject: string): Promise<AccountProfile | null> {
    this.assertUuid(tenantId, 'tenantId')
    const row = await this.db
      .prepare(
        `SELECT id, display_name, member_number, cloud_sync_opt_in_at, planned_days_per_week, tz_offset_min, created_at
         FROM users
         WHERE tenant_id = ? AND issuer = ? AND subject = ? AND deleted_at IS NULL`,
      )
      .bind(tenantId, issuer.trim(), subject.trim())
      .first<UserRow>()
    return row ? toProfile(row) : null
  }

  async getProfile(v: Viewer): Promise<AccountProfile | null> {
    const row = await this.readActiveUser(v)
    return row ? toProfile(row) : null
  }

  async updateProfile(v: Viewer, patch: AccountProfilePatch): Promise<AccountProfile> {
    const existing = await this.readActiveUser(v)
    if (!existing) throw new RepoError('NOT_FOUND', 'Account not found.')

    const nextDisplayName = patch.displayName !== undefined ? cleanDisplayName(patch.displayName) : existing.display_name
    if (!nextDisplayName) throw new RepoError('VALIDATION', 'Display name must be 1 to 30 characters.')

    const nowMs = this.now()
    const nextOptInAt =
      patch.cloudSyncOptIn === undefined
        ? existing.cloud_sync_opt_in_at
        : patch.cloudSyncOptIn
          ? (existing.cloud_sync_opt_in_at ?? nowMs)
          : null
    const nextPlannedDays =
      patch.plannedDaysPerWeek !== undefined
        ? clampPlannedDays(patch.plannedDaysPerWeek, Number(existing.planned_days_per_week))
        : Number(existing.planned_days_per_week)
    const nextTzOffset =
      patch.tzOffsetMin !== undefined
        ? clampTzOffsetMin(patch.tzOffsetMin, Number(existing.tz_offset_min))
        : Number(existing.tz_offset_min)

    const results = await this.db.batch<UserRow>([
      this.db
        .prepare(
          `UPDATE users
           SET display_name = ?, cloud_sync_opt_in_at = ?, planned_days_per_week = ?, tz_offset_min = ?
           WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`,
        )
        .bind(nextDisplayName, nextOptInAt, nextPlannedDays, nextTzOffset, v.tenantId, v.userId),
      this.db
        .prepare(
          `SELECT id, display_name, member_number, cloud_sync_opt_in_at, planned_days_per_week, tz_offset_min, created_at
           FROM users
           WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`,
        )
        .bind(v.tenantId, v.userId),
    ])

    const updated = results[1]?.results?.[0]
    if (!updated) throw new RepoError('NOT_FOUND', 'Account not found.')
    return toProfile(updated)
  }

  async deleteAccount(v: Viewer, subjectHash: string, nowMs: number = this.now()): Promise<{ deleted: boolean; memberNumber: number | null }> {
    const existing = await this.readActiveUser(v)
    if (!existing) return { deleted: false, memberNumber: null }

    const cleanHash = subjectHash.trim()
    if (!cleanHash) throw new RepoError('VALIDATION', 'Missing subject hash for erasure ledger.')
    const memberNumber = Number(existing.member_number)
    const ledgerId = crypto.randomUUID()

    // Child-before-parent erasure keeps PRAGMA foreign_keys = ON clean and leaves tenant_counters.last_member untouched.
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
      this.db
        .prepare('UPDATE reports SET reporter_id = NULL WHERE tenant_id = ? AND reporter_id = ?')
        .bind(v.tenantId, v.userId),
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
      this.db.prepare('DELETE FROM workouts WHERE tenant_id = ? AND user_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM receipts WHERE tenant_id = ? AND actor_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM blocks WHERE tenant_id = ? AND (actor_id = ? OR other_id = ?)').bind(v.tenantId, v.userId, v.userId),
      this.db.prepare('DELETE FROM invites WHERE tenant_id = ? AND creator_id = ?').bind(v.tenantId, v.userId),
      this.db.prepare('DELETE FROM friendships WHERE tenant_id = ? AND (lo = ? OR hi = ?)').bind(v.tenantId, v.userId, v.userId),
      this.db
        .prepare(
          `INSERT INTO deletion_ledger (id, tenant_id, user_id, subject_hash, member_number, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(ledgerId, v.tenantId, v.userId, cleanHash, memberNumber, nowMs),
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
    if (change.privateJson !== null && (typeof change.privateJson !== 'string' || change.privateJson.length > MAX_PRIVATE_JSON_BYTES)) {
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

    try {
      await this.db.batch([
        // Atomic precondition guard: evaluates to NULL (aborting the batch) if user is unopted/deleted,
        // if another user/tenant owns this workout ID, or if a newer/equal revision already exists.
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
        // Strictly increasing per-owner updated_at under serialization so cursor sync never skips equal-ms writes.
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
      ])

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
          // Conceal cross-user / cross-tenant UUID collisions with 404.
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

  async createInvite(
    v: Viewer,
    input: { id: UUID; codeHash: string; expiresAt: number; maxUses: number },
  ): Promise<{ id: UUID; expiresAt: number; usesLeft: number }> {
    const user = await this.readActiveUser(v)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')
    const inviteId = this.assertUuid(input.id, 'invite.id')
    if (!input.codeHash || input.codeHash.length < 16) throw new RepoError('VALIDATION', 'Invalid invite hash.')
    const usesLeft = Math.min(20, Math.max(1, Math.trunc(input.maxUses)))
    const expiresAt = Math.trunc(input.expiresAt)
    if (!Number.isFinite(expiresAt) || expiresAt <= this.now()) {
      throw new RepoError('VALIDATION', 'Invite expiry must be in the future.')
    }

    await this.db
      .prepare('INSERT INTO invites (id, tenant_id, creator_id, code_hash, expires_at, uses_left) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(inviteId, v.tenantId, v.userId, input.codeHash, expiresAt, usesLeft)
      .run()

    return { id: inviteId, expiresAt, usesLeft }
  }

  async friendship(m: Mutation, instruction: FriendshipInstruction): Promise<Receipt> {
    this.assertUuid(m.tenantId, 'tenantId')
    this.assertUuid(m.userId, 'userId')
    if (!m.key || m.key.length > 128) throw new RepoError('VALIDATION', 'Invalid idempotency key.')
    if (!m.requestHash || m.requestHash.length > 128) throw new RepoError('VALIDATION', 'Invalid request hash.')

    const user = await this.readActiveUser(m)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')

    const op = `friend:${instruction.action}`
    const prior = await this.findReceipt(m, op, m.key)
    if (prior) return this.replayReceiptOrThrow(prior, m.requestHash)

    const nowMs = this.now()
    const receiptId = crypto.randomUUID()

    if (instruction.action === 'redeem') {
      const codeHash = instruction.codeHash.trim()
      if (!codeHash) throw new RepoError('VALIDATION', 'Missing invite code.')

      const invite = await this.db
        .prepare(
          `SELECT i.id, i.creator_id, i.expires_at, i.uses_left
           FROM invites i
           JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.creator_id AND u.deleted_at IS NULL
           WHERE i.tenant_id = ? AND i.code_hash = ?`,
        )
        .bind(m.tenantId, codeHash)
        .first<{ id: string; creator_id: string; expires_at: number; uses_left: number }>()

      if (!invite || invite.creator_id === m.userId || Number(invite.expires_at) <= nowMs || Number(invite.uses_left) <= 0) {
        throw new RepoError('NOT_FOUND', 'Invite code is invalid or expired.')
      }

      const [lo, hi] = orderedPair(m.userId, invite.creator_id)
      const friendshipId = crypto.randomUUID()

      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM invites i
                     JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.creator_id AND u.deleted_at IS NULL
                     WHERE i.tenant_id = ? AND i.id = ? AND i.uses_left > 0 AND i.expires_at > ?
                   )
                   AND NOT EXISTS (
                     SELECT 1 FROM blocks b
                     WHERE b.tenant_id = ?
                       AND ((b.actor_id = ? AND b.other_id = ?) OR (b.actor_id = ? AND b.other_id = ?))
                   )
                   AND NOT EXISTS (
                     SELECT 1 FROM friendships f
                     WHERE f.tenant_id = ? AND f.lo = ? AND f.hi = ? AND f.status IN ('pending', 'accepted')
                   )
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
              op,
              m.key,
              m.requestHash,
              invite.creator_id,
              m.tenantId,
              invite.id,
              nowMs,
              m.tenantId,
              m.userId,
              invite.creator_id,
              invite.creator_id,
              m.userId,
              m.tenantId,
              lo,
              hi,
              nowMs,
            ),
          this.db
            .prepare('UPDATE invites SET uses_left = uses_left - 1 WHERE tenant_id = ? AND id = ? AND uses_left > 0 AND expires_at > ?')
            .bind(m.tenantId, invite.id, nowMs),
          this.db
            .prepare(
              `INSERT INTO friendships (id, tenant_id, lo, hi, requested_by, status, updated_at)
               VALUES (?, ?, ?, ?, ?, 'pending', ?)
               ON CONFLICT(tenant_id, lo, hi) DO UPDATE SET
                 requested_by = excluded.requested_by,
                 status = 'pending',
                 updated_at = excluded.updated_at
               WHERE friendships.status = 'removed'`,
            )
            .bind(friendshipId, m.tenantId, lo, hi, m.userId, nowMs),
        ])
        return { id: invite.creator_id, status: 201, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) {
          const existingRel = await this.db
            .prepare('SELECT status FROM friendships WHERE tenant_id = ? AND lo = ? AND hi = ?')
            .bind(m.tenantId, lo, hi)
            .first<{ status: string }>()
          if (existingRel && (existingRel.status === 'pending' || existingRel.status === 'accepted')) {
            throw new RepoError('CONFLICT', 'You are already connected or have a pending request.')
          }
          // Conceal blocks, depleted uses, and deleted creators with 404.
          throw new RepoError('NOT_FOUND', 'Invite code is invalid or expired.')
        }
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not redeem invite.')
      }
    }

    const otherId = this.assertUuid(instruction.otherId, 'otherId')
    if (otherId === m.userId) throw new RepoError('VALIDATION', 'Cannot target yourself.')
    const [lo, hi] = orderedPair(m.userId, otherId)

    if (instruction.action === 'accept') {
      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM friendships f
                     JOIN users u ON u.tenant_id = f.tenant_id AND u.id = ? AND u.deleted_at IS NULL
                     WHERE f.tenant_id = ? AND f.lo = ? AND f.hi = ?
                       AND f.status = 'pending' AND f.requested_by = ?
                   )
                   AND NOT EXISTS (
                     SELECT 1 FROM blocks b
                     WHERE b.tenant_id = ?
                       AND ((b.actor_id = ? AND b.other_id = ?) OR (b.actor_id = ? AND b.other_id = ?))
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
              op,
              m.key,
              m.requestHash,
              otherId,
              otherId,
              m.tenantId,
              lo,
              hi,
              otherId,
              m.tenantId,
              m.userId,
              otherId,
              otherId,
              m.userId,
              nowMs,
            ),
          this.db
            .prepare(
              `UPDATE friendships
               SET status = 'accepted', updated_at = ?
               WHERE tenant_id = ? AND lo = ? AND hi = ? AND status = 'pending' AND requested_by = ?`,
            )
            .bind(nowMs, m.tenantId, lo, hi, otherId),
        ])
        return { id: otherId, status: 200, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) {
          const rel = await this.db
            .prepare('SELECT status, requested_by FROM friendships WHERE tenant_id = ? AND lo = ? AND hi = ?')
            .bind(m.tenantId, lo, hi)
            .first<{ status: string; requested_by: string }>()
          if (rel?.status === 'accepted') throw new RepoError('CONFLICT', 'Already friends.')
          // Conceal missing, self-requested, blocked, or cross-tenant IDs with 404.
          throw new RepoError('NOT_FOUND', 'Friend request not found.')
        }
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not accept friend request.')
      }
    }

    if (instruction.action === 'remove') {
      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM friendships
                     WHERE tenant_id = ? AND lo = ? AND hi = ? AND status IN ('pending', 'accepted')
                   )
                   THEN 200
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, otherId, m.tenantId, lo, hi, nowMs),
          this.db
            .prepare(
              `UPDATE friendships
               SET status = 'removed', updated_at = ?
               WHERE tenant_id = ? AND lo = ? AND hi = ? AND status IN ('pending', 'accepted')`,
            )
            .bind(nowMs, m.tenantId, lo, hi),
        ])
        return { id: otherId, status: 200, replayed: false }
      } catch (err) {
        if (isUniqueError(err)) {
          const raced = await this.findReceipt(m, op, m.key)
          if (raced) return this.replayReceiptOrThrow(raced, m.requestHash)
        }
        if (isNotNullPreconditionError(err)) throw new RepoError('NOT_FOUND', 'Friendship not found.')
        if (err instanceof RepoError) throw err
        throw new RepoError('UNAVAILABLE', 'Could not remove friend.')
      }
    }

    if (instruction.action === 'block') {
      const blockId = crypto.randomUUID()
      try {
        await this.db.batch([
          this.db
            .prepare(
              `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
               VALUES (
                 ?, ?, ?, ?, ?, ?, ?,
                 CASE
                   WHEN EXISTS (
                     SELECT 1 FROM users WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL
                   )
                   THEN 200
                   ELSE NULL
                 END,
                 ?
               )`,
            )
            .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, otherId, m.tenantId, otherId, nowMs),
          this.db
            .prepare('INSERT OR IGNORE INTO blocks (id, tenant_id, actor_id, other_id, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(blockId, m.tenantId, m.userId, otherId, nowMs),
          // Block atomically removes any existing friendship in the same commit.
          this.db
            .prepare(`UPDATE friendships SET status = 'removed', updated_at = ? WHERE tenant_id = ? AND lo = ? AND hi = ?`)
            .bind(nowMs, m.tenantId, lo, hi),
        ])
        return { id: otherId, status: 200, replayed: false }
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

    // unblock: removes only the block row; never restores the prior friendship (fresh consent required).
    try {
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO receipts (id, tenant_id, actor_id, operation, idem_key, request_hash, result_id, result_status, created_at)
             VALUES (
               ?, ?, ?, ?, ?, ?, ?,
               CASE
                 WHEN EXISTS (SELECT 1 FROM blocks WHERE tenant_id = ? AND actor_id = ? AND other_id = ?)
                 THEN 200
                 ELSE NULL
               END,
               ?
             )`,
          )
          .bind(receiptId, m.tenantId, m.userId, op, m.key, m.requestHash, otherId, m.tenantId, m.userId, otherId, nowMs),
        this.db
          .prepare('DELETE FROM blocks WHERE tenant_id = ? AND actor_id = ? AND other_id = ?')
          .bind(m.tenantId, m.userId, otherId),
      ])
      return { id: otherId, status: 200, replayed: false }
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

  async listFriends(v: Viewer): Promise<FriendList> {
    const user = await this.readActiveUser(v)
    if (!user) throw new RepoError('NOT_FOUND', 'Account not found.')

    interface RelRow {
      other_id: string
      display_name: string
      member_number: number
      requested_by: string
      status: 'pending' | 'accepted'
      updated_at: number
    }
    interface BlockRow {
      other_id: string
      display_name: string
      created_at: number
    }

    const [relRes, blockRes] = await Promise.all([
      this.db
        .prepare(
          `WITH rels(other_id, requested_by, status, updated_at) AS (
             SELECT hi, requested_by, status, updated_at
             FROM friendships
             WHERE tenant_id = ? AND lo = ? AND status IN ('pending', 'accepted')
             UNION ALL
             SELECT lo, requested_by, status, updated_at
             FROM friendships
             WHERE tenant_id = ? AND hi = ? AND status IN ('pending', 'accepted')
           )
           SELECT r.other_id, u.display_name, u.member_number, r.requested_by, r.status, r.updated_at
           FROM rels r
           JOIN users u ON u.tenant_id = ? AND u.id = r.other_id AND u.deleted_at IS NULL
           WHERE NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE b.tenant_id = ?
               AND ((b.actor_id = ? AND b.other_id = r.other_id) OR (b.actor_id = r.other_id AND b.other_id = ?))
           )
           ORDER BY r.updated_at DESC, r.other_id ASC`,
        )
        .bind(v.tenantId, v.userId, v.tenantId, v.userId, v.tenantId, v.tenantId, v.userId, v.userId)
        .all<RelRow>(),
      this.db
        .prepare(
          `SELECT b.other_id, u.display_name, b.created_at
           FROM blocks b
           JOIN users u ON u.tenant_id = b.tenant_id AND u.id = b.other_id AND u.deleted_at IS NULL
           WHERE b.tenant_id = ? AND b.actor_id = ?
           ORDER BY b.created_at DESC`,
        )
        .bind(v.tenantId, v.userId)
        .all<BlockRow>(),
    ])

    const friends: FriendSummary[] = []
    const incoming: FriendRequestSummary[] = []
    const outgoing: FriendRequestSummary[] = []

    for (const r of relRes.results ?? []) {
      const memberNumber = Number(r.member_number)
      const isFoundingMember = memberNumber <= FOUNDING_MEMBER_LIMIT
      if (r.status === 'accepted') {
        friends.push({
          userId: r.other_id,
          displayName: r.display_name,
          memberNumber,
          isFoundingMember,
          sinceMs: Number(r.updated_at),
        })
      } else if (r.requested_by === v.userId) {
        outgoing.push({
          userId: r.other_id,
          displayName: r.display_name,
          memberNumber,
          isFoundingMember,
          requestedAt: Number(r.updated_at),
        })
      } else {
        incoming.push({
          userId: r.other_id,
          displayName: r.display_name,
          memberNumber,
          isFoundingMember,
          requestedAt: Number(r.updated_at),
        })
      }
    }

    const blocked: BlockedSummary[] = (blockRes.results ?? []).map((b) => ({
      userId: b.other_id,
      displayName: b.display_name,
      blockedAt: Number(b.created_at),
    }))

    return { friends, incoming, outgoing, blocked }
  }

  async rankings(v: Viewer, nowMs: number = this.now()): Promise<ConsistencyRankings> {
    const viewer = await this.readActiveUser(v)
    if (!viewer) throw new RepoError('NOT_FOUND', 'Account not found.')
    if (viewer.cloud_sync_opt_in_at === null) {
      throw new RepoError('FORBIDDEN', 'Cloud sync is not enabled on this account.')
    }

    interface ParticipantRow {
      id: string
      display_name: string
      member_number: number
      planned_days_per_week: number
      tz_offset_min: number
    }
    interface WorkoutTimeRow {
      user_id: string
      finished_at: number
    }

    // Strict mutual-friend + unblocked + active cloud-sync scope; never touches private_json or weights.
    const participantsRes = await this.db
      .prepare(
        `WITH eligible(uid) AS (
           SELECT ?
           UNION
           SELECT hi FROM friendships WHERE tenant_id = ? AND lo = ? AND status = 'accepted'
           UNION
           SELECT lo FROM friendships WHERE tenant_id = ? AND hi = ? AND status = 'accepted'
         )
         SELECT u.id, u.display_name, u.member_number, u.planned_days_per_week, u.tz_offset_min
         FROM eligible e
         JOIN users u ON u.tenant_id = ? AND u.id = e.uid
         WHERE u.deleted_at IS NULL
           AND u.cloud_sync_opt_in_at IS NOT NULL
           AND (
             u.id = ?
             OR (
               NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = ? AND b.other_id = u.id)
               AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = u.id AND b.other_id = ?)
             )
           )`,
      )
      .bind(
        v.userId,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
        v.tenantId,
        v.userId,
      )
      .all<ParticipantRow>()

    const participants = participantsRes.results ?? []
    if (participants.length === 0) {
      return { generatedAt: nowMs, windowDays: 28, entries: [] }
    }

    // Fetch only (user_id, finished_at) for eligible non-deleted workouts; zero private_json read.
    const placeholders = participants.map(() => '?').join(',')
    const timesRes = await this.db
      .prepare(
        `SELECT user_id, finished_at
         FROM workouts
         WHERE tenant_id = ? AND deleted_at IS NULL AND user_id IN (${placeholders})`,
      )
      .bind(v.tenantId, ...participants.map((p) => p.id))
      .all<WorkoutTimeRow>()

    const timesByUser = new Map<string, number[]>()
    for (const row of timesRes.results ?? []) {
      const list = timesByUser.get(row.user_id)
      const ts = Number(row.finished_at)
      if (list) list.push(ts)
      else timesByUser.set(row.user_id, [ts])
    }

    const entries: RankingEntry[] = participants.map((p) => {
      const memberNumber = Number(p.member_number)
      const metrics = computeConsistencyMetrics(
        timesByUser.get(p.id) ?? [],
        Number(p.planned_days_per_week),
        Number(p.tz_offset_min),
        nowMs,
      )
      return {
        userId: p.id,
        displayName: p.display_name,
        memberNumber,
        isFoundingMember: memberNumber <= FOUNDING_MEMBER_LIMIT,
        isSelf: p.id === v.userId,
        ...metrics,
      }
    })

    entries.sort(
      (a, b) =>
        b.streakWeeks - a.streakWeeks ||
        b.adherencePct - a.adherencePct ||
        b.workouts28d - a.workouts28d ||
        a.memberNumber - b.memberNumber,
    )

    return { generatedAt: nowMs, windowDays: 28, entries }
  }

  // --- M6b Crew Feed contract methods (ACL read queries implemented; write paths stay locked until M6b lawyer review) ---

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
    const params: unknown[] = [
      v.tenantId,
      v.userId,
      v.tenantId,
      v.userId,
      v.tenantId,
      v.userId,
      v.tenantId,
      v.userId,
      v.tenantId,
      v.userId,
    ]
    if (before) params.push(before.timeMs, before.timeMs, this.assertUuid(before.id, 'cursor.id'))
    params.push(FEED_PAGE_LIMIT + 1)

    const res = await this.db
      .prepare(
        `WITH friends(uid) AS (
           SELECT hi FROM friendships WHERE tenant_id = ? AND lo = ? AND status = 'accepted'
           UNION ALL
           SELECT lo FROM friendships WHERE tenant_id = ? AND hi = ? AND status = 'accepted'
         )
         SELECT c.id, c.user_id, c.published_at, c.routine_name, c.sets_count, c.duration_min,
                c.pr_count, c.caption, c.weights_json, c.likes_count, c.comments_count, c.photo_key
         FROM friends f
         JOIN checkins c ON c.tenant_id = ? AND c.user_id = f.uid
         JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
         JOIN users v ON v.tenant_id = c.tenant_id AND v.id = ?
         WHERE c.status = 'published' AND c.deleted_at IS NULL
           AND u.deleted_at IS NULL AND u.crew_opt_in_at IS NOT NULL
           AND v.deleted_at IS NULL AND v.crew_opt_in_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = ? AND b.other_id = f.uid)
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.tenant_id = ? AND b.actor_id = f.uid AND b.other_id = ?)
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

    // Verify viewer can see the parent check-in (owner or mutual unblocked friend).
    const visible = await this.db
      .prepare(
        `SELECT c.id FROM checkins c
         JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id AND u.deleted_at IS NULL AND u.crew_opt_in_at IS NOT NULL
         JOIN users v ON v.tenant_id = c.tenant_id AND v.id = ? AND v.deleted_at IS NULL AND v.crew_opt_in_at IS NOT NULL
         WHERE c.tenant_id = ? AND c.id = ? AND c.status = 'published' AND c.deleted_at IS NULL
           AND (
             c.user_id = ?
             OR EXISTS (
               SELECT 1 FROM friendships f
               WHERE f.tenant_id = c.tenant_id AND f.status = 'accepted'
                 AND ((f.lo = ? AND f.hi = c.user_id) OR (f.lo = c.user_id AND f.hi = ?))
             )
           )
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE b.tenant_id = c.tenant_id
               AND ((b.actor_id = ? AND b.other_id = c.user_id) OR (b.actor_id = c.user_id AND b.other_id = ?))
           )`,
      )
      .bind(v.userId, v.tenantId, postId, v.userId, v.userId, v.userId, v.userId, v.userId)
      .first<{ id: string }>()
    if (!visible) throw new RepoError('NOT_FOUND', 'Post not found.')

    interface CommentRow {
      id: string
      user_id: string
      parent_comment_id: string | null
      body: string
      created_at: number
      likes_count: number
    }

    const parentClause = parentId === null ? 'cm.parent_comment_id IS NULL' : 'cm.parent_comment_id = ?'
    const tupleClause = before ? 'AND (cm.created_at < ? OR (cm.created_at = ? AND cm.id < ?))' : ''
    const params: unknown[] = [v.tenantId, postId]
    if (parentId !== null) params.push(parentId)
    params.push(v.tenantId, v.userId, v.tenantId, v.userId)
    if (before) params.push(before.timeMs, before.timeMs, this.assertUuid(before.id, 'cursor.id'))
    params.push(FEED_PAGE_LIMIT + 1)

    const res = await this.db
      .prepare(
        `SELECT cm.id, cm.user_id, cm.parent_comment_id, cm.body, cm.created_at, cm.likes_count
         FROM comments cm
         JOIN users u ON u.tenant_id = cm.tenant_id AND u.id = cm.user_id AND u.deleted_at IS NULL
         WHERE cm.tenant_id = ? AND cm.checkin_id = ? AND ${parentClause}
           AND cm.status = 'published' AND cm.deleted_at IS NULL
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
             OR EXISTS (
               SELECT 1 FROM friendships f
               WHERE f.tenant_id = c.tenant_id AND f.status = 'accepted'
                 AND ((f.lo = ? AND f.hi = c.user_id) OR (f.lo = c.user_id AND f.hi = ?))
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
