-- Apply only after restoring code that does not use the new columns.
-- Export the ledger before rollback: it is financial audit history.
DROP TABLE api_usage_reservations;
ALTER TABLE api_usage_monthly_user DROP COLUMN reserved;
ALTER TABLE api_keys DROP COLUMN scopes, DROP COLUMN project_id;
DROP TABLE api_projects;
ALTER TABLE user_subscriptions DROP COLUMN provider_event_created;
