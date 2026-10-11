ALTER TABLE api_keys ADD COLUMN media_version INT NOT NULL DEFAULT 0;
ALTER TABLE api_jobs ADD COLUMN lease_owner TEXT;
ALTER TABLE api_jobs ADD COLUMN lease_until TIMESTAMPTZ;
ALTER TABLE billing_checkout_intents ADD COLUMN closed_at TIMESTAMPTZ;
CREATE UNIQUE INDEX checkout_intents_open_user_idx ON billing_checkout_intents(user_id) WHERE closed_at IS NULL;
