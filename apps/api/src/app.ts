import { randomUUID, timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import { can, type Permission, type Principal } from "@agentrl/auth";
import type { JobQueue } from "@agentrl/job-queue";
import type { ArtifactStore } from "./artifacts.js";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { z } from "zod";
import { ApiError } from "./errors.js";
import type { ControlPlaneService } from "./service.js";
import type { Stage2Service } from "./stage2.js";
import type { Stage3Service } from "./stage3.js";
import type { Stage4Service } from "./stage4.js";

const id = z.string().trim().min(1).max(200);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const jsonObject = z.record(z.string(), z.unknown());
const endpointUrl = z
  .string()
  .url()
  .refine((value) => {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username &&
      !parsed.password
    );
  }, "Endpoint URL must be HTTP(S) without embedded credentials");
const versionedRef = z.object({ id, version: id, digest });

const projectInput = z.object({
  id,
  name: z.string().trim().min(1),
  createdBy: z.string().trim().min(1),
});

const environmentInput = z.object({
  id,
  projectId: id,
  version: id,
  provider: z.enum(["harbor", "nemo_gym"]),
  source: z.string().trim().min(1),
  spec: jsonObject,
  visibility: z.enum(["project", "private"]).default("project"),
  ownerTeamId: id.optional(),
  createdBy: z.string().trim().min(1),
});

const harnessInput = z.object({
  id,
  projectId: id,
  version: id,
  kind: z.enum(["pi", "codex", "claude", "custom"]),
  executable: z.string().trim().min(1),
  defaultArgs: z.array(z.string()),
  capabilityManifest: jsonObject,
  createdBy: z.string().trim().min(1),
});

const modelInput = z.object({
  id,
  projectId: id,
  version: id,
  provider: z.string().trim().min(1),
  baseUrl: endpointUrl,
  model: z.string().trim().min(1),
  revision: z.string().trim().min(1).optional(),
  createdBy: z.string().trim().min(1),
});

const verifierInput = z.object({
  id,
  projectId: id,
  version: id,
  kind: z.enum(["deterministic", "command", "composite"]),
  config: jsonObject,
  visibility: z.enum(["project", "private"]).default("project"),
  ownerTeamId: id.optional(),
  createdBy: z.string().trim().min(1),
});

const taskInput = z.object({
  id,
  projectId: id,
  version: id,
  name: z.string().trim().min(1),
  description: z.string(),
  environment: versionedRef,
  defaultHarness: versionedRef,
  verifier: versionedRef,
  inputSchema: jsonObject,
  metadata: jsonObject,
  createdBy: z.string().trim().min(1),
});

const relativeFilePath = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.split("/").some((part) => part === ".."),
    "File path must stay inside the Harbor task",
  );

const harborImportInput = z.object({
  projectId: id,
  environmentId: id,
  harnessVersionId: id,
  verifierId: id,
  version: id,
  createdBy: id,
  source: z.string().trim().min(1),
  visibility: z.enum(["project", "private"]).default("project"),
  ownerTeamId: id.optional(),
  spec: z.object({
    taskId: id,
    taskName: z.string().trim().min(1),
    taskDescription: z.string(),
    taskFile: relativeFilePath,
    workspace: relativeFilePath,
    testCommand: z.array(z.string().min(1)).min(1),
    testTimeoutSeconds: z.number().int().min(1).max(3600),
    files: z
      .array(
        z.object({
          path: relativeFilePath,
          digest,
          sizeBytes: z.number().int().nonnegative(),
        }),
      )
      .min(1)
      .max(100_000),
  }),
});

const experimentInput = z.object({
  id,
  projectId: id,
  name: z.string().trim().min(1),
  description: z.string().default(""),
  createdBy: z.string().trim().min(1),
});

const rolloutInput = z.object({
  projectId: id,
  experimentId: id,
  taskVersionId: id,
  harnessVersionId: id,
  modelEndpointId: id,
  verifierVersionId: id,
  input: jsonObject.default({}),
});

const outboxAckInput = z.object({
  published: z.literal(true),
});

const workerKind = z.enum(["rollout", "verification", "training", "evaluation"]);

const claimInput = z.object({
  kind: workerKind,
  workerId: id,
  leaseSeconds: z.number().int().min(30).max(3600).default(900),
  executionRuntime: z.enum(["docker", "kubernetes", "slurm"]).default("docker"),
});

const completeInput = z.object({
  kind: workerKind,
  leaseId: id,
  result: jsonObject,
});

const failureInput = z.object({
  kind: workerKind,
  leaseId: id,
  rolloutId: id.optional(),
  trainingRunId: id.optional(),
  code: id,
  message: z.string().min(1),
  retryable: z.boolean(),
});

const exportDatasetInput = z.object({
  id,
  version: id,
  projectId: id,
  experimentId: id.optional(),
  rolloutIds: z.array(id).optional(),
  format: z.literal("jsonl").default("jsonl"),
  metadata: jsonObject.default({}),
  createdBy: id,
});

const trainingRunInput = z.object({
  id,
  projectId: id,
  experimentId: id,
  datasetVersionId: id,
  baseModelEndpointId: id,
  trainedModelEndpointId: id.optional(),
  backend: z.object({
    id,
    version: id,
    config: jsonObject,
  }),
  hyperparameters: jsonObject.default({}),
  createdBy: id,
});

const evaluationRunInput = z.object({
  id,
  projectId: id,
  experimentId: id,
  trainingRunId: id.optional(),
  stage: z.enum(["before", "after"]),
  modelEndpointId: id,
  taskVersionIds: z.array(id).min(1),
  input: jsonObject.default({}),
  createdBy: id,
});

const teamInput = z.object({
  id,
  projectId: id,
  name: z.string().trim().min(1).max(200),
  createdBy: id,
});

const teamMemberInput = z.object({
  principalId: id,
  role: z.enum(["member", "admin"]).default("member"),
});

const executionPolicyInput = z.object({
  runtime: z.enum(["docker", "kubernetes", "slurm"]),
  sandboxNetwork: z.enum(["none", "bridge"]),
  maxActiveRollouts: z.number().int().min(1).max(1000),
  requireRewardIntegrity: z.boolean(),
  labels: z.record(z.string(), z.string()).default({}),
});

const pluginInput = z.object({
  id,
  version: id,
  projectId: id,
  kind: z.enum(["environment", "verifier", "trainer", "harness", "policy"]),
  entrypoint: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(
      /^[A-Za-z0-9_.:/@-]+$/,
      "Plugin entrypoint contains unsupported characters",
    )
    .refine((value) => !value.includes(".."), "Plugin entrypoint cannot contain .."),
  configSchema: jsonObject,
  capabilities: z.record(z.string(), z.boolean()),
  packageDigest: digest.optional(),
  files: z
    .array(
      z.object({
        path: relativeFilePath,
        digest,
        sizeBytes: z.number().int().nonnegative(),
      }),
    )
    .max(100_000)
    .default([]),
});

export interface AppDependencies {
  service: ControlPlaneService;
  stage2: Stage2Service;
  stage3: Stage3Service;
  stage4: Stage4Service;
  queue: JobQueue;
  artifacts: ArtifactStore;
  apiToken: string;
  readToken?: string;
  operatorToken?: string;
  internalToken: string;
  maxArtifactBytes: number;
  corsOrigin?: string;
  logger?: boolean;
}

export async function buildApp(
  dependencies: AppDependencies,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: dependencies.logger ?? true,
    bodyLimit: dependencies.maxArtifactBytes + 1_048_576,
  });

  if (dependencies.corsOrigin) {
    await app.register(cors, {
      origin: dependencies.corsOrigin,
      methods: ["GET", "POST", "PUT", "OPTIONS"],
      allowedHeaders: [
        "authorization",
        "content-type",
        "last-event-id",
        "x-agentrl-digest",
        "x-agentrl-internal-token",
      ],
    });
  }

  app.removeContentTypeParser("text/plain");
  app.addContentTypeParser(
    "*",
    { parseAs: "buffer" },
    (_request, body, done) => done(null, body),
  );

  app.addHook("onRequest", async (request) => {
    if (request.url === "/health" || request.method === "OPTIONS") {
      return;
    }
    const suppliedInternal = request.headers["x-agentrl-internal-token"];
    const validInternalToken =
      typeof suppliedInternal === "string" &&
      tokensEqual(suppliedInternal, dependencies.internalToken);
    if (request.url.startsWith("/v1/internal/")) {
      if (!validInternalToken) {
        throw new ApiError(401, "unauthorized", "Invalid internal worker token");
      }
      return;
    }
    if (request.url.startsWith("/v1/artifacts") && validInternalToken) {
      return;
    }

    const authorization = request.headers.authorization;
    const bearer = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : "";
    let principal: Principal | null = null;
    if (bearer && tokensEqual(bearer, dependencies.apiToken)) {
      principal = { id: "api-admin", roles: ["admin"] };
    } else if (
      bearer &&
      dependencies.operatorToken &&
      tokensEqual(bearer, dependencies.operatorToken)
    ) {
      principal = { id: "api-operator", roles: ["operator"] };
    } else if (
      bearer &&
      dependencies.readToken &&
      tokensEqual(bearer, dependencies.readToken)
    ) {
      principal = { id: "api-viewer", roles: ["viewer"] };
    }
    if (!principal) {
      throw new ApiError(401, "unauthorized", "A valid bearer token is required");
    }
    (request as FastifyRequest & { principal?: Principal }).principal = principal;
    const permission = requiredPermission(request.method, request.url);
    if (!can(principal, permission)) {
      throw new ApiError(403, "forbidden", "The supplied role cannot perform this action");
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        error: {
          code: "validation_failed",
          message: "Request validation failed",
          issues: error.issues,
        },
      });
    }
    const requestError = error as {
      statusCode?: number;
      code?: string;
      message?: string;
    };
    if (
      typeof requestError.statusCode === "number" &&
      requestError.statusCode >= 400 &&
      requestError.statusCode < 500
    ) {
      return reply.code(requestError.statusCode).send({
        error: {
          code: requestError.code ?? "request_rejected",
          message: requestError.message ?? "Request rejected",
        },
      });
    }
    app.log.error(error);
    return reply.code(500).send({
      error: { code: "internal_error", message: "Internal server error" },
    });
  });

  app.get("/health", async () => ({ ok: true }));

  app.get("/v1/adapters", async () => ({
    adapters: dependencies.stage3.listAdapters(),
  }));

  app.get("/v1/projects", async () => ({
    projects: await dependencies.service.listProjects(),
  }));
  app.post("/v1/projects", async (request, reply) => {
    const input = parse(projectInput, request.body);
    return reply.code(201).send(await dependencies.service.createProject(input));
  });

  app.post("/v1/environments", async (request, reply) => {
    const input = parse(environmentInput, request.body);
    await dependencies.stage4.assertCanPublishResource(
      principalOf(request),
      input.projectId,
      input.visibility,
      input.ownerTeamId,
    );
    const { ownerTeamId, ...rest } = input;
    return reply
      .code(201)
      .send(
        await dependencies.service.createEnvironment({
          ...rest,
          ...(ownerTeamId ? { ownerTeamId } : {}),
        }),
      );
  });
  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/environments",
    async (request) => ({
      environments: await dependencies.stage4.listEnvironments(
        principalOf(request),
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post("/v1/harnesses", async (request, reply) => {
    const input = parse(harnessInput, request.body);
    return reply.code(201).send(await dependencies.service.createHarness(input));
  });
  app.post("/v1/models", async (request, reply) => {
    const input = parse(modelInput, request.body);
    const { revision, ...rest } = input;
    return reply
      .code(201)
      .send(
        await dependencies.service.createModel({
          ...rest,
          revision: revision ?? null,
        }),
      );
  });
  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/models",
    async (request) => ({
      models: await dependencies.service.listModels(
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post("/v1/verifiers", async (request, reply) => {
    const input = parse(verifierInput, request.body);
    await dependencies.stage4.assertCanPublishResource(
      principalOf(request),
      input.projectId,
      input.visibility,
      input.ownerTeamId,
    );
    const { ownerTeamId, ...rest } = input;
    return reply
      .code(201)
      .send(
        await dependencies.service.createVerifier({
          ...rest,
          ...(ownerTeamId ? { ownerTeamId } : {}),
        }),
      );
  });
  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/verifiers",
    async (request) => ({
      verifiers: await dependencies.stage4.listVerifiers(
        principalOf(request),
        request.query.projectId ?? "",
      ),
    }),
  );

  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/tasks",
    async (request) => ({
      tasks: await dependencies.service.listTasks(request.query.projectId ?? ""),
    }),
  );
  app.post("/v1/tasks", async (request, reply) => {
    const input = parse(taskInput, request.body);
    await dependencies.stage4.assertResourceRefsReadable(
      principalOf(request),
      {
        environmentId: input.environment.id,
        verifierId: input.verifier.id,
      },
    );
    return reply.code(201).send(await dependencies.service.createTask(input));
  });
  app.post("/v1/harbor/import", async (request, reply) => {
    const input = parse(harborImportInput, request.body);
    await dependencies.stage4.assertCanPublishResource(
      principalOf(request),
      input.projectId,
      input.visibility,
      input.ownerTeamId,
    );
    const { ownerTeamId, ...rest } = input;
    return reply.code(201).send(
      await dependencies.service.importHarbor({
        ...rest,
        ...(ownerTeamId ? { ownerTeamId } : {}),
      }),
    );
  });

  app.post("/v1/teams", async (request, reply) => {
    const input = parse(teamInput, request.body);
    return reply
      .code(201)
      .send(await dependencies.stage4.createTeam(input));
  });
  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/teams",
    async (request) => ({
      teams: await dependencies.stage4.listTeams(
        principalOf(request),
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post<{ Params: { id: string } }>(
    "/v1/teams/:id/members",
    async (request, reply) => {
      const input = parse(teamMemberInput, request.body);
      return reply
        .code(201)
        .send(
          await dependencies.stage4.addTeamMember(
            request.params.id,
            input.principalId,
            input.role,
          ),
        );
    },
  );
  app.get<{ Params: { id: string } }>(
    "/v1/projects/:id/execution-policy",
    async (request) =>
      dependencies.stage4.getExecutionPolicy(request.params.id),
  );
  app.put<{ Params: { id: string } }>(
    "/v1/projects/:id/execution-policy",
    async (request) => {
      const input = parse(executionPolicyInput, request.body);
      return dependencies.stage4.upsertExecutionPolicy(
        request.params.id,
        input,
        principalOf(request).id,
      );
    },
  );

  app.post("/v1/plugins", async (request, reply) => {
    const input = parse(pluginInput, request.body);
    const { packageDigest, ...rest } = input;
    return reply.code(201).send(
      await dependencies.stage4.registerPlugin({
        ...rest,
        ...(packageDigest ? { packageDigest } : {}),
        registeredBy: principalOf(request).id,
      }),
    );
  });
  app.get<{ Querystring: { projectId?: string; kind?: string } }>(
    "/v1/plugins",
    async (request) => ({
      plugins: await dependencies.stage4.listPlugins(
        request.query.projectId ?? "",
        request.query.kind ?? "",
      ),
    }),
  );

  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/datasets",
    async (request) => ({
      datasets: await dependencies.stage2.listDatasets(
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post("/v1/datasets", async (request, reply) => {
    const input = parse(exportDatasetInput, request.body);
    const { experimentId, rolloutIds, ...rest } = input;
    return reply.code(201).send(
      await dependencies.stage2.exportDataset({
        ...rest,
        ...(experimentId ? { experimentId } : {}),
        ...(rolloutIds ? { rolloutIds } : {}),
      }),
    );
  });
  app.get<{ Params: { id: string } }>("/v1/datasets/:id", async (request) => {
    return dependencies.stage2.getDataset(request.params.id);
  });
  app.get<{ Params: { id: string } }>("/v1/tasks/:id", async (request) => {
    return dependencies.service.getTask(request.params.id);
  });

  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/experiments",
    async (request) => ({
      experiments: await dependencies.service.listExperiments(
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post("/v1/experiments", async (request, reply) => {
    const input = parse(experimentInput, request.body);
    return reply
      .code(201)
      .send(await dependencies.service.createExperiment(input));
  });

  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/training-runs",
    async (request) => ({
      trainingRuns: await dependencies.stage2.listTrainingRuns(
        request.query.projectId ?? "",
      ),
    }),
  );
  app.post("/v1/training-runs", async (request, reply) => {
    const input = parse(trainingRunInput, request.body);
    const { trainedModelEndpointId, ...rest } = input;
    return reply.code(201).send(
      await dependencies.stage2.createTrainingRun({
        ...rest,
        ...(trainedModelEndpointId ? { trainedModelEndpointId } : {}),
      }),
    );
  });
  app.get<{ Params: { id: string } }>(
    "/v1/training-runs/:id",
    async (request) => dependencies.stage2.getTrainingRun(request.params.id),
  );

  app.post("/v1/evaluations", async (request, reply) => {
    const input = parse(evaluationRunInput, request.body);
    await dependencies.stage4.assertTasksAccessible(
      principalOf(request),
      input.taskVersionIds,
    );
    const { trainingRunId, ...rest } = input;
    return reply.code(201).send(
      await dependencies.stage2.createEvaluationRun({
        ...rest,
        ...(trainingRunId ? { trainingRunId } : {}),
      }),
    );
  });
  app.get<{ Params: { id: string } }>(
    "/v1/evaluations/:id",
    async (request) => dependencies.stage2.getEvaluationRun(request.params.id),
  );
  app.get<{
    Params: { id: string };
    Querystring: { trainingRunId?: string };
  }>("/v1/experiments/:id/comparison", async (request) => {
    return dependencies.stage2.compareExperiment(
      request.params.id,
      request.query.trainingRunId,
    );
  });
  app.get<{
    Params: { id: string };
    Querystring: { trainingRunIds?: string };
  }>("/v1/experiments/:id/frameworks", async (request) => {
    return dependencies.stage3.compareFrameworks(
      request.params.id,
      request.query.trainingRunIds
        ?.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    );
  });

  app.get<{ Querystring: { projectId?: string } }>(
    "/v1/rollouts",
    async (request) => ({
      rollouts: await dependencies.stage4.filterReadableRollouts(
        principalOf(request),
        await dependencies.service.listRollouts(
          request.query.projectId ?? "",
        ),
      ),
    }),
  );
  app.post("/v1/rollouts", async (request, reply) => {
    const input = parse(rolloutInput, request.body);
    const executionPolicy = await dependencies.stage4.checkRolloutAdmission(
      principalOf(request),
      input,
    );
    return reply
      .code(201)
      .send(
        await dependencies.service.createRollout({
          ...input,
          executionRuntime: executionPolicy.runtime,
        }),
      );
  });
  app.get<{ Params: { id: string } }>("/v1/rollouts/:id", async (request) => {
    await dependencies.stage4.assertRolloutReadable(
      principalOf(request),
      request.params.id,
    );
    return dependencies.service.getRollout(request.params.id);
  });
  app.post<{ Params: { id: string } }>(
    "/v1/rollouts/:id/cancel",
    async (request) => {
      await dependencies.stage4.assertRolloutReadable(
        principalOf(request),
        request.params.id,
      );
      return dependencies.service.cancelRollout(request.params.id);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/v1/rollouts/:id/events",
    async (request, reply) => {
      await dependencies.stage4.assertRolloutReadable(
        principalOf(request),
        request.params.id,
      );
      await dependencies.service.getRollout(request.params.id);
      const parsedLast = Number(request.headers["last-event-id"] ?? 0);
      let lastSequence = Number.isSafeInteger(parsedLast) ? parsedLast : 0;

      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      });
      reply.raw.write(": connected\n\n");

      let flushing = false;
      const flush = async () => {
        if (flushing || reply.raw.destroyed) {
          return;
        }
        flushing = true;
        try {
          const events = await dependencies.service.listRolloutEvents(
            request.params.id,
            lastSequence,
          );
          for (const event of events) {
            reply.raw.write(
              `id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(
                event,
              )}\n\n`,
            );
            lastSequence = event.sequence;
          }
        } catch (error) {
          app.log.error(error);
          reply.raw.destroy();
        } finally {
          flushing = false;
        }
      };

      const timer = setInterval(() => void flush(), 750);
      void flush();
      request.raw.on("close", () => clearInterval(timer));
    },
  );

  app.put("/v1/artifacts", async (request, reply) => {
    const header = request.headers["x-agentrl-digest"];
    if (typeof header !== "string" || !digest.safeParse(header).success) {
      throw new ApiError(
        400,
        "missing_artifact_digest",
        "x-agentrl-digest must be a SHA-256 digest",
      );
    }
    if (!Buffer.isBuffer(request.body)) {
      throw new ApiError(
        415,
        "artifact_body_required",
        "Artifact body must be binary",
      );
    }
    if (request.body.byteLength > dependencies.maxArtifactBytes) {
      throw new ApiError(
        413,
        "artifact_too_large",
        `Artifact exceeds ${dependencies.maxArtifactBytes} bytes`,
      );
    }
    const stored = await dependencies.artifacts.put(request.body, header);
    const receipt = await dependencies.service.putArtifact(
      stored.digest,
      request.headers["content-type"] ?? "application/octet-stream",
      stored.uri,
      stored.sizeBytes,
    );
    return reply.code(201).send(receipt);
  });

  app.get<{ Params: { digest: string } }>(
    "/v1/artifacts/:digest",
    async (request, reply) => {
      if (!digestSchema().safeParse(request.params.digest).success) {
        throw new ApiError(400, "invalid_digest", "Invalid artifact digest");
      }
      const metadata = await dependencies.service.getArtifact(
        request.params.digest,
      );
      const bytes = await dependencies.artifacts.get(request.params.digest);
      return reply.type(metadata.mediaType).send(Buffer.from(bytes));
    },
  );

  app.post("/v1/internal/outbox/claim", async () => ({
    event: await dependencies.service.claimOutboxEvent(),
  }));
  app.post<{ Params: { id: string } }>(
    "/v1/internal/outbox/:id/published",
    async (request) => {
      parse(outboxAckInput, request.body);
      await dependencies.service.markOutboxPublished(request.params.id);
      return { accepted: true };
    },
  );

  app.post("/v1/internal/jobs/claim", async (request) => {
    const input = parse(claimInput, request.body);
    const lease = await dependencies.queue.claim(
      input.kind,
      input.workerId,
      input.leaseSeconds,
      input.executionRuntime,
    );
    if (!lease) {
      return { lease: null };
    }

    if (lease.kind === "rollout") {
      if (!lease.rolloutId) {
        await dependencies.queue.complete(lease, {
          rejected: "missing rollout id",
        });
        return { lease: null };
      }
      const accepted = await dependencies.service.markRolloutRunning(
        lease.rolloutId,
        lease.attempt,
        input.leaseSeconds,
      );
      if (!accepted) {
        await dependencies.queue.complete(lease, { rejected: "stale job" });
        return { lease: null };
      }
    } else if (lease.kind === "verification") {
      if (
        !lease.rolloutId ||
        !(await dependencies.service.trackVerificationLease(
          lease.rolloutId,
          input.leaseSeconds,
        ))
      ) {
        await dependencies.queue.complete(lease, { rejected: "stale job" });
        return { lease: null };
      }
    } else if (lease.kind === "training") {
      const trainingRunId =
        typeof lease.payload.trainingRunId === "string"
          ? lease.payload.trainingRunId
          : "";
      if (
        !trainingRunId ||
        !(await dependencies.stage2.markTrainingRunning(
          trainingRunId,
          input.leaseSeconds,
        ))
      ) {
        await dependencies.queue.complete(lease, { rejected: "stale job" });
        return { lease: null };
      }
    }

    return { lease };
  });

  app.post("/v1/internal/jobs/complete", async (request) => {
    const input = parse(completeInput, request.body);
    const lease = {
      leaseId: input.leaseId,
      jobId: input.leaseId,
      kind: input.kind,
      payload: {},
      attempt: 1,
      expiresAt: "",
    };
    const result = input.result;

    if (input.kind === "rollout") {
      const rolloutId = requiredString(result, "rolloutId");
      const episodeArtifactDigest = requiredDigest(
        result,
        "episodeArtifactDigest",
      );
      const finalStateDigest = requiredDigest(result, "finalStateDigest");
      const finalStateArtifactDigest = requiredDigest(
        result,
        "finalStateArtifactDigest",
      );
      if (!(await dependencies.service.artifactExists(episodeArtifactDigest))) {
        throw new ApiError(
          400,
          "artifact_not_found",
          "Episode artifact must be uploaded before completion",
        );
      }
      if (
        !(await dependencies.service.artifactExists(finalStateArtifactDigest))
      ) {
        throw new ApiError(
          400,
          "artifact_not_found",
          "Final state artifact must be uploaded before completion",
        );
      }
      await dependencies.service.finishRollout(rolloutId, {
        episodeArtifactDigest,
        ...(typeof result.rawSessionArtifactDigest === "string"
          ? { rawSessionArtifactDigest: result.rawSessionArtifactDigest }
          : {}),
        finalStateDigest,
        finalStateArtifactDigest,
        durationMs: requiredNumber(result, "durationMs"),
        jobId: `job_${randomId()}`,
      });
    } else if (input.kind === "verification") {
      const rolloutId = requiredString(result, "rolloutId");
      const episodeArtifactDigest = requiredDigest(
        result,
        "episodeArtifactDigest",
      );
      const rewardArtifactDigest = requiredDigest(
        result,
        "rewardArtifactDigest",
      );
      if (!(await dependencies.service.artifactExists(rewardArtifactDigest))) {
        throw new ApiError(
          400,
          "artifact_not_found",
          "Reward artifact must be uploaded before completion",
        );
      }
      if (!(await dependencies.service.artifactExists(episodeArtifactDigest))) {
        throw new ApiError(
          400,
          "artifact_not_found",
          "Finalized episode artifact must be uploaded before completion",
        );
      }
      await dependencies.service.finishVerification(rolloutId, {
        episodeArtifactDigest,
        rewardArtifactDigest,
        reward: requiredNumber(result, "reward"),
        passed: requiredBoolean(result, "passed"),
        ...(result.integrityStatus === "passed" ||
        result.integrityStatus === "violation" ||
        result.integrityStatus === "not_checked"
          ? { integrityStatus: result.integrityStatus }
          : {}),
        ...(result.integrityReport &&
        typeof result.integrityReport === "object" &&
        !Array.isArray(result.integrityReport)
          ? {
              integrityReport: result.integrityReport as Record<
                string,
                unknown
              >,
            }
          : {}),
      });
    } else if (input.kind === "training") {
      const trainingRunId = requiredString(result, "trainingRunId");
      await dependencies.stage2.completeTrainingRun(trainingRunId, {
        status: requiredTrainingStatus(result, "status"),
        metrics: requiredMetrics(result, "metrics"),
        progress: requiredNumber(result, "progress"),
        ...(typeof result.message === "string"
          ? { message: result.message }
          : {}),
        ...(typeof result.resultArtifactDigest === "string"
          ? { resultArtifactDigest: result.resultArtifactDigest }
          : {}),
        ...(typeof result.trainedModelEndpointId === "string"
          ? { trainedModelEndpointId: result.trainedModelEndpointId }
          : {}),
        ...(typeof result.externalJobId === "string"
          ? { externalJobId: result.externalJobId }
          : {}),
      });
    }

    await dependencies.queue.complete(lease, result);
    return { accepted: true };
  });

  app.post("/v1/internal/jobs/fail", async (request) => {
    const input = parse(failureInput, request.body);
    if (input.kind === "rollout" && input.rolloutId) {
      await dependencies.service.failRollout(input.rolloutId, {
        code: input.code,
        message: input.message,
        retryable: input.retryable,
      });
    } else if (input.kind === "verification" && input.rolloutId) {
      await dependencies.service.failVerification(input.rolloutId, {
        code: input.code,
        message: input.message,
        retryable: input.retryable,
      });
    } else if (input.kind === "training") {
      if (!input.trainingRunId) {
        throw new ApiError(
          400,
          "invalid_failure",
          "trainingRunId is required for training failures",
        );
      }
      const trainingRunId = input.trainingRunId;
      await dependencies.stage2.failTrainingRun(trainingRunId, {
        code: input.code,
        message: input.message,
        retryable: input.retryable,
      });
    }
    await dependencies.queue.complete(
      {
        leaseId: input.leaseId,
        jobId: input.leaseId,
        kind: input.kind,
        payload: {},
        attempt: 1,
        expiresAt: "",
      },
      { failed: true, code: input.code },
    );
    return { accepted: true };
  });

  app.post("/v1/internal/jobs/heartbeat", async (request) => {
    const input = parse(
      z.object({
        kind: workerKind,
        leaseId: id,
        rolloutId: id.optional(),
        trainingRunId: id.optional(),
        leaseSeconds: z.number().int().min(30).max(3600).default(900),
      }),
      request.body,
    );
    if (input.rolloutId) {
      await dependencies.service.renewLease(
        input.rolloutId,
        input.leaseSeconds,
      );
    }
    if (input.trainingRunId) {
      await dependencies.stage2.renewTrainingLease(
        input.trainingRunId,
        input.leaseSeconds,
      );
    }
    await dependencies.queue.heartbeat({
      leaseId: input.leaseId,
      jobId: input.leaseId,
      kind: input.kind,
      payload: {},
      attempt: 1,
      expiresAt: "",
    });
    return { accepted: true };
  });

  app.post("/v1/internal/recovery/run", async () => ({
    recovered: await dependencies.service.recoverExpiredLeases(),
    trainingRecovered:
      await dependencies.stage2.recoverExpiredTrainingLeases(),
  }));

  app.get<{ Params: { id: string } }>(
    "/v1/internal/rollouts/:id/execution",
    async (request) =>
      dependencies.service.getExecutionContext(request.params.id),
  );
  app.get<{ Params: { id: string } }>(
    "/v1/internal/training-runs/:id/execution",
    async (request) =>
      dependencies.stage2.trainingExecutionContext(request.params.id),
  );
  app.get<{ Params: { id: string } }>(
    "/v1/internal/rollouts/:id/reward",
    async (request) => dependencies.service.getRewardContext(request.params.id),
  );

  return app;
}

function principalOf(request: FastifyRequest): Principal {
  const principal = (
    request as FastifyRequest & { principal?: Principal }
  ).principal;
  if (!principal) {
    throw new ApiError(401, "unauthorized", "Request principal is unavailable");
  }
  return principal;
}

function requiredPermission(method: string, rawUrl: string): Permission {
  if (method === "GET" || method === "HEAD") {
    return "rollout:read";
  }
  const path = rawUrl.split("?", 1)[0] ?? rawUrl;
  if (path.startsWith("/v1/teams")) {
    return "team:manage";
  }
  if (path.includes("/execution-policy")) {
    return "policy:manage";
  }
  if (path.startsWith("/v1/plugins")) {
    return "plugin:manage";
  }
  if (/^\/v1\/rollouts\/[^/]+\/cancel$/.test(path)) {
    return "rollout:write";
  }
  if (
    path === "/v1/rollouts" ||
    path === "/v1/tasks" ||
    path.startsWith("/v1/environments") ||
    path.startsWith("/v1/verifiers") ||
    path.startsWith("/v1/harnesses") ||
    path.startsWith("/v1/models") ||
    path.startsWith("/v1/harbor/")
  ) {
    return "task:write";
  }
  if (
    path === "/v1/experiments" ||
    path.startsWith("/v1/datasets") ||
    path.startsWith("/v1/training-runs") ||
    path.startsWith("/v1/evaluations")
  ) {
    return "experiment:write";
  }
  return "admin:write";
}

function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw result.error;
  }
  return result.data;
}

function tokensEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  );
}

function digestSchema() {
  return digest;
}

function requiredString(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new ApiError(400, "invalid_result", `${key} must be a non-empty string`);
  }
  return value;
}

function requiredDigest(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = requiredString(record, key);
  if (!digest.safeParse(value).success) {
    throw new ApiError(400, "invalid_result", `${key} must be a SHA-256 digest`);
  }
  return value;
}

function requiredNumber(
  record: Record<string, unknown>,
  key: string,
): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ApiError(400, "invalid_result", `${key} must be a finite number`);
  }
  return value;
}

function requiredBoolean(
  record: Record<string, unknown>,
  key: string,
): boolean {
  const value = record[key];
  if (typeof value !== "boolean") {
    throw new ApiError(400, "invalid_result", `${key} must be a boolean`);
  }
  return value;
}

function requiredTrainingStatus(
  record: Record<string, unknown>,
  key: string,
): "succeeded" | "failed" | "cancelled" {
  const value = requiredString(record, key);
  if (!["succeeded", "failed", "cancelled"].includes(value)) {
    throw new ApiError(400, "invalid_result", `${key} is not a terminal status`);
  }
  return value as "succeeded" | "failed" | "cancelled";
}

function requiredMetrics(
  record: Record<string, unknown>,
  key: string,
): Record<string, number> {
  const value = record[key];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "invalid_result", `${key} must be an object`);
  }
  const metrics: Record<string, number> = {};
  for (const [name, metric] of Object.entries(value)) {
    if (typeof metric !== "number" || !Number.isFinite(metric)) {
      throw new ApiError(
        400,
        "invalid_result",
        `${key}.${name} must be a finite number`,
      );
    }
    metrics[name] = metric;
  }
  return metrics;
}

function randomId(): string {
  return randomUUID();
}
