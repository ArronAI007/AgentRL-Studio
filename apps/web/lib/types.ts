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
  rawSessionArtifactDigest?: string;
  finalStateDigest?: string;
  finalStateArtifactDigest?: string;
  rewardDigest?: string;
  reward?: number;
  failureCode?: string;
  failureMessage?: string;
  integrityStatus?: string;
  integrityReport?: {
    status: string;
    violations?: string[];
    checkedFiles?: string[];
  };
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface TrainingRun {
  id: string;
  projectId: string;
  experimentId: string;
  backend: VersionedRef;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  attempt: number;
  metrics: Record<string, number>;
  progress: number;
  message?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ComparisonMetricSummary {
  meanReward?: number;
  passRate?: number;
  rolloutCount: number;
}

export interface FrameworkComparisonEntry {
  trainingRun: TrainingRun;
  after: ComparisonMetricSummary | null;
  delta: {
    meanReward: number | null;
    passRate: number | null;
  };
  comparableMetrics: {
    meanReward: number;
    passRate: number;
    rolloutCount: number;
  } | null;
  comparable: boolean;
  rank: number | null;
}

export interface FrameworkComparison {
  experimentId: string;
  trainingRunIds: string[];
  commonTaskVersionIds: string[];
  taskSetDigest: string | null;
  entries: FrameworkComparisonEntry[];
}

export interface Overview {
  projectId: string | null;
  projects: Project[];
  tasks: TaskSpec[];
  experiments: Experiment[];
  models: ModelEndpoint[];
  rollouts: Rollout[];
  trainingRuns: TrainingRun[];
}

export interface RolloutEvent {
  sequence: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}
