-- 0002_notification_clears

CREATE TABLE IF NOT EXISTS notification_clears (
  user_id TEXT PRIMARY KEY,
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_clears_cleared_idx ON notification_clears (cleared_at DESC);
