ALTER TABLE user_subscriptions ADD COLUMN provider_status TEXT;
CREATE UNIQUE INDEX api_plans_stripe_price_unique ON api_plans(stripe_price_id) WHERE stripe_price_id IS NOT NULL;
