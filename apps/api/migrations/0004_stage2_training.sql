ALTER TABLE dataset_versions
  ADD COLUMN IF NOT EXISTS experiment_id text REFERENCES experiments(id),
  ADD COLUMN IF NOT EXISTS rollout_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS record_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE training_runs
  ADD COLUMN IF NOT EXISTS dataset_version_id text REFERENCES dataset_versions(id),
  ADD COLUMN IF NOT EXISTS base_model_endpoint_id text REFERENCES model_endpoints(id),
  ADD COLUMN IF NOT EXISTS trained_model_endpoint_id text REFERENCES model_endpoints(id),
  ADD COLUMN IF NOT EXISTS recipe jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS progress double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS message text,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE training_runs
  ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS training_runs_project_created_idx
  ON training_runs(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  experiment_id text NOT NULL REFERENCES experiments(id),
  training_run_id text REFERENCES training_runs(id),
  stage text NOT NULL CHECK (stage IN ('before', 'after')),
  model_endpoint_id text NOT NULL REFERENCES model_endpoints(id),
  status text NOT NULL CHECK (
    status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')
  ),
  rollout_count integer NOT NULL,
  mean_reward double precision,
  pass_rate double precision,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS evaluation_runs_experiment_created_idx
  ON evaluation_runs(experiment_id, created_at DESC);

ALTER TABLE rollouts
  ADD COLUMN IF NOT EXISTS evaluation_run_id text REFERENCES evaluation_runs(id);

CREATE INDEX IF NOT EXISTS rollouts_evaluation_run_idx
  ON rollouts(evaluation_run_id);
