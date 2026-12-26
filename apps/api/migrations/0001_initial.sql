CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS environment_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  provider text NOT NULL,
  source text NOT NULL,
  spec jsonb NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS harness_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  kind text NOT NULL,
  executable text NOT NULL,
  default_args jsonb NOT NULL DEFAULT '[]'::jsonb,
  capability_manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS model_endpoints (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  provider text NOT NULL,
  base_url text NOT NULL,
  model text NOT NULL,
  revision text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verifier_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  kind text NOT NULL,
  config jsonb NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS task_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  name text NOT NULL,
  description text NOT NULL,
  environment_id text NOT NULL REFERENCES environment_versions(id),
  harness_version_id text NOT NULL REFERENCES harness_versions(id),
  verifier_version_id text NOT NULL REFERENCES verifier_versions(id),
  input_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS experiments (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  dataset_version_id text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rollouts (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  experiment_id text NOT NULL REFERENCES experiments(id),
  task_version_id text NOT NULL REFERENCES task_versions(id),
  harness_version_id text NOT NULL REFERENCES harness_versions(id),
  model_endpoint_id text NOT NULL REFERENCES model_endpoints(id),
  verifier_version_id text NOT NULL REFERENCES verifier_versions(id),
  status text NOT NULL CHECK (
    status IN ('queued', 'running', 'verifying', 'succeeded', 'failed', 'cancelled')
  ),
  attempt integer NOT NULL DEFAULT 0,
  verification_attempt integer NOT NULL DEFAULT 0,
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  episode_digest text,
  raw_session_artifact_digest text,
  final_state_digest text,
  final_state_artifact_digest text,
  reward_digest text,
  reward double precision,
  failure_code text,
  failure_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  lease_expires_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS rollouts_project_created_idx
  ON rollouts(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rollout_events (
  sequence bigserial PRIMARY KEY,
  rollout_id text NOT NULL REFERENCES rollouts(id),
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rollout_events_rollout_sequence_idx
  ON rollout_events(rollout_id, sequence);

CREATE TABLE IF NOT EXISTS artifacts (
  digest text PRIMARY KEY CHECK (digest LIKE 'sha256:%'),
  uri text NOT NULL,
  media_type text NOT NULL,
  size_bytes bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('rollout', 'verification', 'training', 'evaluation')),
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS outbox_events_pending_idx
  ON outbox_events(created_at)
  WHERE published_at IS NULL;

CREATE TABLE IF NOT EXISTS dataset_versions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  version text NOT NULL,
  digest text NOT NULL,
  format text NOT NULL CHECK (format IN ('jsonl', 'parquet')),
  artifact_digest text NOT NULL REFERENCES artifacts(digest),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training_runs (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  experiment_id text NOT NULL REFERENCES experiments(id),
  backend_id text NOT NULL,
  backend_version text NOT NULL,
  backend_digest text NOT NULL,
  status text NOT NULL,
  external_job_id text,
  result_artifact_digest text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
