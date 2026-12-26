CREATE TABLE IF NOT EXISTS teams (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id),
  name text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS teams_project_created_idx
  ON teams(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS team_members (
  team_id text NOT NULL REFERENCES teams(id),
  principal_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('member', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, principal_id)
);

ALTER TABLE environment_versions
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'project'
    CHECK (visibility IN ('project', 'private')),
  ADD COLUMN IF NOT EXISTS owner_team_id text REFERENCES teams(id);

ALTER TABLE verifier_versions
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'project'
    CHECK (visibility IN ('project', 'private')),
  ADD COLUMN IF NOT EXISTS owner_team_id text REFERENCES teams(id);

ALTER TABLE rollouts
  ADD COLUMN IF NOT EXISTS integrity_status text NOT NULL DEFAULT 'not_checked'
    CHECK (integrity_status IN ('not_checked', 'passed', 'violation')),
  ADD COLUMN IF NOT EXISTS integrity_report jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS environment_versions_visibility_idx
  ON environment_versions(project_id, visibility, owner_team_id);

CREATE INDEX IF NOT EXISTS verifier_versions_visibility_idx
  ON verifier_versions(project_id, visibility, owner_team_id);

CREATE TABLE IF NOT EXISTS execution_policies (
  project_id text PRIMARY KEY REFERENCES projects(id),
  runtime text NOT NULL CHECK (runtime IN ('docker', 'kubernetes', 'slurm')),
  sandbox_network text NOT NULL DEFAULT 'bridge'
    CHECK (sandbox_network IN ('none', 'bridge')),
  max_active_rollouts integer NOT NULL DEFAULT 8
    CHECK (max_active_rollouts >= 1 AND max_active_rollouts <= 1000),
  require_reward_integrity boolean NOT NULL DEFAULT true,
  labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_manifests (
  id text NOT NULL,
  version text NOT NULL,
  project_id text NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK (
    kind IN ('environment', 'verifier', 'trainer', 'harness', 'policy')
  ),
  entrypoint text NOT NULL,
  digest text NOT NULL CHECK (digest LIKE 'sha256:%'),
  manifest jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('declared', 'verified')),
  registered_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version)
);

CREATE INDEX IF NOT EXISTS plugin_manifests_project_kind_idx
  ON plugin_manifests(project_id, kind, created_at DESC);
