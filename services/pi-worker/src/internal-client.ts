import { createHash, randomUUID } from "node:crypto";
import type {
  ArtifactReceipt,
  Digest,
  Episode,
  Rollout,
  TaskSpec,
} from "@agentrl/domain";
import { contentDigest } from "@agentrl/domain";
import { z } from "zod";

const leaseSchema = z.object({
  leaseId: z.string(),
  jobId: z.string(),
  kind: z.enum(["rollout", "verification", "training", "evaluation"]),
  rolloutId: z.string().optional(),
  payload: z.record(z.string(), z.unknown()),
  attempt: z.number().int().positive(),
  expiresAt: z.string(),
});

export type WorkerLease = z.infer<typeof leaseSchema>;

export interface ExecutionContext {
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
  executionPolicy: {
    runtime: "docker" | "kubernetes" | "slurm";
    sandboxNetwork: "none" | "bridge";
    maxActiveRollouts: number;
    requireRewardIntegrity: boolean;
  };
}

export class InternalApiClient {
  readonly #apiUrl: string;
  readonly #token: string;
  readonly #workerId: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(
    apiUrl: string,
    token: string,
    workerId: string,
    fetchImplementation: typeof globalThis.fetch = globalThis.fetch,
  ) {
    this.#apiUrl = apiUrl.replace(/\/$/, "");
    this.#token = token;
    this.#workerId = workerId;
    this.#fetch = fetchImplementation;
  }

  async claim(
    kind: WorkerLease["kind"],
    executionRuntime = process.env.AGENTRL_EXECUTION_RUNTIME ?? "docker",
  ): Promise<WorkerLease | null> {
    const response = await this.#request("/v1/internal/jobs/claim", {
      method: "POST",
      body: JSON.stringify({
        kind,
        workerId: this.#workerId,
        leaseSeconds: 900,
        executionRuntime,
      }),
    });
    const body = (await response.json()) as { lease: unknown };
    return body.lease === null ? null : leaseSchema.parse(body.lease);
  }

  async getExecutionContext(rolloutId: string): Promise<ExecutionContext> {
    const response = await this.#request(
      `/v1/internal/rollouts/${encodeURIComponent(rolloutId)}/execution`,
    );
    return (await response.json()) as ExecutionContext;
  }

  async uploadArtifact(
    bytes: Uint8Array,
    mediaType: string,
  ): Promise<ArtifactReceipt> {
    const digest = digestBytes(bytes);
    const body = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const response = await this.#request("/v1/artifacts", {
      method: "PUT",
      headers: {
        "content-type": mediaType,
        "x-agentrl-digest": digest,
      },
      body,
    });
    return (await response.json()) as ArtifactReceipt;
  }

  async complete(
    lease: WorkerLease,
    result: Record<string, unknown>,
  ): Promise<void> {
    await this.#request("/v1/internal/jobs/complete", {
      method: "POST",
      body: JSON.stringify({
        kind: lease.kind,
        leaseId: lease.leaseId,
        result,
      }),
    });
  }

  async fail(
    lease: WorkerLease,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void> {
    await this.#request("/v1/internal/jobs/fail", {
      method: "POST",
      body: JSON.stringify({
        kind: lease.kind,
        leaseId: lease.leaseId,
        ...(lease.rolloutId ? { rolloutId: lease.rolloutId } : {}),
        ...failure,
      }),
    });
  }

  async heartbeat(lease: WorkerLease): Promise<void> {
    await this.#request("/v1/internal/jobs/heartbeat", {
      method: "POST",
      body: JSON.stringify({
        kind: lease.kind,
        leaseId: lease.leaseId,
        ...(lease.rolloutId ? { rolloutId: lease.rolloutId } : {}),
        leaseSeconds: 900,
      }),
    });
  }

  async #request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await this.#fetch(`${this.#apiUrl}${path}`, {
      ...init,
      headers: {
        "x-agentrl-internal-token": this.#token,
        ...(typeof init.body === "string"
          ? { "content-type": "application/json" }
          : {}),
        ...init.headers,
      },
    });
    if (!response.ok) {
      throw new InternalApiError(
        response.status,
        await response.text(),
        path,
      );
    }
    return response;
  }
}

export class InternalApiError extends Error {
  constructor(
    readonly status: number,
    readonly responseBody: string,
    readonly path: string,
  ) {
    super(`Internal API ${path} returned ${status}: ${responseBody}`);
  }
}

export function digestBytes(bytes: Uint8Array): Digest {
  const value = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  return value as Digest;
}

export function finalStateDigest(paths: Array<{ path: string; bytes: Uint8Array }>): Digest {
  return contentDigest(
    paths
      .sort((left, right) => left.path.localeCompare(right.path))
      .map((item) => ({
        path: item.path,
        digest: digestBytes(item.bytes),
      })),
  );
}

export function createEpisode(input: {
  lease: WorkerLease;
  context: ExecutionContext;
  calls: Episode["calls"];
  actions: Episode["actions"];
  observations: Episode["observations"];
  signals: Record<string, number>;
  artifacts: ArtifactReceipt[];
  finalStateDigest: Digest;
  durationMs: number;
  startedAt: string;
  completedAt: string;
  evidenceRefs: string[];
  costUsd?: number;
  toolMs?: number;
}): Episode {
  return {
    schemaVersion: "agentrl.episode/v1",
    episodeId: `ep_${randomUUID()}`,
    rolloutId: input.lease.rolloutId ?? input.context.rollout.id,
    taskId: input.context.task.id,
    environmentDigest: input.context.task.environment
      .digest as Episode["environmentDigest"],
    harness: {
      id: input.context.harness.id,
      version: input.context.harness.version,
      digest: input.context.harness.digest as Episode["harness"]["digest"],
    },
    policyModel: {
      endpointId: input.context.model.id,
      provider: input.context.model.provider,
      model: input.context.model.model,
      ...(input.context.model.revision
        ? { revision: input.context.model.revision }
        : {}),
    },
    calls: input.calls,
    actions: input.actions,
    observations: input.observations,
    signals: input.signals,
    artifacts: input.artifacts,
    finalStateDigest: input.finalStateDigest,
    cost: { amount: input.costUsd ?? 0, currency: "USD" },
    timing: {
      wallMs: input.durationMs,
      modelMs: 0,
      toolMs: input.toolMs ?? 0,
    },
    evidenceRefs: input.evidenceRefs,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
  };
}
