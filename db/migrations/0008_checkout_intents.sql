CREATE TABLE billing_checkout_intents (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  intent_key TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES api_plans(id),
  payload JSONB NOT NULL,
  session_id TEXT,
  session_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY(user_id,intent_key)
);
