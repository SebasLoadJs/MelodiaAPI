-- 0006_api_plans_admin

ALTER TABLE api_plans
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE api_plans
  ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS api_plans_active_idx ON api_plans (active);
CREATE INDEX IF NOT EXISTS api_plans_sort_idx ON api_plans (sort_order, price_cents);

-- Give the default plans a nicer ordering
UPDATE api_plans SET sort_order = 0 WHERE id = 'free';
UPDATE api_plans SET sort_order = 10 WHERE id = 'pro';
