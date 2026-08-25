-- 0003_api_keys_billing

CREATE TABLE IF NOT EXISTS api_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  price_cents INT NOT NULL DEFAULT 0,
  monthly_request_limit INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_plans_price_idx ON api_plans (price_cents);

-- Seed minimal plans (id is stable; edit later from DB if needed)
INSERT INTO api_plans (id, name, description, currency, price_cents, monthly_request_limit)
VALUES
  ('free', 'Free', 'Plan gratuito', 'USD', 0, 3000),
  ('pro', 'Pro', 'Plan pago', 'USD', 999, 100000)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_subscriptions (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES api_plans(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_subscriptions_plan_idx ON user_subscriptions (plan_id);
CREATE INDEX IF NOT EXISTS user_subscriptions_status_idx ON user_subscriptions (status);
CREATE INDEX IF NOT EXISTS user_subscriptions_period_end_idx ON user_subscriptions (current_period_end);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS api_keys_hash_unique ON api_keys (key_hash);
CREATE INDEX IF NOT EXISTS api_keys_user_idx ON api_keys (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS api_keys_prefix_idx ON api_keys (key_prefix);
CREATE INDEX IF NOT EXISTS api_keys_revoked_idx ON api_keys (revoked_at);

CREATE TABLE IF NOT EXISTS api_usage_monthly_user (
  month_start DATE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month_start, user_id)
);

CREATE INDEX IF NOT EXISTS api_usage_monthly_user_user_idx ON api_usage_monthly_user (user_id, month_start DESC);

CREATE TABLE IF NOT EXISTS api_usage_monthly_key (
  month_start DATE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month_start, user_id, api_key_id)
);

CREATE INDEX IF NOT EXISTS api_usage_monthly_key_user_idx ON api_usage_monthly_key (user_id, month_start DESC);
