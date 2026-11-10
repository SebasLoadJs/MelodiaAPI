CREATE TABLE api_projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at TIMESTAMPTZ
);
CREATE INDEX api_projects_user_idx ON api_projects(user_id, created_at DESC);
ALTER TABLE api_keys ADD COLUMN project_id TEXT REFERENCES api_projects(id);
ALTER TABLE api_keys ADD COLUMN scopes TEXT[] NOT NULL DEFAULT ARRAY['*']::TEXT[];
UPDATE api_keys SET key_prefix = left(key_prefix, 4);
ALTER TABLE api_usage_monthly_user ADD COLUMN reserved INT NOT NULL DEFAULT 0 CHECK(reserved >= 0);
CREATE TABLE api_usage_reservations (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  api_key_id TEXT REFERENCES api_keys(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES api_projects(id) ON DELETE SET NULL,
  month_start DATE NOT NULL,
  endpoint TEXT NOT NULL,
  credits INT NOT NULL CHECK (credits BETWEEN 1 AND 10000),
  state TEXT NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'charged', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '1 hour',
  settled_at TIMESTAMPTZ,
  status_code INT,
  duration_ms INT
);
CREATE INDEX api_usage_expiry_idx ON api_usage_reservations(expires_at) WHERE state = 'reserved';
CREATE INDEX api_usage_user_time_idx ON api_usage_reservations(user_id, created_at DESC);
ALTER TABLE user_subscriptions ADD COLUMN provider_event_created BIGINT NOT NULL DEFAULT 0;
