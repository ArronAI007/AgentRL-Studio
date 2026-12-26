import {
  boolean,
  bigint,
  bigserial,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const environmentVersions = pgTable("environment_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  provider: text("provider").notNull(),
  source: text("source").notNull(),
  spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
  visibility: text("visibility").notNull().default("project"),
  ownerTeamId: text("owner_team_id"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const harnessVersions = pgTable("harness_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  kind: text("kind").notNull(),
  executable: text("executable").notNull(),
  defaultArgs: jsonb("default_args").$type<string[]>().notNull(),
  capabilityManifest: jsonb("capability_manifest")
    .$type<Record<string, unknown>>()
    .notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const modelEndpoints = pgTable("model_endpoints", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  provider: text("provider").notNull(),
  baseUrl: text("base_url").notNull(),
  model: text("model").notNull(),
  revision: text("revision"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verifierVersions = pgTable("verifier_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  kind: text("kind").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull(),
  visibility: text("visibility").notNull().default("project"),
  ownerTeamId: text("owner_team_id"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const taskVersions = pgTable("task_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  environmentId: text("environment_id").notNull(),
  harnessVersionId: text("harness_version_id").notNull(),
  verifierVersionId: text("verifier_version_id").notNull(),
  inputSchema: jsonb("input_schema").$type<Record<string, unknown>>().notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const experiments = pgTable("experiments", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  datasetVersionId: text("dataset_version_id"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rollouts = pgTable(
  "rollouts",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    experimentId: text("experiment_id").notNull(),
    taskVersionId: text("task_version_id").notNull(),
    harnessVersionId: text("harness_version_id").notNull(),
    modelEndpointId: text("model_endpoint_id").notNull(),
    verifierVersionId: text("verifier_version_id").notNull(),
    status: text("status").notNull(),
    attempt: integer("attempt").notNull().default(0),
    verificationAttempt: integer("verification_attempt").notNull().default(0),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    episodeDigest: text("episode_digest"),
    rawSessionArtifactDigest: text("raw_session_artifact_digest"),
    finalStateDigest: text("final_state_digest"),
    finalStateArtifactDigest: text("final_state_artifact_digest"),
    rewardDigest: text("reward_digest"),
    reward: doublePrecision("reward"),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    evaluationRunId: text("evaluation_run_id"),
    integrityStatus: text("integrity_status").notNull().default("not_checked"),
    integrityReport: jsonb("integrity_report")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (table) => [index("rollouts_project_created_idx").on(table.projectId, table.createdAt)],
);

export const rolloutEvents = pgTable(
  "rollout_events",
  {
    sequence: bigserial("sequence", { mode: "number" }).primaryKey(),
    rolloutId: text("rollout_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("rollout_events_rollout_sequence_idx").on(table.rolloutId, table.sequence),
  ],
);

export const artifacts = pgTable("artifacts", {
  digest: text("digest").primaryKey(),
  uri: text("uri").notNull(),
  mediaType: text("media_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("outbox_events_pending_idx").on(table.createdAt)],
);

export const datasetVersions = pgTable("dataset_versions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: text("version").notNull(),
  digest: text("digest").notNull(),
  format: text("format").notNull(),
  artifactDigest: text("artifact_digest").notNull(),
  experimentId: text("experiment_id"),
  rolloutIds: jsonb("rollout_ids").$type<string[]>().notNull().default([]),
  recordCount: integer("record_count").notNull().default(0),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const trainingRuns = pgTable("training_runs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  experimentId: text("experiment_id").notNull(),
  backendId: text("backend_id").notNull(),
  backendVersion: text("backend_version").notNull(),
  backendDigest: text("backend_digest").notNull(),
  status: text("status").notNull(),
  attempt: integer("attempt").notNull().default(0),
  datasetVersionId: text("dataset_version_id"),
  baseModelEndpointId: text("base_model_endpoint_id"),
  trainedModelEndpointId: text("trained_model_endpoint_id"),
  recipe: jsonb("recipe").$type<Record<string, unknown>>().notNull().default({}),
  metrics: jsonb("metrics").$type<Record<string, number>>().notNull().default({}),
  progress: doublePrecision("progress").notNull().default(0),
  message: text("message"),
  externalJobId: text("external_job_id"),
  resultArtifactDigest: text("result_artifact_digest"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const evaluationRuns = pgTable(
  "evaluation_runs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    experimentId: text("experiment_id").notNull(),
    trainingRunId: text("training_run_id"),
    stage: text("stage").notNull(),
    modelEndpointId: text("model_endpoint_id").notNull(),
    status: text("status").notNull(),
    rolloutCount: integer("rollout_count").notNull(),
    meanReward: doublePrecision("mean_reward"),
    passRate: doublePrecision("pass_rate"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("evaluation_runs_experiment_created_idx").on(
      table.experimentId,
      table.createdAt,
    ),
  ],
);

export const teams = pgTable(
  "teams",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("teams_project_created_idx").on(table.projectId, table.createdAt)],
);

export const teamMembers = pgTable(
  "team_members",
  {
    teamId: text("team_id").notNull(),
    principalId: text("principal_id").notNull(),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.principalId] }),
    index("team_members_principal_idx").on(table.principalId),
    index("team_members_team_idx").on(table.teamId),
  ],
);

export const executionPolicies = pgTable("execution_policies", {
  projectId: text("project_id").primaryKey(),
  runtime: text("runtime").notNull().default("docker"),
  sandboxNetwork: text("sandbox_network").notNull().default("bridge"),
  maxActiveRollouts: integer("max_active_rollouts").notNull().default(8),
  requireRewardIntegrity: boolean("require_reward_integrity")
    .notNull()
    .default(true),
  labels: jsonb("labels").$type<Record<string, string>>().notNull().default({}),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pluginManifests = pgTable(
  "plugin_manifests",
  {
    id: text("id").notNull(),
    version: text("version").notNull(),
    projectId: text("project_id").notNull(),
    kind: text("kind").notNull(),
    entrypoint: text("entrypoint").notNull(),
    digest: text("digest").notNull(),
    manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull(),
    registeredBy: text("registered_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.version] }),
    index("plugin_manifests_project_kind_idx").on(
      table.projectId,
      table.kind,
      table.createdAt,
    ),
  ],
);
