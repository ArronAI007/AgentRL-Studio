import { randomUUID } from "node:crypto";
import type {
  ArtifactReceipt,
  Rollout,
  RolloutStatus,
  TaskSpec,
} from "@agentrl/domain";
import { contentDigest } from "@agentrl/domain";
import type { ExecutionPolicy } from "@agentrl/domain";
import { and, desc, eq, gt, lt } from "drizzle-orm";
import type { Pool } from "pg";
import type { Database } from "./db/client.js";
import {
  artifacts,
  environmentVersions,
  experiments,
  harnessVersions,
  modelEndpoints,
  outboxEvents,
  projects,
  rolloutEvents,
  rollouts,
  taskVersions,
  verifierVersions,
} from "./db/schema.js";
import { ApiError } from "./errors.js";
import { toExperiment, toRollout, toTaskSpec } from "./mappers.js";
import { getProjectExecutionPolicy } from "./stage4.js";

export interface CreateRolloutInput {
  projectId: string;
  experimentId: string;
  taskVersionId: string;
  harnessVersionId: string;
  modelEndpointId: string;
  verifierVersionId: string;
  input: Record<string, unknown>;
  executionRuntime?: ExecutionPolicy["runtime"];
}

export interface CreateTaskInput {
  id: string;
  projectId: string;
  version: string;
  name: string;
  description: string;
  environment: { id: string; version: string; digest: string };
  defaultHarness: { id: string; version: string; digest: string };
  verifier: { id: string; version: string; digest: string };
  inputSchema: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdBy: string;
}

export interface HarborImportInput {
  projectId: string;
  environmentId: string;
  harnessVersionId: string;
  verifierId: string;
  version: string;
  createdBy: string;
  source: string;
  visibility?: "project" | "private";
  ownerTeamId?: string;
  spec: {
    taskId: string;
    taskName: string;
    taskDescription: string;
    taskFile: string;
    workspace: string;
    testCommand: string[];
    testTimeoutSeconds: number;
    files: Array<{ path: string; digest: string; sizeBytes: number }>;
  };
}

export interface RolloutExecutionContext {
  rollout: Rollout;
  task: TaskSpec;
  environment: {
    id: string;
    version: string;
    digest: string;
    provider: string;
    source: string;
    spec: Record<string, unknown>;
  };
  harness: {
    id: string;
    version: string;
    digest: string;
    kind: string;
    executable: string;
    defaultArgs: string[];
  };
  model: {
    id: string;
    version: string;
    digest: string;
    provider: string;
    baseUrl: string;
    model: string;
    revision: string | null;
  };
  verifier: {
    id: string;
    version: string;
    digest: string;
    kind: string;
    config: Record<string, unknown>;
  };
  executionPolicy: ExecutionPolicy;
}

export class ControlPlaneService {
  constructor(
    readonly db: Database,
    readonly pool: Pool,
  ) {}

  async createProject(input: {
    id: string;
    name: string;
    createdBy: string;
  }): Promise<Record<string, unknown>> {
    const [row] = await this.db
      .insert(projects)
      .values(input)
      .onConflictDoNothing()
      .returning();
    if (!row) {
      throw new ApiError(409, "project_exists", `Project already exists: ${input.id}`);
    }
    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listProjects(): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(projects)
      .orderBy(desc(projects.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createEnvironment(
    input: Omit<
      typeof environmentVersions.$inferInsert,
      "createdAt" | "digest"
    >,
  ): Promise<Record<string, unknown>> {
    const digest = contentDigest({
      provider: input.provider,
      source: input.source,
      spec: input.spec,
    });
    const [row] = await this.db
      .insert(environmentVersions)
      .values({ ...input, digest })
      .returning();
    if (!row) {
      throw new ApiError(500, "insert_failed", "Environment was not inserted");
    }
    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createHarness(
    input: Omit<typeof harnessVersions.$inferInsert, "createdAt" | "digest">,
  ): Promise<Record<string, unknown>> {
    const digest = contentDigest({
      kind: input.kind,
      executable: input.executable,
      defaultArgs: input.defaultArgs,
      capabilityManifest: input.capabilityManifest,
    });
    const [row] = await this.db
      .insert(harnessVersions)
      .values({ ...input, digest })
      .returning();
    if (!row) {
      throw new ApiError(500, "insert_failed", "Harness was not inserted");
    }
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async createModel(
    input: Omit<typeof modelEndpoints.$inferInsert, "createdAt" | "digest">,
  ): Promise<Record<string, unknown>> {
    const digest = contentDigest({
      provider: input.provider,
      baseUrl: input.baseUrl,
      model: input.model,
      revision: input.revision ?? null,
    });
    const [row] = await this.db
      .insert(modelEndpoints)
      .values({ ...input, digest })
      .returning();
    if (!row) {
      throw new ApiError(500, "insert_failed", "Model endpoint was not inserted");
    }
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async listModels(projectId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(modelEndpoints)
      .where(projectId ? eq(modelEndpoints.projectId, projectId) : undefined)
      .orderBy(desc(modelEndpoints.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createVerifier(
    input: Omit<typeof verifierVersions.$inferInsert, "createdAt" | "digest">,
  ): Promise<Record<string, unknown>> {
    const digest = contentDigest({
      kind: input.kind,
      config: input.config,
    });
    const [row] = await this.db
      .insert(verifierVersions)
      .values({ ...input, digest })
      .returning();
    if (!row) {
      throw new ApiError(500, "insert_failed", "Verifier was not inserted");
    }
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async createTask(input: CreateTaskInput): Promise<TaskSpec> {
    const digest = contentDigest({
      id: input.id,
      version: input.version,
      projectId: input.projectId,
      name: input.name,
      description: input.description,
      environment: input.environment,
      defaultHarness: input.defaultHarness,
      verifier: input.verifier,
      inputSchema: input.inputSchema,
      metadata: input.metadata,
    });

    await this.db.insert(taskVersions).values({
      id: input.id,
      projectId: input.projectId,
      version: input.version,
      digest,
      name: input.name,
      description: input.description,
      environmentId: input.environment.id,
      harnessVersionId: input.defaultHarness.id,
      verifierVersionId: input.verifier.id,
      inputSchema: input.inputSchema,
      metadata: input.metadata,
      createdBy: input.createdBy,
    });

    return this.getTask(input.id);
  }

  async importHarbor(input: HarborImportInput): Promise<{
    environment: Record<string, unknown>;
    verifier: Record<string, unknown>;
    task: TaskSpec;
  }> {
    const [harness] = await this.db
      .select()
      .from(harnessVersions)
      .where(eq(harnessVersions.id, input.harnessVersionId))
      .limit(1);
    if (!harness || harness.projectId !== input.projectId) {
      throw new ApiError(
        400,
        "invalid_harness",
        `Harness ${input.harnessVersionId} is not in project ${input.projectId}`,
      );
    }

    const environmentDigest = contentDigest({
      provider: "harbor",
      source: input.source,
      spec: input.spec,
    });
    const verifierConfig = {
      command: input.spec.testCommand,
      timeoutSeconds: input.spec.testTimeoutSeconds,
      rewardIfPassed: 1,
      rewardIfFailed: 0,
    };
    const verifierDigest = contentDigest({
      kind: "command",
      config: verifierConfig,
    });
    const environmentRef = {
      id: input.environmentId,
      version: input.version,
      digest: environmentDigest,
    };
    const harnessRef = {
      id: harness.id,
      version: harness.version,
      digest: harness.digest,
    };
    const verifierRef = {
      id: input.verifierId,
      version: input.version,
      digest: verifierDigest,
    };
    const taskDigest = contentDigest({
      id: input.spec.taskId,
      version: input.version,
      projectId: input.projectId,
      name: input.spec.taskName,
      description: input.spec.taskDescription,
      environment: environmentRef,
      defaultHarness: harnessRef,
      verifier: verifierRef,
      inputSchema: {},
      metadata: {
        harborTaskId: input.spec.taskId,
        source: input.source,
      },
    });

    const inserted = await this.db.transaction(async (transaction) => {
      const [existingEnvironment] = await transaction
        .select({ id: environmentVersions.id })
        .from(environmentVersions)
        .where(eq(environmentVersions.id, input.environmentId))
        .limit(1);
      if (existingEnvironment) {
        throw new ApiError(
          409,
          "environment_exists",
          `Environment already exists: ${input.environmentId}`,
        );
      }
      const [existingVerifier] = await transaction
        .select({ id: verifierVersions.id })
        .from(verifierVersions)
        .where(eq(verifierVersions.id, input.verifierId))
        .limit(1);
      if (existingVerifier) {
        throw new ApiError(
          409,
          "verifier_exists",
          `Verifier already exists: ${input.verifierId}`,
        );
      }
      const [existingTask] = await transaction
        .select({ id: taskVersions.id })
        .from(taskVersions)
        .where(eq(taskVersions.id, input.spec.taskId))
        .limit(1);
      if (existingTask) {
        throw new ApiError(
          409,
          "task_exists",
          `Task already exists: ${input.spec.taskId}`,
        );
      }

      const [environment] = await transaction
        .insert(environmentVersions)
        .values({
          id: input.environmentId,
          projectId: input.projectId,
          version: input.version,
          digest: environmentDigest,
          provider: "harbor",
          source: input.source,
          spec: input.spec,
          visibility: input.visibility ?? "project",
          ownerTeamId: input.ownerTeamId ?? null,
          createdBy: input.createdBy,
        })
        .returning();
      const [verifier] = await transaction
        .insert(verifierVersions)
        .values({
          id: input.verifierId,
          projectId: input.projectId,
          version: input.version,
          digest: verifierDigest,
          kind: "command",
          config: verifierConfig,
          visibility: input.visibility ?? "project",
          ownerTeamId: input.ownerTeamId ?? null,
          createdBy: input.createdBy,
        })
        .returning();
      const [task] = await transaction
        .insert(taskVersions)
        .values({
          id: input.spec.taskId,
          projectId: input.projectId,
          version: input.version,
          digest: taskDigest,
          name: input.spec.taskName,
          description: input.spec.taskDescription,
          environmentId: input.environmentId,
          harnessVersionId: input.harnessVersionId,
          verifierVersionId: input.verifierId,
          inputSchema: {},
          metadata: {
            harborTaskId: input.spec.taskId,
            source: input.source,
          },
          createdBy: input.createdBy,
        })
        .returning();
      if (!environment || !verifier || !task) {
        throw new ApiError(
          500,
          "harbor_import_failed",
          "Harbor import did not return inserted records",
        );
      }
      return { environment, verifier, task };
    });

    return {
      environment: {
        ...inserted.environment,
        createdAt: inserted.environment.createdAt.toISOString(),
      },
      verifier: {
        ...inserted.verifier,
        createdAt: inserted.verifier.createdAt.toISOString(),
      },
      task: toTaskSpec(
        inserted.task,
        inserted.environment,
        harness,
        inserted.verifier,
      ),
    };
  }

  async getTask(id: string): Promise<TaskSpec> {
    const [row] = await this.db
      .select({
        task: taskVersions,
        environment: environmentVersions,
        harness: harnessVersions,
        verifier: verifierVersions,
      })
      .from(taskVersions)
      .innerJoin(
        environmentVersions,
        eq(taskVersions.environmentId, environmentVersions.id),
      )
      .innerJoin(
        harnessVersions,
        eq(taskVersions.harnessVersionId, harnessVersions.id),
      )
      .innerJoin(
        verifierVersions,
        eq(taskVersions.verifierVersionId, verifierVersions.id),
      )
      .where(eq(taskVersions.id, id))
      .limit(1);

    if (!row) {
      throw new ApiError(404, "task_not_found", `Task not found: ${id}`);
    }
    return toTaskSpec(
      row.task,
      row.environment,
      row.harness,
      row.verifier,
    );
  }

  async listTasks(projectId: string): Promise<TaskSpec[]> {
    const rows = await this.db
      .select({
        task: taskVersions,
        environment: environmentVersions,
        harness: harnessVersions,
        verifier: verifierVersions,
      })
      .from(taskVersions)
      .innerJoin(
        environmentVersions,
        eq(taskVersions.environmentId, environmentVersions.id),
      )
      .innerJoin(
        harnessVersions,
        eq(taskVersions.harnessVersionId, harnessVersions.id),
      )
      .innerJoin(
        verifierVersions,
        eq(taskVersions.verifierVersionId, verifierVersions.id),
      )
      .where(
        projectId ? eq(taskVersions.projectId, projectId) : undefined,
      )
      .orderBy(desc(taskVersions.createdAt));
    return rows.map((row) =>
      toTaskSpec(
        row.task,
        row.environment,
        row.harness,
        row.verifier,
      ),
    );
  }

  async createExperiment(
    input: Omit<typeof experiments.$inferInsert, "createdAt">,
  ): Promise<Record<string, unknown>> {
    const [row] = await this.db.insert(experiments).values(input).returning();
    if (!row) {
      throw new ApiError(500, "insert_failed", "Experiment was not inserted");
    }
    return toExperiment(row);
  }

  async listExperiments(projectId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(experiments)
      .where(projectId ? eq(experiments.projectId, projectId) : undefined)
      .orderBy(desc(experiments.createdAt));
    return rows.map(toExperiment);
  }

  async createRollout(input: CreateRolloutInput): Promise<Rollout> {
    const context = await this.getRolloutReferences(input);
    const id = `rol_${randomUUID()}`;
    const jobId = `job_${randomUUID()}`;

    await this.db.transaction(async (transaction) => {
      await transaction.insert(rollouts).values({
        id,
        projectId: input.projectId,
        experimentId: input.experimentId,
        taskVersionId: input.taskVersionId,
        harnessVersionId: input.harnessVersionId,
        modelEndpointId: input.modelEndpointId,
        verifierVersionId: input.verifierVersionId,
        status: "queued",
        attempt: 0,
        input: input.input,
      });
      await transaction.insert(rolloutEvents).values({
        rolloutId: id,
        type: "rollout.queued",
        payload: { taskId: context.task.id, jobId },
      });
      await transaction.insert(outboxEvents).values({
        id: `out_${randomUUID()}`,
        kind: "rollout",
        payload: {
          jobId,
          rolloutId: id,
          executionRuntime: input.executionRuntime ?? "docker",
        },
      });
    });

    return this.getRollout(id);
  }

  async getRollout(id: string): Promise<Rollout> {
    const row = await this.#findRollout(id);
    return toRollout(
      row.rollout,
      row.task,
      row.environment,
      row.harness,
      row.model,
      row.verifier,
    );
  }

  async listRollouts(projectId: string): Promise<Rollout[]> {
    const rows = await this.db
      .select({
        rollout: rollouts,
        task: taskVersions,
        environment: environmentVersions,
        harness: harnessVersions,
        model: modelEndpoints,
        verifier: verifierVersions,
      })
      .from(rollouts)
      .innerJoin(taskVersions, eq(rollouts.taskVersionId, taskVersions.id))
      .innerJoin(
        environmentVersions,
        eq(taskVersions.environmentId, environmentVersions.id),
      )
      .innerJoin(
        harnessVersions,
        eq(rollouts.harnessVersionId, harnessVersions.id),
      )
      .innerJoin(
        modelEndpoints,
        eq(rollouts.modelEndpointId, modelEndpoints.id),
      )
      .innerJoin(
        verifierVersions,
        eq(rollouts.verifierVersionId, verifierVersions.id),
      )
      .where(projectId ? eq(rollouts.projectId, projectId) : undefined)
      .orderBy(desc(rollouts.createdAt))
      .limit(100);

    return rows.map((row) =>
      toRollout(
        row.rollout,
        row.task,
        row.environment,
        row.harness,
        row.model,
        row.verifier,
      ),
    );
  }

  async cancelRollout(id: string): Promise<Rollout> {
    const current = await this.getRollout(id);
    if (current.status !== "queued" && current.status !== "running") {
      throw new ApiError(
        409,
        "rollout_not_cancellable",
        `Rollout ${id} cannot be cancelled from ${current.status}`,
      );
    }

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(rollouts)
        .set({
          status: "cancelled",
          leaseExpiresAt: null,
          completedAt: new Date(),
        })
        .where(eq(rollouts.id, id));
      await transaction.insert(rolloutEvents).values({
        rolloutId: id,
        type: "rollout.cancelled",
        payload: {},
      });
    });
    return this.getRollout(id);
  }

  async getExecutionContext(id: string): Promise<RolloutExecutionContext> {
    const row = await this.#findRollout(id);
    const executionPolicy = await getProjectExecutionPolicy(
      this.db,
      row.rollout.projectId,
    );
    return {
      rollout: toRollout(
        row.rollout,
        row.task,
        row.environment,
        row.harness,
        row.model,
        row.verifier,
      ),
      task: toTaskSpec(
        row.task,
        row.environment,
        row.harness,
        row.verifier,
      ),
      environment: {
        id: row.environment.id,
        version: row.environment.version,
        digest: row.environment.digest,
        provider: row.environment.provider,
        source: row.environment.source,
        spec: row.environment.spec,
      },
      harness: {
        id: row.harness.id,
        version: row.harness.version,
        digest: row.harness.digest,
        kind: row.harness.kind,
        executable: row.harness.executable,
        defaultArgs: row.harness.defaultArgs,
      },
      model: {
        id: row.model.id,
        version: row.model.version,
        digest: row.model.digest,
        provider: row.model.provider,
        baseUrl: row.model.baseUrl,
        model: row.model.model,
        revision: row.model.revision,
      },
      verifier: {
        id: row.verifier.id,
        version: row.verifier.version,
        digest: row.verifier.digest,
        kind: row.verifier.kind,
        config: row.verifier.config,
      },
      executionPolicy,
    };
  }

  async getRewardContext(id: string): Promise<{
    rollout: Rollout;
    verifier: RolloutExecutionContext["verifier"];
    environment: RolloutExecutionContext["environment"];
  }> {
    const context = await this.getExecutionContext(id);
    return {
      rollout: context.rollout,
      verifier: context.verifier,
      environment: context.environment,
    };
  }

  async putArtifact(
    digest: string,
    mediaType: string,
    uri: string,
    sizeBytes: number,
  ): Promise<ArtifactReceipt> {
    await this.db
      .insert(artifacts)
      .values({ digest, mediaType, uri, sizeBytes })
      .onConflictDoNothing();
    const [row] = await this.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.digest, digest))
      .limit(1);
    if (!row) {
      throw new ApiError(500, "artifact_not_indexed", "Artifact was not indexed");
    }
    return {
      digest: row.digest as ArtifactReceipt["digest"],
      uri: row.uri,
      mediaType: row.mediaType,
      sizeBytes: row.sizeBytes,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async artifactExists(digest: string): Promise<boolean> {
    const [row] = await this.db
      .select({ digest: artifacts.digest })
      .from(artifacts)
      .where(eq(artifacts.digest, digest))
      .limit(1);
    return Boolean(row);
  }

  async getArtifact(digest: string): Promise<ArtifactReceipt> {
    const [row] = await this.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.digest, digest))
      .limit(1);
    if (!row) {
      throw new ApiError(404, "artifact_not_found", `Artifact not found: ${digest}`);
    }
    return {
      digest: row.digest as ArtifactReceipt["digest"],
      uri: row.uri,
      mediaType: row.mediaType,
      sizeBytes: row.sizeBytes,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async claimOutboxEvent(): Promise<{
    id: string;
    kind: "rollout" | "verification" | "training" | "evaluation";
    payload: Record<string, unknown>;
    createdAt: string;
  } | null> {
    const result = await this.pool.query<{
      id: string;
      kind: "rollout" | "verification" | "training" | "evaluation";
      payload: Record<string, unknown>;
      created_at: Date;
    }>(`
      SELECT id, kind, payload, created_at
      FROM outbox_events
      WHERE published_at IS NULL
      ORDER BY created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `);
    const row = result.rows[0];
    return row
      ? {
          id: row.id,
          kind: row.kind,
          payload: row.payload,
          createdAt: row.created_at.toISOString(),
        }
      : null;
  }

  async markOutboxPublished(id: string): Promise<void> {
    await this.pool.query(
      `
        UPDATE outbox_events
        SET attempts = attempts + 1, published_at = now()
        WHERE id = $1 AND published_at IS NULL
      `,
      [id],
    );
  }

  async markRolloutRunning(
    rolloutId: string,
    attempt: number,
    leaseSeconds: number,
  ): Promise<boolean> {
    const [current] = await this.db
      .select()
      .from(rollouts)
      .where(eq(rollouts.id, rolloutId))
      .limit(1);
    if (
      !current ||
      current.status === "cancelled" ||
      current.status === "verifying" ||
      current.completedAt
    ) {
      return false;
    }

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(rollouts)
        .set({
          status: "running",
          attempt,
          startedAt: current.startedAt ?? new Date(),
          leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
          failureCode: null,
          failureMessage: null,
        })
        .where(eq(rollouts.id, rolloutId));
      await transaction.insert(rolloutEvents).values({
        rolloutId,
        type: "rollout.running",
        payload: { attempt },
      });
    });
    return true;
  }

  async trackVerificationLease(
    rolloutId: string,
    leaseSeconds: number,
  ): Promise<boolean> {
    const [current] = await this.db
      .select()
      .from(rollouts)
      .where(eq(rollouts.id, rolloutId))
      .limit(1);
    if (!current || current.status !== "verifying") {
      return false;
    }
    await this.db
      .update(rollouts)
      .set({
        verificationAttempt: current.verificationAttempt + 1,
        leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
      })
      .where(eq(rollouts.id, rolloutId));
    return true;
  }

  async renewLease(rolloutId: string, leaseSeconds: number): Promise<void> {
    await this.db
      .update(rollouts)
      .set({
        leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
      })
      .where(
        and(
          eq(rollouts.id, rolloutId),
          eq(rollouts.status, "running"),
        ),
      );
    await this.db
      .update(rollouts)
      .set({
        leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
      })
      .where(
        and(
          eq(rollouts.id, rolloutId),
          eq(rollouts.status, "verifying"),
        ),
      );
  }

  async finishRollout(
    rolloutId: string,
    input: {
      episodeArtifactDigest: string;
      rawSessionArtifactDigest?: string;
      finalStateDigest: string;
      finalStateArtifactDigest: string;
      durationMs: number;
      jobId: string;
    },
  ): Promise<void> {
    const current = await this.getRollout(rolloutId);
    if (
      current.episodeDigest === input.episodeArtifactDigest &&
      ["verifying", "succeeded", "failed"].includes(current.status)
    ) {
      return;
    }
    if (current.status !== "running" && current.status !== "queued") {
      throw new ApiError(
        409,
        "invalid_rollout_transition",
        `Cannot finish rollout ${rolloutId} from ${current.status}`,
      );
    }

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(rollouts)
        .set({
          status: "verifying",
          episodeDigest: input.episodeArtifactDigest,
          rawSessionArtifactDigest: input.rawSessionArtifactDigest ?? null,
          finalStateDigest: input.finalStateDigest,
          finalStateArtifactDigest: input.finalStateArtifactDigest,
          leaseExpiresAt: null,
        })
        .where(eq(rollouts.id, rolloutId));
      await transaction.insert(rolloutEvents).values({
        rolloutId,
        type: "rollout.verifying",
        payload: {
          episodeArtifactDigest: input.episodeArtifactDigest,
          rawSessionArtifactDigest: input.rawSessionArtifactDigest ?? null,
          finalStateDigest: input.finalStateDigest,
          finalStateArtifactDigest: input.finalStateArtifactDigest,
          durationMs: input.durationMs,
        },
      });
      await transaction.insert(outboxEvents).values({
        id: `out_${randomUUID()}`,
        kind: "verification",
        payload: { jobId: input.jobId, rolloutId },
      });
    });
  }

  async finishVerification(
    rolloutId: string,
    input: {
      episodeArtifactDigest: string;
      rewardArtifactDigest: string;
      reward: number;
      passed: boolean;
      integrityStatus?: "not_checked" | "passed" | "violation";
      integrityReport?: Record<string, unknown>;
    },
  ): Promise<void> {
    const current = await this.getRollout(rolloutId);
    if (current.status === "succeeded" || current.status === "failed") {
      return;
    }
    if (current.status !== "verifying") {
      throw new ApiError(
        409,
        "invalid_rollout_transition",
        `Cannot finish verification from ${current.status}`,
      );
    }
    const executionPolicy = await getProjectExecutionPolicy(
      this.db,
      current.projectId,
    );
    const suppliedIntegrity = input.integrityStatus ?? "not_checked";
    const integrityStatus =
      suppliedIntegrity === "violation"
        ? "violation"
        : suppliedIntegrity === "passed"
          ? "passed"
          : executionPolicy.requireRewardIntegrity
            ? "violation"
            : "not_checked";
    const integrityPassed = integrityStatus !== "violation";
    const passed = input.passed && integrityPassed;
    const reward = passed ? input.reward : 0;
    const failureCode = !integrityPassed
      ? "reward_integrity_violation"
      : !input.passed
        ? "verification_failed"
        : null;
    const failureMessage = !integrityPassed
      ? "Reward integrity checks rejected the verifier result"
      : !input.passed
        ? "Deterministic verifier returned a failed result"
        : null;

    await this.db.transaction(async (transaction) => {
      await transaction
        .update(rollouts)
        .set({
          status: passed ? "succeeded" : "failed",
          episodeDigest: input.episodeArtifactDigest,
          rewardDigest: input.rewardArtifactDigest,
          reward,
          failureCode,
          failureMessage,
          integrityStatus,
          integrityReport: input.integrityReport ?? {},
          leaseExpiresAt: null,
          completedAt: new Date(),
        })
        .where(eq(rollouts.id, rolloutId));
      await transaction.insert(rolloutEvents).values({
        rolloutId,
        type: passed ? "rollout.succeeded" : "rollout.failed",
        payload: {
          reward,
          episodeArtifactDigest: input.episodeArtifactDigest,
          rewardArtifactDigest: input.rewardArtifactDigest,
          integrityStatus,
          integrityReport: input.integrityReport ?? {},
        },
      });
    });
  }

  async failVerification(
    rolloutId: string,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void> {
    const current = await this.getRollout(rolloutId);
    if (current.status !== "verifying") {
      return;
    }
    const currentState = await this.db
      .select({ verificationAttempt: rollouts.verificationAttempt })
      .from(rollouts)
      .where(eq(rollouts.id, rolloutId))
      .limit(1);
    const verificationAttempt = currentState[0]?.verificationAttempt ?? 0;
    const retryable = failure.retryable && verificationAttempt < 3;

    await this.db.transaction(async (transaction) => {
      if (retryable) {
        await transaction
          .update(rollouts)
          .set({ leaseExpiresAt: null })
          .where(eq(rollouts.id, rolloutId));
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "verification",
          payload: { jobId: `job_${randomUUID()}`, rolloutId },
        });
      } else {
        await transaction
          .update(rollouts)
          .set({
            status: "failed",
            failureCode: failure.code,
            failureMessage: failure.message,
            leaseExpiresAt: null,
            completedAt: new Date(),
          })
          .where(eq(rollouts.id, rolloutId));
      }
      await transaction.insert(rolloutEvents).values({
        rolloutId,
        type: retryable ? "rollout.retry_scheduled" : "rollout.failed",
        payload: { ...failure, retryable },
      });
    });
  }

  async failRollout(
    rolloutId: string,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void> {
    const current = await this.getRollout(rolloutId);
    if (current.status === "cancelled" || current.completedAt) {
      return;
    }

    const retryable = failure.retryable && current.attempt < 3;
    const effectiveFailure = { ...failure, retryable };

    await this.db.transaction(async (transaction) => {
      if (retryable) {
        await transaction
          .update(rollouts)
          .set({
            status: "queued",
            leaseExpiresAt: null,
            failureCode: effectiveFailure.code,
            failureMessage: effectiveFailure.message,
          })
          .where(eq(rollouts.id, rolloutId));
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "rollout",
          payload: { jobId: `job_${randomUUID()}`, rolloutId },
        });
      } else {
        await transaction
          .update(rollouts)
          .set({
            status: "failed",
            failureCode: effectiveFailure.code,
            failureMessage: effectiveFailure.message,
            leaseExpiresAt: null,
            completedAt: new Date(),
          })
          .where(eq(rollouts.id, rolloutId));
      }
      await transaction.insert(rolloutEvents).values({
        rolloutId,
        type: retryable ? "rollout.retry_scheduled" : "rollout.failed",
        payload: effectiveFailure,
      });
    });
  }

  async recoverExpiredLeases(): Promise<{
    requeuedRollouts: number;
    failedRollouts: number;
    requeuedVerifications: number;
  }> {
    const now = new Date();
    let requeuedRollouts = 0;
    let failedRollouts = 0;
    let requeuedVerifications = 0;

    await this.db.transaction(async (transaction) => {
      const expiredRunning = await transaction
        .select()
        .from(rollouts)
        .where(
          and(
            eq(rollouts.status, "running"),
            // A nullable lease is newly queued; only claimed work can expire.
            lt(rollouts.leaseExpiresAt, now),
          ),
        )
        .limit(100);

      for (const rollout of expiredRunning) {
        if (rollout.attempt >= 3) {
          await transaction
            .update(rollouts)
            .set({
              status: "failed",
              failureCode: "worker_lease_expired",
              failureMessage: "Rollout exceeded the retry limit after lease expiry",
              leaseExpiresAt: null,
              completedAt: now,
            })
            .where(eq(rollouts.id, rollout.id));
          await transaction.insert(rolloutEvents).values({
            rolloutId: rollout.id,
            type: "rollout.failed",
            payload: { code: "worker_lease_expired" },
          });
          failedRollouts += 1;
          continue;
        }

        await transaction
          .update(rollouts)
          .set({
            status: "queued",
            leaseExpiresAt: null,
            failureCode: "worker_lease_expired",
            failureMessage: "Previous worker stopped renewing its lease",
          })
          .where(eq(rollouts.id, rollout.id));
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "rollout",
          payload: {
            jobId: `job_${randomUUID()}`,
            rolloutId: rollout.id,
            recovery: true,
          },
        });
        await transaction.insert(rolloutEvents).values({
          rolloutId: rollout.id,
          type: "rollout.retry_scheduled",
          payload: { code: "worker_lease_expired" },
        });
        requeuedRollouts += 1;
      }

      const expiredVerification = await transaction
        .select()
        .from(rollouts)
        .where(
          and(
            eq(rollouts.status, "verifying"),
            lt(rollouts.leaseExpiresAt, now),
          ),
        )
        .limit(100);

      for (const rollout of expiredVerification) {
        if (rollout.verificationAttempt >= 3) {
          await transaction
            .update(rollouts)
            .set({
              status: "failed",
              failureCode: "verifier_lease_expired",
              failureMessage: "Verification exceeded the retry limit after lease expiry",
              leaseExpiresAt: null,
              completedAt: now,
            })
            .where(eq(rollouts.id, rollout.id));
          await transaction.insert(rolloutEvents).values({
            rolloutId: rollout.id,
            type: "rollout.failed",
            payload: { code: "verifier_lease_expired" },
          });
          failedRollouts += 1;
          continue;
        }

        await transaction
          .update(rollouts)
          .set({ leaseExpiresAt: null })
          .where(eq(rollouts.id, rollout.id));
        await transaction.insert(outboxEvents).values({
          id: `out_${randomUUID()}`,
          kind: "verification",
          payload: {
            jobId: `job_${randomUUID()}`,
            rolloutId: rollout.id,
            recovery: true,
          },
        });
        await transaction.insert(rolloutEvents).values({
          rolloutId: rollout.id,
          type: "rollout.retry_scheduled",
          payload: { code: "verifier_lease_expired" },
        });
        requeuedVerifications += 1;
      }
    });

    return {
      requeuedRollouts,
      failedRollouts,
      requeuedVerifications,
    };
  }

  async listRolloutEvents(
    rolloutId: string,
    afterSequence = 0,
  ): Promise<
    Array<{
      sequence: number;
      type: string;
      payload: Record<string, unknown>;
      createdAt: string;
    }>
  > {
    const rows = await this.db
      .select()
      .from(rolloutEvents)
      .where(
        and(
          eq(rolloutEvents.rolloutId, rolloutId),
          gt(rolloutEvents.sequence, afterSequence),
        ),
      )
      .orderBy(rolloutEvents.sequence)
      .limit(1000);
    return rows.map((row) => ({
        sequence: row.sequence,
        type: row.type,
        payload: row.payload,
        createdAt: row.createdAt.toISOString(),
      }));
  }

  async assertRolloutStatus(
    rolloutId: string,
    statuses: RolloutStatus[],
  ): Promise<void> {
    const rollout = await this.getRollout(rolloutId);
    if (!statuses.includes(rollout.status)) {
      throw new ApiError(
        409,
        "invalid_rollout_transition",
        `Rollout ${rolloutId} is ${rollout.status}`,
      );
    }
  }

  async #findRollout(id: string) {
    const [row] = await this.db
      .select({
        rollout: rollouts,
        task: taskVersions,
        environment: environmentVersions,
        harness: harnessVersions,
        model: modelEndpoints,
        verifier: verifierVersions,
      })
      .from(rollouts)
      .innerJoin(taskVersions, eq(rollouts.taskVersionId, taskVersions.id))
      .innerJoin(
        environmentVersions,
        eq(taskVersions.environmentId, environmentVersions.id),
      )
      .innerJoin(
        harnessVersions,
        eq(rollouts.harnessVersionId, harnessVersions.id),
      )
      .innerJoin(
        modelEndpoints,
        eq(rollouts.modelEndpointId, modelEndpoints.id),
      )
      .innerJoin(
        verifierVersions,
        eq(rollouts.verifierVersionId, verifierVersions.id),
      )
      .where(eq(rollouts.id, id))
      .limit(1);
    if (!row) {
      throw new ApiError(404, "rollout_not_found", `Rollout not found: ${id}`);
    }
    return row;
  }

  async getRolloutReferences(input: {
    projectId: string;
    experimentId: string;
    taskVersionId: string;
    harnessVersionId: string;
    modelEndpointId: string;
    verifierVersionId: string;
  }) {
    const [experiment] = await this.db
      .select()
      .from(experiments)
      .where(eq(experiments.id, input.experimentId))
      .limit(1);
    if (!experiment || experiment.projectId !== input.projectId) {
      throw new ApiError(
        400,
        "invalid_experiment",
        `Experiment ${input.experimentId} is not in project ${input.projectId}`,
      );
    }

    const task = await this.getTask(input.taskVersionId);
    const [harness] = await this.db
      .select()
      .from(harnessVersions)
      .where(eq(harnessVersions.id, input.harnessVersionId))
      .limit(1);
    const [model] = await this.db
      .select()
      .from(modelEndpoints)
      .where(eq(modelEndpoints.id, input.modelEndpointId))
      .limit(1);
    const [verifier] = await this.db
      .select()
      .from(verifierVersions)
      .where(eq(verifierVersions.id, input.verifierVersionId))
      .limit(1);

    if (!harness) {
      throw new ApiError(400, "invalid_harness", "Harness version does not exist");
    }
    if (!model) {
      throw new ApiError(400, "invalid_model", "Model endpoint does not exist");
    }
    if (!verifier) {
      throw new ApiError(400, "invalid_verifier", "Verifier version does not exist");
    }
    if (
      task.projectId !== input.projectId ||
      harness.projectId !== input.projectId ||
      model.projectId !== input.projectId ||
      verifier.projectId !== input.projectId
    ) {
      throw new ApiError(
        400,
        "project_mismatch",
        "All rollout versions must belong to the same project",
      );
    }

    return { experiment, task, harness, model, verifier };
  }
}
