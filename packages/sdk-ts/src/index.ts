import type {
  ArtifactReceipt,
  DatasetVersion,
  EnvironmentVersion,
  ExecutionPolicy,
  EvaluationRun,
  Rollout,
  TaskSpec,
  TrainingRun,
  VerifierVersion,
} from "@agentrl/domain";

export interface CreateRolloutInput {
  projectId: string;
  experimentId: string;
  taskVersionId: string;
  harnessVersionId: string;
  modelEndpointId: string;
  verifierVersionId: string;
  input: Record<string, unknown>;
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

export interface HarborImportResult {
  environment: Record<string, unknown>;
  verifier: Record<string, unknown>;
  task: TaskSpec;
}

export interface CreateExperimentInput {
  id: string;
  projectId: string;
  name: string;
  description: string;
  createdBy: string;
}

export interface CreateEnvironmentInput {
  id: string;
  projectId: string;
  version: string;
  provider: EnvironmentVersion["provider"];
  source: string;
  spec: Record<string, unknown>;
  visibility?: "project" | "private";
  ownerTeamId?: string;
  createdBy: string;
}

export interface CreateVerifierInput {
  id: string;
  projectId: string;
  version: string;
  kind: VerifierVersion["kind"];
  config: Record<string, unknown>;
  visibility?: "project" | "private";
  ownerTeamId?: string;
  createdBy: string;
}

export interface RegisterPluginInput {
  id: string;
  version: string;
  projectId: string;
  kind: "environment" | "verifier" | "trainer" | "harness" | "policy";
  entrypoint: string;
  configSchema: Record<string, unknown>;
  capabilities: Record<string, boolean>;
  packageDigest?: string;
  files: Array<{
    path: string;
    digest: string;
    sizeBytes: number;
  }>;
}

export interface ExportDatasetInput {
  id: string;
  version: string;
  projectId: string;
  experimentId?: string;
  rolloutIds?: string[];
  format?: "jsonl";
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

export interface AgentRLClientOptions {
  baseUrl: string;
  token: string;
  fetch?: typeof globalThis.fetch;
}

export class AgentRLClient {
  readonly #baseUrl: string;
  readonly #token: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: AgentRLClientOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/$/, "");
    this.#token = options.token;
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async createTask(
    task: Omit<TaskSpec, "id" | "createdAt" | "createdBy" | "digest">,
  ): Promise<TaskSpec> {
    return this.#request("/v1/tasks", {
      method: "POST",
      body: JSON.stringify(task),
    });
  }

  async createRollout(input: CreateRolloutInput): Promise<Rollout> {
    return this.#request("/v1/rollouts", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getRollout(id: string): Promise<Rollout> {
    return this.#request(`/v1/rollouts/${encodeURIComponent(id)}`);
  }

  async listRollouts(projectId = ""): Promise<Rollout[]> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{ rollouts: Rollout[] }>(
      `/v1/rollouts${query}`,
    );
    return response.rollouts;
  }

  async listTasks(projectId = ""): Promise<TaskSpec[]> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{ tasks: TaskSpec[] }>(
      `/v1/tasks${query}`,
    );
    return response.tasks;
  }

  async getTask(id: string): Promise<TaskSpec> {
    return this.#request(`/v1/tasks/${encodeURIComponent(id)}`);
  }

  async createExperiment(
    input: CreateExperimentInput,
  ): Promise<Record<string, unknown>> {
    return this.#request("/v1/experiments", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listExperiments(
    projectId = "",
  ): Promise<Array<Record<string, unknown>>> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{
      experiments: Array<Record<string, unknown>>;
    }>(`/v1/experiments${query}`);
    return response.experiments;
  }

  async listAdapters(): Promise<Array<Record<string, unknown>>> {
    const response = await this.#request<{
      adapters: Array<Record<string, unknown>>;
    }>("/v1/adapters");
    return response.adapters;
  }

  async createEnvironment(
    input: CreateEnvironmentInput,
  ): Promise<EnvironmentVersion> {
    return this.#request("/v1/environments", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listEnvironments(projectId = ""): Promise<EnvironmentVersion[]> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{
      environments: EnvironmentVersion[];
    }>(`/v1/environments${query}`);
    return response.environments;
  }

  async createVerifier(
    input: CreateVerifierInput,
  ): Promise<VerifierVersion> {
    return this.#request("/v1/verifiers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listVerifiers(projectId = ""): Promise<VerifierVersion[]> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{ verifiers: VerifierVersion[] }>(
      `/v1/verifiers${query}`,
    );
    return response.verifiers;
  }

  async createTeam(
    input: {
      id: string;
      projectId: string;
      name: string;
      createdBy: string;
    },
  ): Promise<Record<string, unknown>> {
    return this.#request("/v1/teams", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listTeams(projectId = ""): Promise<Array<Record<string, unknown>>> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{
      teams: Array<Record<string, unknown>>;
    }>(`/v1/teams${query}`);
    return response.teams;
  }

  async addTeamMember(
    teamId: string,
    input: { principalId: string; role: "member" | "admin" },
  ): Promise<Record<string, unknown>> {
    return this.#request(`/v1/teams/${encodeURIComponent(teamId)}/members`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getExecutionPolicy(projectId: string): Promise<ExecutionPolicy> {
    return this.#request(
      `/v1/projects/${encodeURIComponent(projectId)}/execution-policy`,
    );
  }

  async putExecutionPolicy(
    projectId: string,
    input: Omit<ExecutionPolicy, "projectId" | "updatedAt" | "updatedBy">,
  ): Promise<ExecutionPolicy> {
    return this.#request(
      `/v1/projects/${encodeURIComponent(projectId)}/execution-policy`,
      {
        method: "PUT",
        body: JSON.stringify(input),
      },
    );
  }

  async registerPlugin(
    input: RegisterPluginInput,
  ): Promise<Record<string, unknown>> {
    return this.#request("/v1/plugins", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listPlugins(
    projectId = "",
    kind = "",
  ): Promise<Array<Record<string, unknown>>> {
    const query = new URLSearchParams();
    if (projectId) {
      query.set("projectId", projectId);
    }
    if (kind) {
      query.set("kind", kind);
    }
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : "";
    const response = await this.#request<{
      plugins: Array<Record<string, unknown>>;
    }>(`/v1/plugins${suffix}`);
    return response.plugins;
  }

  async importHarbor(input: HarborImportInput): Promise<HarborImportResult> {
    return this.#request("/v1/harbor/import", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async exportDataset(input: ExportDatasetInput): Promise<DatasetVersion> {
    return this.#request("/v1/datasets", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getDataset(id: string): Promise<DatasetVersion> {
    return this.#request(`/v1/datasets/${encodeURIComponent(id)}`);
  }

  async createTrainingRun(
    input: CreateTrainingRunInput,
  ): Promise<TrainingRun> {
    return this.#request("/v1/training-runs", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getTrainingRun(id: string): Promise<TrainingRun> {
    return this.#request(`/v1/training-runs/${encodeURIComponent(id)}`);
  }

  async listTrainingRuns(projectId = ""): Promise<TrainingRun[]> {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : "";
    const response = await this.#request<{ trainingRuns: TrainingRun[] }>(
      `/v1/training-runs${query}`,
    );
    return response.trainingRuns;
  }

  async createEvaluationRun(
    input: CreateEvaluationRunInput,
  ): Promise<EvaluationRun> {
    return this.#request("/v1/evaluations", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getEvaluationRun(id: string): Promise<EvaluationRun> {
    return this.#request(`/v1/evaluations/${encodeURIComponent(id)}`);
  }

  async compareExperiment(
    experimentId: string,
    trainingRunId?: string,
  ): Promise<Record<string, unknown>> {
    const query = trainingRunId
      ? `?trainingRunId=${encodeURIComponent(trainingRunId)}`
      : "";
    return this.#request(
      `/v1/experiments/${encodeURIComponent(experimentId)}/comparison${query}`,
    );
  }

  async compareFrameworks(
    experimentId: string,
    trainingRunIds: string[] = [],
  ): Promise<Record<string, unknown>> {
    const query =
      trainingRunIds.length > 0
        ? `?trainingRunIds=${encodeURIComponent(trainingRunIds.join(","))}`
        : "";
    return this.#request(
      `/v1/experiments/${encodeURIComponent(experimentId)}/frameworks${query}`,
    );
  }

  async cancelRollout(id: string): Promise<Rollout> {
    return this.#request(`/v1/rollouts/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    });
  }

  async downloadArtifact(digest: string): Promise<Uint8Array> {
    const response = await this.#fetch(
      `${this.#baseUrl}/v1/artifacts/${encodeURIComponent(digest)}`,
      {
        headers: { authorization: `Bearer ${this.#token}` },
      },
    );
    if (!response.ok) {
      throw new AgentRLApiError(response.status, await response.text());
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async uploadArtifact(
    bytes: Uint8Array,
    mediaType: string,
  ): Promise<ArtifactReceipt> {
    const body = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const digest = await digestBytes(body);
    return this.#request("/v1/artifacts", {
      method: "PUT",
      headers: {
        "content-type": mediaType,
        "x-agentrl-digest": digest,
      },
      body,
    });
  }

  async #request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.#fetch(`${this.#baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.#token}`,
        "content-type": "application/json",
        ...init.headers,
      },
    });

    if (!response.ok) {
      throw new AgentRLApiError(response.status, await response.text());
    }

    return (await response.json()) as T;
  }
}

export class AgentRLApiError extends Error {
  constructor(
    readonly status: number,
    readonly responseBody: string,
  ) {
    super(`AgentRL API returned ${status}: ${responseBody}`);
  }
}

async function digestBytes(bytes: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}
