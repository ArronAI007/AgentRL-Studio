export interface VersionedRef {
  id: string;
  version: string;
  digest: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
}

export interface TaskSpec {
  id: string;
  version: string;
  digest: string;
  projectId: string;
  name: string;
  description: string;
  environment: VersionedRef;
  defaultHarness: VersionedRef;
  verifier: VersionedRef;
  metadata: Record<string, unknown>;
}

export interface Experiment {
  id: string;
  projectId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface ModelEndpoint {
  id: string;
  projectId: string;
  version: string;
  provider: string;
  model: string;
  baseUrl: string;
}

export type RolloutStatus =
  | "queued"
  | "running"
  | "verifying"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface Rollout {
  id: string;
  projectId: string;
  experimentId: string;
  task: VersionedRef;
  environment: VersionedRef;
  harness: VersionedRef;
  modelEndpoint: VersionedRef;
  verifier: VersionedRef;
  status: RolloutStatus;
  attempt: number;
  input: Record<string, unknown>;
  episodeDigest?: string;
  finalStateDigest?: string;
  rewardDigest?: string;
  reward?: number;
  failureCode?: string;
  failureMessage?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface Overview {
  projectId: string | null;
  projects: Project[];
  tasks: TaskSpec[];
  experiments: Experiment[];
  models: ModelEndpoint[];
  rollouts: Rollout[];
}

export interface RolloutEvent {
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}
