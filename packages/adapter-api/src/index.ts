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

