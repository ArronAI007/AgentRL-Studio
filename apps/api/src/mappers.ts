import type {
  Rollout,
  RolloutStatus,
  TaskSpec,
  VersionedRef,
} from "@agentrl/domain";
import type { InferSelectModel } from "drizzle-orm";
import type {
  environmentVersions,
  experiments,
  harnessVersions,
  modelEndpoints,
  rollouts,
  taskVersions,
  verifierVersions,
} from "./db/schema.js";

type RolloutRow = InferSelectModel<typeof rollouts>;
type TaskRow = InferSelectModel<typeof taskVersions>;
type EnvironmentRow = InferSelectModel<typeof environmentVersions>;
type HarnessRow = InferSelectModel<typeof harnessVersions>;
type ModelRow = InferSelectModel<typeof modelEndpoints>;
type VerifierRow = InferSelectModel<typeof verifierVersions>;
type ExperimentRow = InferSelectModel<typeof experiments>;

export function toTaskSpec(
  row: TaskRow,
  environment: EnvironmentRow,
  harness: HarnessRow,
  verifier: VerifierRow,
): TaskSpec {
  return {
    id: row.id,
    version: row.version,
    digest: row.digest as TaskSpec["digest"],
    projectId: row.projectId,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    name: row.name,
    description: row.description,
    environment: ref(
      environment.id,
      environment.version,
      environment.digest,
    ),
    defaultHarness: ref(harness.id, harness.version, harness.digest),
    verifier: ref(verifier.id, verifier.version, verifier.digest),
    inputSchema: row.inputSchema,
    metadata: row.metadata,
  };
}

export function toRollout(
  row: RolloutRow,
  task: TaskRow,
  environment: EnvironmentRow,
  harness: HarnessRow,
  model: ModelRow,
  verifier: VerifierRow,
): Rollout {
  return {
    id: row.id,
    projectId: row.projectId,
    experimentId: row.experimentId,
    task: ref(task.id, task.version, task.digest),
    environment: ref(
      environment.id,
      environment.version,
      environment.digest,
    ),
    harness: ref(harness.id, harness.version, harness.digest),
    modelEndpoint: ref(model.id, model.version, model.digest),
    verifier: ref(verifier.id, verifier.version, verifier.digest),
    status: row.status as RolloutStatus,
    attempt: row.attempt,
    input: row.input,
    ...(row.episodeDigest
      ? {
          episodeDigest: row.episodeDigest as NonNullable<
            Rollout["episodeDigest"]
          >,
        }
      : {}),
    ...(row.rawSessionArtifactDigest
      ? {
            rawSessionArtifactDigest:
            row.rawSessionArtifactDigest as NonNullable<
              Rollout["rawSessionArtifactDigest"]
            >,
        }
      : {}),
    ...(row.finalStateDigest
      ? {
          finalStateDigest: row.finalStateDigest as NonNullable<
            Rollout["finalStateDigest"]
          >,
        }
      : {}),
    ...(row.finalStateArtifactDigest
      ? {
          finalStateArtifactDigest:
            row.finalStateArtifactDigest as NonNullable<
              Rollout["finalStateArtifactDigest"]
            >,
        }
      : {}),
    ...(row.rewardDigest
      ? {
          rewardDigest: row.rewardDigest as NonNullable<
            Rollout["rewardDigest"]
          >,
        }
      : {}),
    ...(row.reward === null ? {} : { reward: row.reward }),
    ...(row.failureCode ? { failureCode: row.failureCode } : {}),
    ...(row.failureMessage ? { failureMessage: row.failureMessage } : {}),
    createdAt: row.createdAt.toISOString(),
    integrityStatus:
      row.integrityStatus as NonNullable<Rollout["integrityStatus"]>,
    integrityReport: row.integrityReport,
    ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
    ...(row.completedAt ? { completedAt: row.completedAt.toISOString() } : {}),
  };
}

export function toExperiment(row: ExperimentRow): Record<string, unknown> {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    ...(row.datasetVersionId
      ? { datasetVersionId: row.datasetVersionId }
      : {}),
  };
}

function ref(id: string, version: string, digest: string): VersionedRef {
  return { id, version, digest: digest as VersionedRef["digest"] };
}
