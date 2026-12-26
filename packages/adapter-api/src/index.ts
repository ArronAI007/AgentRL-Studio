import type { Digest, VersionedRef } from "@agentrl/domain";

export interface TrainerCapabilities {
  onlineRl: boolean;
  offlineRl: boolean;
  sft: boolean;
  tokenCapture: boolean;
  multiTurn: boolean;
  multiNode: boolean;
  asyncTraining: boolean;
}

export interface TrainingRecipe {
  schemaVersion: "agentrl.training-recipe/v1";
  projectId: string;
  experimentId: string;
  datasetVersionId: string;
  backend: {
    id: string;
    config: Record<string, unknown>;
  };
  hyperparameters: Record<string, unknown>;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export interface TrainingJob {
  jobId: string;
  externalJobId?: string;
  status: "queued" | "running";
}

export interface TrainingStatus {
  jobId: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress?: number;
  message?: string;
}

export interface TrainingResult {
  jobId: string;
  status: TrainingStatus["status"];
  artifactDigest?: Digest;
  metrics: Record<string, number>;
}

export interface TrainerBackend {
  readonly id: string;
  readonly version: string;
  readonly capabilities: TrainerCapabilities;
  validate(recipe: TrainingRecipe): Promise<ValidationResult>;
  submit(recipe: TrainingRecipe): Promise<TrainingJob>;
  status(jobId: string): Promise<TrainingStatus>;
  cancel(jobId: string): Promise<void>;
  collect(jobId: string): Promise<TrainingResult>;
}

export interface AdapterDescriptor {
  id: string;
  version: string;
  kind: "trainer" | "environment" | "harness";
  capabilities: Record<string, boolean>;
  available: boolean;
  reason?: string;
  runtime?: "integrated" | "isolated-bridge" | "manifest-adapter";
  requiresGpu?: boolean;
}

export interface AdapterCatalog {
  list(): AdapterDescriptor[];
  get(id: string): AdapterDescriptor | undefined;
}

export class InMemoryAdapterCatalog implements AdapterCatalog {
  readonly #adapters = new Map<string, AdapterDescriptor>();

  register(descriptor: AdapterDescriptor): void {
    if (this.#adapters.has(descriptor.id)) {
      throw new Error(`Adapter already registered: ${descriptor.id}`);
    }
    this.#adapters.set(descriptor.id, descriptor);
  }

  list(): AdapterDescriptor[] {
    return [...this.#adapters.values()].sort((left, right) =>
      left.id.localeCompare(right.id),
    );
  }

  get(id: string): AdapterDescriptor | undefined {
    return this.#adapters.get(id);
  }
}

export const BUILT_IN_ADAPTERS = [
  {
    id: "agent-lightning",
    version: "1.0.4",
    kind: "trainer",
    runtime: "integrated",
    requiresGpu: true,
    available: true,
    reason: "CPU integration profile is bundled; policy optimization requires CUDA",
    capabilities: {
      onlineRl: true,
      offlineRl: true,
      sft: true,
      tokenCapture: true,
      multiTurn: true,
      multiNode: true,
      asyncTraining: true,
    },
  },
  {
    id: "rllm",
    version: "0.3.0.pre",
    kind: "trainer",
    runtime: "isolated-bridge",
    requiresGpu: true,
    available: false,
    reason: "Requires the pinned rLLM checkout and an isolated framework bridge",
    capabilities: {
      onlineRl: true,
      offlineRl: false,
      sft: true,
      tokenCapture: true,
      multiTurn: true,
      multiNode: true,
      asyncTraining: true,
    },
  },
  {
    id: "verl",
    version: "0.10.0",
    kind: "trainer",
    runtime: "isolated-bridge",
    requiresGpu: true,
    available: false,
    reason: "Requires verl in an isolated CUDA/Ray training environment",
    capabilities: {
      onlineRl: true,
      offlineRl: false,
      sft: true,
      tokenCapture: true,
      multiTurn: true,
      multiNode: true,
      asyncTraining: true,
    },
  },
  {
    id: "skyrl",
    version: "0.3.1",
    kind: "trainer",
    runtime: "isolated-bridge",
    requiresGpu: true,
    available: false,
    reason: "Requires SkyRL Train in an isolated CUDA/Ray training environment",
    capabilities: {
      onlineRl: true,
      offlineRl: false,
      sft: false,
      tokenCapture: true,
      multiTurn: true,
      multiNode: true,
      asyncTraining: true,
    },
  },
  {
    id: "areal",
    version: "1.0.4",
    kind: "trainer",
    runtime: "isolated-bridge",
    requiresGpu: true,
    available: false,
    reason: "Requires AReaL in an isolated CUDA training environment",
    capabilities: {
      onlineRl: true,
      offlineRl: true,
      sft: true,
      tokenCapture: true,
      multiTurn: true,
      multiNode: true,
      asyncTraining: true,
    },
  },
  {
    id: "harbor",
    version: "external",
    kind: "environment",
    runtime: "manifest-adapter",
    available: true,
    capabilities: {
      manifest: true,
      localFiles: true,
      deterministicVerifier: true,
    },
  },
  {
    id: "nemo-gym",
    version: "0.7.1",
    kind: "environment",
    runtime: "manifest-adapter",
    available: true,
    capabilities: {
      manifest: true,
      datasets: true,
      environmentServers: true,
      nativeRuntime: false,
    },
  },
] as const satisfies readonly AdapterDescriptor[];

export interface WorkerLease {
  leaseId: string;
  jobId: string;
  kind: "rollout" | "verification" | "training" | "evaluation";
  rolloutId?: string;
  payload: Record<string, unknown>;
  attempt: number;
  expiresAt: string;
}

export interface WorkerApi {
  claim(kind: WorkerLease["kind"]): Promise<WorkerLease | null>;
  complete(lease: WorkerLease, result: Record<string, unknown>): Promise<void>;
  fail(
    lease: WorkerLease,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void>;
  heartbeat(lease: WorkerLease): Promise<void>;
}

export interface PublishEvent {
  id: string;
  kind: WorkerLease["kind"];
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface QueuePublisher {
  publish(event: PublishEvent): Promise<void>;
}

export function versionedRef(
  id: string,
  version: string,
  digest: Digest,
): VersionedRef {
  return { id, version, digest };
}
