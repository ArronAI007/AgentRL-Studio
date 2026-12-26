export type Id = string;
export type Digest = `sha256:${string}`;

export interface VersionedRef {
  id: Id;
  version: string;
  digest: Digest;
}

export interface Ownership {
  projectId: Id;
  createdBy: string;
  createdAt: string;
}

export interface TaskSpec extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  name: string;
  description: string;
  environment: VersionedRef;
  defaultHarness: VersionedRef;
  verifier: VersionedRef;
  inputSchema: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

export interface EnvironmentVersion extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  provider: "harbor" | "nemo_gym";
  source: string;
  spec: Record<string, unknown>;
  visibility?: "project" | "private";
  ownerTeamId?: Id;
}

export interface AgentHarnessVersion extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  kind: "pi" | "codex" | "claude" | "custom";
  executable: string;
  defaultArgs: string[];
  capabilityManifest: Record<string, unknown>;
}

export interface ModelEndpoint extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  provider: string;
  baseUrl: string;
  model: string;
  revision?: string;
}

export interface VerifierVersion extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  kind: "deterministic" | "command" | "composite";
  config: Record<string, unknown>;
  visibility?: "project" | "private";
  ownerTeamId?: Id;
}

export type RolloutStatus =
  | "queued"
  | "running"
  | "verifying"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface Rollout {
  id: Id;
  projectId: Id;
  experimentId: Id;
  task: VersionedRef;
  environment: VersionedRef;
  harness: VersionedRef;
  modelEndpoint: VersionedRef;
  verifier: VersionedRef;
  status: RolloutStatus;
  attempt: number;
  input: Record<string, unknown>;
  episodeDigest?: Digest;
  finalStateDigest?: Digest;
  finalStateArtifactDigest?: Digest;
  rawSessionArtifactDigest?: Digest;
  rewardDigest?: Digest;
  reward?: number;
  failureCode?: string;
  failureMessage?: string;
  createdAt: string;
  integrityStatus?: "not_checked" | "passed" | "violation";
  integrityReport?: Record<string, unknown>;
  startedAt?: string;
  completedAt?: string;
}

export interface Team extends Ownership {
  id: Id;
  name: string;
}

export interface ExecutionPolicy {
  projectId: Id;
  runtime: "docker" | "kubernetes" | "slurm";
  sandboxNetwork: "none" | "bridge";
  maxActiveRollouts: number;
  requireRewardIntegrity: boolean;
  labels: Record<string, string>;
  updatedBy: string;
  updatedAt: string;
}

export interface PluginManifest extends Ownership {
  id: Id;
  version: string;
  kind: "environment" | "verifier" | "trainer" | "harness" | "policy";
  entrypoint: string;
  digest: Digest;
  manifest: Record<string, unknown>;
  status: "declared" | "verified";
}

export interface ArtifactReceipt {
  digest: Digest;
  uri: string;
  mediaType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface RewardVector {
  schemaVersion: "agentrl.reward/v1";
  rolloutId: Id;
  verifier: VersionedRef;
  scalar: number;
  passed: boolean;
  components: Record<string, number>;
  checks: Array<{
    id: string;
    kind: string;
    passed: boolean;
    weight: number;
    message: string;
  }>;
  evidenceRefs: string[];
}

export interface ModelCall {
  id: Id;
  providerRequestId?: string;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
  content: unknown;
  startedAt: string;
  completedAt: string;
}

export interface AgentAction {
  id: Id;
  callId?: Id;
  kind: string;
  name: string;
  arguments: Record<string, unknown>;
  occurredAt: string;
}

export interface AgentObservation {
  id: Id;
  actionId?: Id;
  kind: string;
  content: string;
  data: Record<string, unknown>;
  occurredAt: string;
}

export interface Episode {
  schemaVersion: "agentrl.episode/v1";
  episodeId: Id;
  rolloutId: Id;
  taskId: Id;
  environmentDigest: Digest;
  harness: VersionedRef;
  policyModel: {
    endpointId: Id;
    provider: string;
    model: string;
    revision?: string;
  };
  calls: ModelCall[];
  actions: AgentAction[];
  observations: AgentObservation[];
  reward?: RewardVector;
  signals: Record<string, number>;
  artifacts: ArtifactReceipt[];
  finalStateDigest: Digest;
  cost: { amount: number; currency: string };
  timing: { wallMs: number; modelMs: number; toolMs: number };
  evidenceRefs: string[];
  startedAt: string;
  completedAt: string;
}

export interface DatasetVersion extends Ownership {
  id: Id;
  version: string;
  digest: Digest;
  artifactDigest: Digest;
  experimentId?: Id;
  rolloutIds: Id[];
  recordCount: number;
  metadata: Record<string, unknown>;
  format: "jsonl" | "parquet";
}

export interface Experiment extends Ownership {
  id: Id;
  name: string;
  description: string;
  datasetVersion?: VersionedRef;
}

export interface TrainingRun extends Ownership {
  id: Id;
  experimentId: Id;
  backend: VersionedRef;
  datasetVersionId: Id;
  baseModelEndpointId: Id;
  trainedModelEndpointId?: Id;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  attempt: number;
  recipe: Record<string, unknown>;
  metrics: Record<string, number>;
  progress: number;
  message?: string;
  externalJobId?: string;
  resultArtifactDigest?: Digest;
  startedAt?: string;
  completedAt?: string;
}

export interface EvaluationRun extends Ownership {
  id: Id;
  experimentId: Id;
  trainingRunId?: Id;
  stage: "before" | "after";
  modelEndpointId: Id;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  rolloutCount: number;
  meanReward?: number;
  passRate?: number;
  completedAt?: string;
}

export function assertDigest(value: string): asserts value is Digest {
  if (!/^sha256:[a-f0-9]{64}$/.test(value)) {
    throw new TypeError(`Invalid SHA-256 digest: ${value}`);
  }
}
