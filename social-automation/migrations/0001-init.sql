-- MealPrepAI Social Media Automation — Initial Turso/libSQL Schema
-- Source spec: MealPrepAI-n8n-spec.md v1.0
-- Apply to a dedicated Turso database per environment (dev, test, prod).
-- Note: SQLite/libSQL enforces foreign keys per connection; every connection
-- or Turso /v2/pipeline request must execute `PRAGMA foreign_keys = ON`.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brand_settings (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  knowledge_json TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Chicago',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brand_settings(id),
  week_key TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 5),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  format TEXT NOT NULL CHECK(format IN ('video', 'graphic')),
  status TEXT NOT NULL CHECK(status IN (
    'draft',
    'generating',
    'pending_approval',
    'approved',
    'rejected',
    'failed',
    'superseded'
  )),
  payload_json TEXT NOT NULL,
  media_url TEXT,
  media_hash TEXT,
  approved_hash TEXT,
  generation_job_id TEXT,
  scheduled_at TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  slack_message_ts TEXT,
  -- Additive operational columns (open decision 1.1 #2; nullable/defaulted so spec queries stay compatible)
  slack_channel_id TEXT,
  revision_feedback TEXT,
  generation_attempts INTEGER NOT NULL DEFAULT 0,
  estimated_cost_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(brand_id, week_key, slot, version)
);

CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES content(id),
  platform TEXT NOT NULL CHECK(platform IN ('facebook', 'instagram')),
  account_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN (
    'queued',
    'submitting',
    'scheduled',
    'published',
    'failed',
    'needs_review',
    'cancelled'
  )),
  remote_id TEXT,
  lease_until TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  scheduled_at TEXT NOT NULL,
  published_at TEXT,
  last_error TEXT,
  UNIQUE(content_id, platform, account_id)
);

CREATE TABLE IF NOT EXISTS analytics (
  publication_id TEXT NOT NULL REFERENCES publications(id),
  captured_at TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  PRIMARY KEY(publication_id, captured_at)
);

CREATE TABLE IF NOT EXISTS processed_events (
  event_id TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS content_queue ON content(brand_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS publication_queue ON publications(status, scheduled_at);

-- Open decision 1.1 #1: prevent two active/live versions of the same slot at once.
-- Allows a rejected or failed slot to be refilled with version + 1, and lets Revise supersede
-- the current version before inserting the next version. Remove 'rejected' from NOT IN if
-- rejected slots must remain permanently closed.
CREATE UNIQUE INDEX IF NOT EXISTS content_one_live_slot
  ON content(brand_id, week_key, slot)
  WHERE status NOT IN ('superseded', 'rejected', 'failed');

INSERT OR IGNORE INTO schema_migrations (version, applied_at)
VALUES ('0001-init', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
