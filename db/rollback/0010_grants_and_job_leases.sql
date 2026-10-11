DROP INDEX checkout_intents_open_user_idx;
ALTER TABLE billing_checkout_intents DROP COLUMN closed_at;
ALTER TABLE api_jobs DROP COLUMN lease_owner, DROP COLUMN lease_until;
ALTER TABLE api_keys DROP COLUMN media_version;
