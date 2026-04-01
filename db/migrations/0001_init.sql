-- 0001_init

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  password_algo TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_resets_token_idx ON password_resets (token_hash);
CREATE INDEX IF NOT EXISTS password_resets_expires_idx ON password_resets (expires_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('user', 'role', 'global')),
  user_id TEXT,
  role TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT,
  kind TEXT NOT NULL DEFAULT 'generic',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_scope_created_idx ON notifications (scope, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_role_created_idx ON notifications (role, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  read_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS notification_reads_user_idx ON notification_reads (user_id, read_at DESC);

CREATE TABLE IF NOT EXISTS monitor_targets (
  target TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS monitor_state (
  target TEXT PRIMARY KEY,
  up BOOLEAN,
  fails INT NOT NULL DEFAULT 0,
  last_change_at TIMESTAMPTZ,
  last_notified_at TIMESTAMPTZ,
  last_status INT,
  last_checked_at TIMESTAMPTZ,
  last_latency_ms INT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS monitor_incidents (
  id BIGSERIAL PRIMARY KEY,
  target TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  start_status INT,
  start_error TEXT,
  end_status INT
);

CREATE INDEX IF NOT EXISTS monitor_incidents_target_idx ON monitor_incidents (target, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS monitor_incidents_open_unique ON monitor_incidents (target) WHERE ended_at IS NULL;
