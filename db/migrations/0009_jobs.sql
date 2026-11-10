CREATE TABLE api_jobs (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  api_key_id TEXT REFERENCES api_keys(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES api_projects(id) ON DELETE SET NULL,
  reservation_id UUID NOT NULL REFERENCES api_usage_reservations(id),
  kind TEXT NOT NULL CHECK (kind IN ('ocr','screenshot','tts','youtube-audio')),
  input JSONB NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','active','completed','failed','canceled')),
  result JSONB,
  file_id UUID,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX api_jobs_user_idx ON api_jobs(user_id,created_at DESC);
CREATE TABLE api_job_files (
  id UUID PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES api_jobs(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  bytes BIGINT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '24 hours'
);
