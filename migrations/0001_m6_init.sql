-- C' Lifts Milestone 6 (M6a + M6b compatible) relational schema.
-- Plain SQLite / Cloudflare D1 SQL, portable to PostgreSQL (text UUIDs, integer flags, UTC epoch ms in BIGINT).
-- Every tenant gets a UUID and a serialized counter row; member_number is strictly monotonic and never reissued.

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
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 30),
  member_number BIGINT NOT NULL CHECK(member_number > 0),
  cloud_sync_opt_in_at BIGINT,
  planned_days_per_week INTEGER NOT NULL DEFAULT 1 CHECK(planned_days_per_week BETWEEN 1 AND 7),
  tz_offset_min INTEGER NOT NULL DEFAULT 0 CHECK(tz_offset_min BETWEEN -840 AND 840),
  crew_opt_in_at BIGINT,
  created_at BIGINT NOT NULL,
  deleted_at BIGINT,
  UNIQUE(tenant_id, id),
  UNIQUE(tenant_id, issuer, subject),
  UNIQUE(tenant_id, member_number)
);

CREATE TABLE friendships (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  lo TEXT NOT NULL,
  hi TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending', 'accepted', 'removed')),
  updated_at BIGINT NOT NULL,
  CHECK(lo < hi),
  CHECK(requested_by IN (lo, hi)),
  UNIQUE(tenant_id, lo, hi),
  FOREIGN KEY(tenant_id, lo) REFERENCES users(tenant_id, id),
  FOREIGN KEY(tenant_id, hi) REFERENCES users(tenant_id, id)
);
CREATE INDEX friends_left ON friendships(tenant_id, lo, status, hi);
CREATE INDEX friends_right ON friendships(tenant_id, hi, status, lo);

CREATE TABLE invites (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  uses_left INTEGER NOT NULL CHECK(uses_left >= 0),
  UNIQUE(tenant_id, code_hash),
  FOREIGN KEY(tenant_id, creator_id) REFERENCES users(tenant_id, id)
);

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

-- Anonymized erasure & backup-suppression ledger (no plaintext PII; preserves non-reissued founding numbers).
CREATE TABLE deletion_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  member_number BIGINT NOT NULL CHECK(member_number > 0),
  deleted_at BIGINT NOT NULL,
  UNIQUE(tenant_id, user_id)
);
