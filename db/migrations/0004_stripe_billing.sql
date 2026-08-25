-- 0004_stripe_billing

ALTER TABLE api_plans
  ADD COLUMN IF NOT EXISTS stripe_price_id TEXT;

CREATE INDEX IF NOT EXISTS api_plans_stripe_price_idx ON api_plans (stripe_price_id);

ALTER TABLE user_subscriptions
  ADD COLUMN IF NOT EXISTS provider TEXT;

ALTER TABLE user_subscriptions
  ADD COLUMN IF NOT EXISTS provider_customer_id TEXT;

ALTER TABLE user_subscriptions
  ADD COLUMN IF NOT EXISTS provider_subscription_id TEXT;

ALTER TABLE user_subscriptions
  ADD COLUMN IF NOT EXISTS provider_price_id TEXT;

CREATE INDEX IF NOT EXISTS user_subscriptions_provider_idx ON user_subscriptions (provider);
CREATE UNIQUE INDEX IF NOT EXISTS user_subscriptions_provider_sub_unique
  ON user_subscriptions (provider, provider_subscription_id);

CREATE TABLE IF NOT EXISTS billing_webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);

CREATE INDEX IF NOT EXISTS billing_webhook_events_received_idx
  ON billing_webhook_events (received_at DESC);
