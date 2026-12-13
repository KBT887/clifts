-- C' Lifts Milestone 6 (M6a + M6b compatible) relational schema.
-- Plain SQLite / Cloudflare D1 SQL, portable to PostgreSQL (text UUIDs, integer flags, UTC epoch ms in BIGINT).
-- M6a: @usernames, Private (default) / Public (signed-in members) accounts, directed follows with audience_epoch,
-- owner-private workouts, allowlisted workout_summaries & user_routines projections, precomputed consistency,
-- 90-day hashed username cooldowns, and serialized Founding #1-#10,000 counter (never reissued).

CREATE TABLE tenants (
  id TEXT PRIMARY KEY NOT NULL
);

CREATE TABLE tenant_counters (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id),
  last_member BIGINT NOT NULL DEFAULT 0 CHECK(last_member >= 0)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  username TEXT NOT NULL CHECK(length(username) BETWEEN 3 AND 20),
  username_lower TEXT NOT NULL CHECK(username_lower = lower(username)),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 30),
  member_number BIGINT NOT NULL CHECK(member_number > 0),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private', 'public')),
  show_weights_public INTEGER NOT NULL DEFAULT 0 CHECK(show_weights_public IN (0, 1)),
  username_changed_at BIGINT,
  cloud_sync_opt_in_at BIGINT,
  profile_sharing_opt_in_at BIGINT,
  planned_days_per_week INTEGER NOT NULL DEFAULT 1 CHECK(planned_days_per_week BETWEEN 1 AND 7),
  tz_offset_min INTEGER NOT NULL DEFAULT 0 CHECK(tz_offset_min BETWEEN -840 AND 840),
  privacy_version BIGINT NOT NULL DEFAULT 1 CHECK(privacy_version > 0),
  audience_epoch BIGINT NOT NULL DEFAULT 1 CHECK(audience_epoch > 0),
  crew_opt_in_at BIGINT,
  created_at BIGINT NOT NULL,
  deleted_at BIGINT,
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, issuer, subject),
  UNIQUE(tenant_id, member_number),
  UNIQUE(tenant_id, username_lower)
);
CREATE INDEX users_search ON users(tenant_id, deleted_at, username_lower, id, username, visibility);

-- Hashed 90-day cooldown reservations for renamed or deleted usernames (prevents handle squatting/impersonation without storing plaintext PII).
CREATE TABLE username_reservations (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  username_hash TEXT NOT NULL,
  reserved_until BIGINT NOT NULL,
  UNIQUE(tenant_id, username_hash)
);
CREATE INDEX username_reservation_expiry ON username_reservations(tenant_id, reserved_until);

-- Directed follow graph:
--   grant_epoch = 0 & status = 'accepted' -> explicitly approved by the followee (survives Public -> Private lockdown)
--   grant_epoch = followee.audience_epoch & status = 'accepted' -> public-derived follow (revoked in O(1) when audience_epoch increments)
--   grant_epoch = followee.audience_epoch & status = 'pending' -> private follow request awaiting approval
CREATE TABLE follows (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  follower_id TEXT NOT NULL,
  followee_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending', 'accepted', 'removed')),
  grant_epoch BIGINT NOT NULL CHECK(grant_epoch >= 0),
  updated_at BIGINT NOT NULL,
  CHECK(follower_id <> followee_id),
  CHECK(grant_epoch > 0 OR status = 'accepted'),
  UNIQUE(tenant_id, follower_id, followee_id),
  FOREIGN KEY(tenant_id, follower_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, followee_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX follows_out ON follows(tenant_id, follower_id, status, updated_at DESC, id DESC, followee_id, grant_epoch);
CREATE INDEX follows_in ON follows(tenant_id, followee_id, status, grant_epoch, updated_at DESC, id DESC, follower_id);

CREATE TABLE blocks (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  CHECK(actor_id <> other_id),
  UNIQUE(tenant_id, actor_id, other_id),
  FOREIGN KEY(tenant_id, actor_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, other_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX blocks_reverse ON blocks(tenant_id, other_id, actor_id);

-- Reason-code-only account reports (zero free-text UGC in M6a).
CREATE TABLE account_reports (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  reporter_id TEXT,
  target_user_id TEXT NOT NULL,
  reason_code TEXT NOT NULL CHECK(reason_code IN ('offensive_handle', 'impersonation', 'harassment')),
  created_at BIGINT NOT NULL,
  resolved_at BIGINT,
  FOREIGN KEY(tenant_id, reporter_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, target_user_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX account_reports_open ON account_reports(tenant_id, resolved_at, created_at, id);

-- Strictly owner-private workout backups. Social endpoints NEVER select, parse, or return private_json.
CREATE TABLE workouts (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  revision BIGINT NOT NULL CHECK(revision > 0),
  finished_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  private_json TEXT,
  deleted_at BIGINT,
  UNIQUE(tenant_id, user_id, id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX sync_changes ON workouts(tenant_id, user_id, updated_at, id);
CREATE INDEX workouts_consistency ON workouts(tenant_id, user_id, deleted_at, finished_at);

-- Allowlisted shareable workout summary projection (day-only date YYYY-MM-DD, never clock time, gym name, or private notes).
CREATE TABLE workout_summaries (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  workout_id TEXT NOT NULL,
  revision BIGINT NOT NULL CHECK(revision > 0),
  finished_at BIGINT NOT NULL,
  day_iso TEXT NOT NULL CHECK(length(day_iso) = 10),
  routine_name TEXT NOT NULL CHECK(length(routine_name) BETWEEN 1 AND 80),
  duration_min INTEGER NOT NULL CHECK(duration_min BETWEEN 0 AND 1440),
  sets_count INTEGER NOT NULL CHECK(sets_count BETWEEN 0 AND 1000),
  pr_count INTEGER NOT NULL DEFAULT 0 CHECK(pr_count >= 0),
  exercises_json TEXT NOT NULL,
  weights_json TEXT,
  updated_at BIGINT NOT NULL,
  UNIQUE(tenant_id, user_id, workout_id),
  FOREIGN KEY(tenant_id, user_id, workout_id) REFERENCES workouts(tenant_id, user_id, id)
);
CREATE INDEX workout_summaries_recent ON workout_summaries(tenant_id, user_id, finished_at DESC, id DESC);

-- Shareable workout routine projection (omits weekday schedules, progression targets, and private notes).
CREATE TABLE user_routines (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  revision BIGINT NOT NULL CHECK(revision > 0),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 40),
  slots_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted_at BIGINT,
  UNIQUE(tenant_id, user_id, id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX routine_changes ON user_routines(tenant_id, user_id, updated_at, id);
CREATE INDEX routines_visible ON user_routines(tenant_id, user_id, deleted_at, updated_at DESC, id);

-- One-row precomputed consistency projection per user (eliminates N+1 and D1 100-param IN limits on rankings).
CREATE TABLE user_consistency (
  user_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  streak_weeks INTEGER NOT NULL DEFAULT 0 CHECK(streak_weeks >= 0),
  adherence_pct INTEGER NOT NULL DEFAULT 0 CHECK(adherence_pct BETWEEN 0 AND 100),
  workouts_28d INTEGER NOT NULL DEFAULT 0 CHECK(workouts_28d >= 0),
  workouts_total INTEGER NOT NULL DEFAULT 0 CHECK(workouts_total >= 0),
  this_week_workouts INTEGER NOT NULL DEFAULT 0 CHECK(this_week_workouts >= 0),
  weekly_target INTEGER NOT NULL DEFAULT 1 CHECK(weekly_target BETWEEN 1 AND 7),
  computed_at BIGINT NOT NULL,
  UNIQUE(tenant_id, user_id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id)
);

-- M6b tables (ready for post-lawyer-review Crew Feed photos & 1-level comments; writes stay locked in M6a).
CREATE TABLE checkins (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  workout_id TEXT NOT NULL,
  routine_name TEXT NOT NULL,
  sets_count INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  pr_count INTEGER NOT NULL,
  weights_json TEXT,
  caption TEXT NOT NULL CHECK(length(caption) <= 140),
  status TEXT NOT NULL CHECK(status IN ('pending', 'published', 'hidden', 'deleted', 'rejected')),
  photo_key TEXT,
  original_sha256 TEXT,
  photo_sha256 TEXT,
  photo_phash TEXT,
  photo_expires_at BIGINT,
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK(likes_count >= 0),
  comments_count INTEGER NOT NULL DEFAULT 0 CHECK(comments_count >= 0),
  created_at BIGINT NOT NULL,
  published_at BIGINT,
  deleted_at BIGINT,
  CHECK(status <> 'published' OR (published_at IS NOT NULL AND deleted_at IS NULL)),
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, user_id, workout_id),
  FOREIGN KEY(tenant_id, user_id, workout_id) REFERENCES workouts(tenant_id, user_id, id)
);
CREATE INDEX crew_stream ON checkins(tenant_id, user_id, status, published_at DESC, id DESC);
CREATE INDEX photo_sweep ON checkins(tenant_id, photo_expires_at, id);
CREATE INDEX photo_takedown ON checkins(tenant_id, photo_sha256, id);
CREATE INDEX original_takedown ON checkins(tenant_id, original_sha256, id);

CREATE TABLE comments (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  checkin_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  parent_comment_id TEXT,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 280),
  status TEXT NOT NULL CHECK(status IN ('pending', 'published', 'hidden', 'deleted', 'rejected')),
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK(likes_count >= 0),
  created_at BIGINT NOT NULL,
  deleted_at BIGINT,
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, checkin_id, id),
  FOREIGN KEY(tenant_id, checkin_id) REFERENCES checkins(tenant_id, id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, checkin_id, parent_comment_id) REFERENCES comments(tenant_id, checkin_id, id),
  CHECK(parent_comment_id IS NULL OR parent_comment_id <> id)
);
CREATE INDEX comment_thread ON comments(tenant_id, checkin_id, parent_comment_id, status, created_at DESC, id DESC);

CREATE TABLE likes (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  checkin_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE(tenant_id, checkin_id, user_id),
  FOREIGN KEY(tenant_id, checkin_id) REFERENCES checkins(tenant_id, id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id)
);

CREATE TABLE comment_likes (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  comment_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE(tenant_id, comment_id, user_id),
  FOREIGN KEY(tenant_id, comment_id) REFERENCES comments(tenant_id, id),
  FOREIGN KEY(tenant_id, user_id) REFERENCES users(tenant_id, id)
);

CREATE TABLE reports (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  reporter_id TEXT,
  checkin_id TEXT,
  comment_id TEXT,
  reason_code TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  due_at BIGINT NOT NULL,
  resolved_at BIGINT,
  CHECK((checkin_id IS NULL) <> (comment_id IS NULL)),
  FOREIGN KEY(tenant_id, reporter_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, checkin_id) REFERENCES checkins(tenant_id, id),
  FOREIGN KEY(tenant_id, comment_id) REFERENCES comments(tenant_id, id)
);
CREATE INDEX report_due ON reports(tenant_id, resolved_at, due_at, id);

CREATE TABLE blocked_hashes (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  algorithm TEXT NOT NULL CHECK(algorithm IN ('sha256', 'phash-v1')),
  digest TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  review_at BIGINT NOT NULL,
  UNIQUE(tenant_id, algorithm, digest)
);

CREATE TABLE receipts (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  result_id TEXT NOT NULL,
  result_status INTEGER NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE(tenant_id, actor_id, operation, idem_key),
  FOREIGN KEY(tenant_id, actor_id) REFERENCES users(tenant_id, id)
);
CREATE INDEX receipt_age ON receipts(tenant_id, created_at, id);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  staging_key TEXT,
  available_at BIGINT NOT NULL,
  lease_until BIGINT,
  lease_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  done_at BIGINT,
  UNIQUE(tenant_id, kind, dedupe_key)
);
CREATE INDEX jobs_ready ON jobs(tenant_id, done_at, available_at, id);

-- Anonymized erasure & backup-suppression ledger (no plaintext PII; preserves non-reissued founding numbers & handle quarantine).
CREATE TABLE deletion_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  member_number BIGINT NOT NULL CHECK(member_number > 0),
  username_hash TEXT,
  username_reserved_until BIGINT,
  deleted_at BIGINT NOT NULL,
  UNIQUE(tenant_id, user_id)
);
