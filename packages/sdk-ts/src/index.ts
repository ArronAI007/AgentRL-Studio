import type { ArtifactReceipt, Rollout, TaskSpec } from "@agentrl/domain";

export interface CreateRolloutInput {
  projectId: string;
  experimentId: string;
  taskVersionId: string;
  harnessVersionId: string;
  modelEndpointId: string;
  verifierVersionId: string;
  input: Record<string, unknown>;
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

  async cancelRollout(id: string): Promise<Rollout> {
    return this.#request(`/v1/rollouts/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    });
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
