import { randomUUID } from "node:crypto";
import type {
  DatasetVersion,
  EvaluationRun,
  TrainingRun,
} from "@agentrl/domain";
import {
  canonicalJson,
  contentDigest,
  sha256Digest,
} from "@agentrl/domain";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  type SQL,
} from "drizzle-orm";
import type { Pool } from "pg";
import type { ArtifactStore } from "./artifacts.js";
import type { Database } from "./db/client.js";
import {
  artifacts,
  datasetVersions,
  evaluationRuns,
  experiments,
  harnessVersions,
  modelEndpoints,
  outboxEvents,
  rolloutEvents,
  rollouts,
  taskVersions,
  trainingRuns,
  verifierVersions,
} from "./db/schema.js";
import { ApiError } from "./errors.js";
import {
  assertProjectRolloutCapacity,
  getProjectExecutionPolicy,
} from "./stage4.js";

export interface ExportDatasetInput {
  id: string;
  version: string;
  projectId: string;
  experimentId?: string;
  rolloutIds?: string[];
  format: "jsonl";
  metadata: Record<string, unknown>;
  createdBy: string;
}

export interface CreateTrainingRunInput {
  id: string;
  projectId: string;
  experimentId: string;
  datasetVersionId: string;
  baseModelEndpointId: string;
  trainedModelEndpointId?: string;
  backend: {
    id: string;
    version: string;
    config: Record<string, unknown>;
  };
  hyperparameters: Record<string, unknown>;
  createdBy: string;
}

export interface CreateEvaluationRunInput {
  id: string;
  projectId: string;
  experimentId: string;
  trainingRunId?: string;
  stage: "before" | "after";
  modelEndpointId: string;
  taskVersionIds: string[];
  input: Record<string, unknown>;
  createdBy: string;
}

export class Stage2Service {
  constructor(
    readonly db: Database,
    readonly pool: Pool,
    readonly artifacts: ArtifactStore,
  ) {}

  async exportDataset(input: ExportDatasetInput): Promise<DatasetVersion> {
    const conditions: SQL[] = [
      eq(rollouts.projectId, input.projectId),
      eq(rollouts.status, "succeeded"),
      isNotNull(rollouts.episodeDigest),
      isNotNull(rollouts.reward),
      isNull(rollouts.evaluationRunId),
    ];
    if (input.experimentId) {
      conditions.push(eq(rollouts.experimentId, input.experimentId));
    }
    const requestedRolloutIds = input.rolloutIds
      ? [...new Set(input.rolloutIds)]
      : [];
    if (requestedRolloutIds.length > 0) {
      conditions.push(inArray(rollouts.id, requestedRolloutIds));
    }

    const selected = await this.db
      .select()
      .from(rollouts)
      .where(and(...conditions))
      .orderBy(rollouts.createdAt);
    if (selected.length === 0) {
      throw new ApiError(
        400,
        "empty_dataset",
        "No finalized successful rollouts matched the dataset selection",
      );
    }
    if (
      requestedRolloutIds.length > 0 &&
      selected.length !== requestedRolloutIds.length
    ) {
      throw new ApiError(
        400,
        "invalid_rollout_selection",
        "Every requested rollout must be a finalized training rollout in the project",
      );
    }

    const records: Array<Record<string, unknown>> = [];
    for (const rollout of selected) {
      if (!rollout.episodeDigest) {
        continue;
      }
      const bytes = await this.artifacts.get(rollout.episodeDigest);
      const episode = JSON.parse(
        Buffer.from(bytes).toString("utf8"),
      ) as Record<string, unknown>;
      const episodeReward = episode.reward as
        | { scalar?: unknown }
        | undefined;
      if (
        episode.schemaVersion !== "agentrl.episode/v1" ||
        episode.rolloutId !== rollout.id ||
        !episodeReward ||
        typeof episodeReward.scalar !== "number" ||
        episodeReward.scalar !== rollout.reward
      ) {
        throw new ApiError(
          409,
          "invalid_final_episode",
          `Finalized episode for rollout ${rollout.id} is inconsistent`,
        );
      }
      records.push({
        schemaVersion: "agentrl.dataset-record/v1",
        episode,
        provenance: {
          taskId: episode.taskId,
          taskVersionId: rollout.taskVersionId,
          experimentId: rollout.experimentId,
          rolloutInput: rollout.input,
          environmentDigest: episode.environmentDigest,
          harness: episode.harness,
          policyModel: episode.policyModel,
          finalStateDigest: episode.finalStateDigest,
          reward: episode.reward,
        },
      });
    }
    records.sort((left, right) => {
      const leftEpisode = left.episode as { episodeId?: string };
      const rightEpisode = right.episode as { episodeId?: string };
      return (leftEpisode.episodeId ?? "").localeCompare(
        rightEpisode.episodeId ?? "",
      );
    });

    const content = Buffer.from(
      records.map((record) => `${canonicalJson(record)}\n`).join(""),
      "utf8",
    );
    const digest = sha256Digest(content);
    const stored = await this.artifacts.put(content, digest);
    await this.db
      .insert(artifacts)
      .values({
        digest,
        uri: stored.uri,
        mediaType: "application/x-ndjson",
        sizeBytes: stored.sizeBytes,
      })
      .onConflictDoNothing();

    const rolloutIds = selected.map((rollout) => rollout.id);
    const [row] = await this.db
      .insert(datasetVersions)
      .values({
        id: input.id,
        projectId: input.projectId,
        version: input.version,
        digest,
        format: input.format,
        artifactDigest: digest,
        experimentId: input.experimentId ?? null,
        rolloutIds,
        recordCount: records.length,
        metadata: input.metadata,
        createdBy: input.createdBy,
      })
      .returning();
    if (!row) {
      throw new ApiError(500, "dataset_insert_failed", "Dataset was not inserted");
    }
    return toDatasetVersion(row);
  }

  async getDataset(id: string): Promise<DatasetVersion> {
    const [row] = await this.db
      .select()
      .from(datasetVersions)
      .where(eq(datasetVersions.id, id))
      .limit(1);
    if (!row) {
      throw new ApiError(404, "dataset_not_found", `Dataset not found: ${id}`);
    }
    return toDatasetVersion(row);
  }

  async listDatasets(projectId = ""): Promise<DatasetVersion[]> {
    const rows = await this.db
      .select()
      .from(datasetVersions)
      .where(projectId ? eq(datasetVersions.projectId, projectId) : undefined)
      .orderBy(desc(datasetVersions.createdAt));
    return rows.map(toDatasetVersion);
  }

  async createTrainingRun(
    input: CreateTrainingRunInput,
  ): Promise<TrainingRun> {
    const [experiment] = await this.db
      .select()
      .from(experiments)
      .where(eq(experiments.id, input.experimentId))
      .limit(1);
    if (!experiment || experiment.projectId !== input.projectId) {
      throw new ApiError(400, "invalid_experiment", "Experiment does not match project");
    }
    const dataset = await this.getDataset(input.datasetVersionId);
    if (
      dataset.projectId !== input.projectId ||
      (dataset.experimentId && dataset.experimentId !== input.experimentId)
    ) {
      throw new ApiError(400, "invalid_dataset", "Dataset does not match experiment");
    }
    await this.#requireModel(input.baseModelEndpointId, input.projectId);
    if (input.trainedModelEndpointId) {
      await this.#requireModel(input.trainedModelEndpointId, input.projectId);
    }

    const backendDigest = contentDigest({
      id: input.backend.id,
      version: input.backend.version,
      config: input.backend.config,
    });
    const recipe = {
      schemaVersion: "agentrl.training-recipe/v1",
      trainingRunId: input.id,
      projectId: input.projectId,
      experimentId: input.experimentId,
      datasetVersionId: input.datasetVersionId,
      baseModelEndpointId: input.baseModelEndpointId,
      ...(input.trainedModelEndpointId
        ? { trainedModelEndpointId: input.trainedModelEndpointId }
        : {}),
      backend: input.backend,
      hyperparameters: input.hyperparameters,
    };
    const jobId = `job_${randomUUID()}`;

    await this.db.transaction(async (transaction) => {
      await transaction.insert(trainingRuns).values({
        id: input.id,
        projectId: input.projectId,
        experimentId: input.experimentId,
        datasetVersionId: input.datasetVersionId,
        baseModelEndpointId: input.baseModelEndpointId,
        trainedModelEndpointId: input.trainedModelEndpointId ?? null,
        backendId: input.backend.id,
        backendVersion: input.backend.version,
        backendDigest,
        status: "queued",
        attempt: 0,
        recipe,
        metrics: {},
        progress: 0,
        createdBy: input.createdBy,
      });
      await transaction.insert(outboxEvents).values({
        id: `out_${randomUUID()}`,
        kind: "training",
        payload: { jobId, trainingRunId: input.id },
      });
    });
    return this.getTrainingRun(input.id);
  }

  async getTrainingRun(id: string): Promise<TrainingRun> {
    const [row] = await this.db
      .select()
      .from(trainingRuns)
      .where(eq(trainingRuns.id, id))
      .limit(1);
    if (!row) {
      throw new ApiError(404, "training_run_not_found", `Training run not found: ${id}`);
    }
    return toTrainingRun(row);
  }

  async listTrainingRuns(projectId = ""): Promise<TrainingRun[]> {
    const rows = await this.db
      .select()
      .from(trainingRuns)
      .where(projectId ? eq(trainingRuns.projectId, projectId) : undefined)
      .orderBy(desc(trainingRuns.createdAt));
    return rows.map(toTrainingRun);
  }

  async trainingExecutionContext(id: string): Promise<Record<string, unknown>> {
    const run = await this.getTrainingRun(id);
    const dataset = await this.getDataset(run.datasetVersionId);
    const baseModel = await this.#requireModel(
      run.baseModelEndpointId,
      run.projectId,
    );
    return {
      trainingRun: run,
      dataset,
      baseModel,
    };
  }

  async markTrainingRunning(id: string, leaseSeconds: number): Promise<boolean> {
    const [current] = await this.db
      .select()
      .from(trainingRuns)
      .where(eq(trainingRuns.id, id))
      .limit(1);
    if (!current || !["queued", "running"].includes(current.status)) {
      return false;
    }
    await this.db
      .update(trainingRuns)
      .set({
        status: "running",
        attempt: current.attempt + 1,
        startedAt: current.startedAt ?? new Date(),
        leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
        updatedAt: new Date(),
        message: "Training worker started",
      })
      .where(eq(trainingRuns.id, id));
    return true;
  }

  async renewTrainingLease(id: string, leaseSeconds: number): Promise<void> {
    await this.db
      .update(trainingRuns)
      .set({
        leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(trainingRuns.id, id),
          eq(trainingRuns.status, "running"),
        ),
      );
  }

  async completeTrainingRun(
    id: string,
    result: {
      status: "succeeded" | "failed" | "cancelled";
      metrics: Record<string, number>;
      progress: number;
      message?: string;
      resultArtifactDigest?: string;
      trainedModelEndpointId?: string;
      externalJobId?: string;
    },
  ): Promise<TrainingRun> {
    const current = await this.getTrainingRun(id);
    if (current.status === "succeeded" || current.status === "cancelled") {
      return current;
    }
    if (
      result.resultArtifactDigest &&
      !(await this.#artifactExists(result.resultArtifactDigest))
    ) {
      throw new ApiError(400, "artifact_not_found", "Training result artifact is missing");
    }
    if (result.trainedModelEndpointId) {
      await this.#requireModel(result.trainedModelEndpointId, current.projectId);
    }
    await this.db
      .update(trainingRuns)
      .set({
        status: result.status,
        metrics: result.metrics,
        progress: Math.max(0, Math.min(1, result.progress)),
        message: result.message ?? null,
        resultArtifactDigest: result.resultArtifactDigest ?? null,
        ...(result.trainedModelEndpointId
          ? { trainedModelEndpointId: result.trainedModelEndpointId }
          : {}),
        externalJobId: result.externalJobId ?? null,
        leaseExpiresAt: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(trainingRuns.id, id));
    return this.getTrainingRun(id);
  }

  async failTrainingRun(
    id: string,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<TrainingRun> {
    const current = await this.getTrainingRun(id);
    if (current.completedAt) {
      return current;
    }
    const retryable = failure.retryable && current.attempt < 3;
    if (retryable) {
      await this.db.transaction(async (transaction) => {
        await transaction
          .update(trainingRuns)
          .set({
            status: "queued",
            message: failure.message,
            leaseExpiresAt: null,
            updatedAt: new Date(),
          })
          .where(eq(trainingRuns.id, id));
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "training",
          payload: {
            jobId: `job_${randomUUID()}`,
            trainingRunId: id,
            retry: true,
          },
        });
      });
    } else {
      await this.db
        .update(trainingRuns)
        .set({
          status: "failed",
          message: `${failure.code}: ${failure.message}`,
          leaseExpiresAt: null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(trainingRuns.id, id));
    }
    return this.getTrainingRun(id);
  }

  async createEvaluationRun(
    input: CreateEvaluationRunInput,
  ): Promise<EvaluationRun> {
    const taskIds = [...new Set(input.taskVersionIds)];
    if (taskIds.length === 0) {
      throw new ApiError(400, "empty_evaluation", "At least one task is required");
    }
    const [experiment] = await this.db
      .select()
      .from(experiments)
      .where(eq(experiments.id, input.experimentId))
      .limit(1);
    if (!experiment || experiment.projectId !== input.projectId) {
      throw new ApiError(400, "invalid_experiment", "Experiment does not match project");
    }
    await this.#requireModel(input.modelEndpointId, input.projectId);
    if (input.trainingRunId) {
      const trainingRun = await this.getTrainingRun(input.trainingRunId);
      if (trainingRun.experimentId !== input.experimentId) {
        throw new ApiError(400, "invalid_training_run", "Training run does not match experiment");
      }
    }

    const selectedTasks = await this.db
      .select({
        task: taskVersions,
        harness: harnessVersions,
        verifier: verifierVersions,
      })
      .from(taskVersions)
      .innerJoin(harnessVersions, eq(taskVersions.harnessVersionId, harnessVersions.id))
      .innerJoin(verifierVersions, eq(taskVersions.verifierVersionId, verifierVersions.id))
      .where(inArray(taskVersions.id, taskIds));
    if (selectedTasks.length !== taskIds.length) {
      throw new ApiError(400, "invalid_task", "One or more evaluation tasks do not exist");
    }
    const executionPolicy = await getProjectExecutionPolicy(
      this.db,
      input.projectId,
    );
    await assertProjectRolloutCapacity(
      this.db,
      input.projectId,
      selectedTasks.length,
      executionPolicy.maxActiveRollouts,
    );

    const rolloutIds: string[] = [];
    await this.db.transaction(async (transaction) => {
      await transaction.insert(evaluationRuns).values({
        id: input.id,
        projectId: input.projectId,
        experimentId: input.experimentId,
        trainingRunId: input.trainingRunId ?? null,
        stage: input.stage,
        modelEndpointId: input.modelEndpointId,
        status: "queued",
        rolloutCount: selectedTasks.length,
        createdBy: input.createdBy,
      });
      for (const selected of selectedTasks) {
        if (selected.task.projectId !== input.projectId) {
          throw new ApiError(400, "invalid_task", "Evaluation task belongs to another project");
        }
        const rolloutId = `rol_${randomUUID()}`;
        rolloutIds.push(rolloutId);
        await transaction.insert(rollouts).values({
          id: rolloutId,
          projectId: input.projectId,
          experimentId: input.experimentId,
          taskVersionId: selected.task.id,
          harnessVersionId: selected.harness.id,
          modelEndpointId: input.modelEndpointId,
          verifierVersionId: selected.verifier.id,
          status: "queued",
          attempt: 0,
          input: input.input,
          evaluationRunId: input.id,
        });
        await transaction.insert(rolloutEvents).values({
          rolloutId,
          type: "rollout.queued",
          payload: { evaluationRunId: input.id },
        });
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "rollout",
          payload: {
            jobId: `job_${randomUUID()}`,
            rolloutId,
            evaluationRunId: input.id,
            executionRuntime: executionPolicy.runtime,
          },
        });
      }
    });
    return this.getEvaluationRun(input.id);
  }

  async getEvaluationRun(id: string): Promise<EvaluationRun> {
    const [row] = await this.db
      .select()
      .from(evaluationRuns)
      .where(eq(evaluationRuns.id, id))
      .limit(1);
    if (!row) {
      throw new ApiError(404, "evaluation_not_found", `Evaluation run not found: ${id}`);
    }
    const childRollouts = await this.db
      .select()
      .from(rollouts)
      .where(eq(rollouts.evaluationRunId, id));
    const terminal = childRollouts.filter((rollout) =>
      ["succeeded", "failed", "cancelled"].includes(rollout.status),
    );
    const rewards = terminal
      .map((rollout) => rollout.reward)
      .filter((reward): reward is number => reward !== null);
    const meanReward =
      rewards.length > 0
        ? rewards.reduce((sum, reward) => sum + reward, 0) / rewards.length
        : null;
    const passRate =
      rewards.length > 0
        ? rewards.filter((reward) => reward > 0).length / rewards.length
        : null;
    let status = row.status;
    if (childRollouts.some((rollout) => rollout.startedAt)) {
      status = "running";
    }
    if (terminal.length === childRollouts.length) {
      if (terminal.every((rollout) => rollout.status === "cancelled")) {
        status = "cancelled";
      } else if (rewards.length > 0) {
        status = "succeeded";
      } else {
        status = "failed";
      }
    }
    const completedAt =
      ["succeeded", "failed", "cancelled"].includes(status)
        ? row.completedAt ?? new Date()
        : null;
    if (
      status !== row.status ||
      meanReward !== row.meanReward ||
      passRate !== row.passRate ||
      completedAt !== row.completedAt
    ) {
      await this.db
        .update(evaluationRuns)
        .set({ status, meanReward, passRate, completedAt })
        .where(eq(evaluationRuns.id, id));
    }
    return toEvaluationRun({
      ...row,
      status,
      meanReward,
      passRate,
      completedAt,
    });
  }

  async compareExperiment(
    experimentId: string,
    trainingRunId?: string,
  ): Promise<Record<string, unknown>> {
    const [experiment] = await this.db
      .select()
      .from(experiments)
      .where(eq(experiments.id, experimentId))
      .limit(1);
    if (!experiment) {
      throw new ApiError(
        404,
        "experiment_not_found",
        `Experiment not found: ${experimentId}`,
      );
    }
    if (trainingRunId) {
      const trainingRun = await this.getTrainingRun(trainingRunId);
      if (trainingRun.experimentId !== experimentId) {
        throw new ApiError(
          400,
          "invalid_training_run",
          "Training run does not match experiment",
        );
      }
    }
    const conditions: SQL[] = [eq(evaluationRuns.experimentId, experimentId)];
    if (trainingRunId) {
      conditions.push(eq(evaluationRuns.trainingRunId, trainingRunId));
    }
    const rows = await this.db
      .select()
      .from(evaluationRuns)
      .where(and(...conditions))
      .orderBy(desc(evaluationRuns.createdAt));
    const beforeRow = rows.find((row) => row.stage === "before");
    const afterRow = rows.find((row) => row.stage === "after");
    const before = beforeRow ? await this.getEvaluationRun(beforeRow.id) : null;
    const after = afterRow ? await this.getEvaluationRun(afterRow.id) : null;
    return {
      experimentId,
      trainingRunId: trainingRunId ?? null,
      before,
      after,
      delta: {
        meanReward:
          before?.meanReward !== undefined &&
          after?.meanReward !== undefined
            ? after.meanReward - before.meanReward
            : null,
        passRate:
          before?.passRate !== undefined && after?.passRate !== undefined
            ? after.passRate - before.passRate
            : null,
      },
    };
  }

  async recoverExpiredTrainingLeases(): Promise<number> {
    const now = new Date();
    const [expiredRows] = await Promise.all([
      this.db
        .select()
        .from(trainingRuns)
        .where(
          and(
            eq(trainingRuns.status, "running"),
            isNotNull(trainingRuns.leaseExpiresAt),
          ),
        ),
    ]);
    let recovered = 0;
    for (const row of expiredRows) {
      if (!row.leaseExpiresAt || row.leaseExpiresAt >= now) {
        continue;
      }
      if (row.attempt >= 3) {
        await this.db
          .update(trainingRuns)
          .set({
            status: "failed",
            message: "training_worker_lease_expired",
            leaseExpiresAt: null,
            completedAt: now,
            updatedAt: now,
          })
          .where(eq(trainingRuns.id, row.id));
      } else {
        await this.db.transaction(async (transaction) => {
          await transaction
            .update(trainingRuns)
            .set({
              status: "queued",
              message: "training_worker_lease_expired",
              leaseExpiresAt: null,
              updatedAt: now,
            })
            .where(eq(trainingRuns.id, row.id));
          await transaction.insert(outboxEvents).values({
            id: `out_${randomUUID()}`,
            kind: "training",
            payload: {
              jobId: `job_${randomUUID()}`,
              trainingRunId: row.id,
              recovery: true,
            },
          });
        });
      }
      recovered += 1;
    }
    return recovered;
  }

  async #requireModel(id: string, projectId: string) {
    const [row] = await this.db
      .select()
      .from(modelEndpoints)
      .where(eq(modelEndpoints.id, id))
      .limit(1);
    if (!row || row.projectId !== projectId) {
      throw new ApiError(400, "invalid_model", `Model endpoint not found in project: ${id}`);
    }
    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async #artifactExists(digest: string): Promise<boolean> {
    const [row] = await this.db
      .select({ digest: artifacts.digest })
      .from(artifacts)
      .where(eq(artifacts.digest, digest))
      .limit(1);
    return Boolean(row);
  }
}

function toDatasetVersion(
  row: typeof datasetVersions.$inferSelect,
): DatasetVersion {
  return {
    id: row.id,
    version: row.version,
    digest: row.digest as DatasetVersion["digest"],
    artifactDigest: row.artifactDigest as DatasetVersion["artifactDigest"],
    projectId: row.projectId,
    ...(row.experimentId ? { experimentId: row.experimentId } : {}),
    rolloutIds: row.rolloutIds,
    recordCount: row.recordCount,
    metadata: row.metadata,
    format: row.format as DatasetVersion["format"],
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTrainingRun(
  row: typeof trainingRuns.$inferSelect,
): TrainingRun {
  return {
    id: row.id,
    projectId: row.projectId,
    experimentId: row.experimentId,
    datasetVersionId: row.datasetVersionId ?? "",
    baseModelEndpointId: row.baseModelEndpointId ?? "",
    ...(row.trainedModelEndpointId
      ? { trainedModelEndpointId: row.trainedModelEndpointId }
      : {}),
    backend: {
      id: row.backendId,
      version: row.backendVersion,
      digest: row.backendDigest as TrainingRun["backend"]["digest"],
    },
    status: row.status as TrainingRun["status"],
    attempt: row.attempt,
    recipe: row.recipe,
    metrics: row.metrics,
    progress: row.progress,
    ...(row.message ? { message: row.message } : {}),
    ...(row.externalJobId ? { externalJobId: row.externalJobId } : {}),
    ...(row.resultArtifactDigest
      ? {
          resultArtifactDigest:
            row.resultArtifactDigest as NonNullable<
              TrainingRun["resultArtifactDigest"]
            >,
        }
      : {}),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
    ...(row.completedAt ? { completedAt: row.completedAt.toISOString() } : {}),
  };
}

function toEvaluationRun(
  row: typeof evaluationRuns.$inferSelect,
): EvaluationRun {
  return {
    id: row.id,
    projectId: row.projectId,
    experimentId: row.experimentId,
    ...(row.trainingRunId ? { trainingRunId: row.trainingRunId } : {}),
    stage: row.stage as EvaluationRun["stage"],
    modelEndpointId: row.modelEndpointId,
    status: row.status as EvaluationRun["status"],
    rolloutCount: row.rolloutCount,
    ...(row.meanReward === null ? {} : { meanReward: row.meanReward }),
    ...(row.passRate === null ? {} : { passRate: row.passRate }),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    ...(row.completedAt
      ? { completedAt: row.completedAt.toISOString() }
      : {}),
  };
}
