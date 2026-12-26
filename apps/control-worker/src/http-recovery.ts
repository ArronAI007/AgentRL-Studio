export interface RecoverySummary {
  requeuedRollouts: number;
  failedRollouts: number;
  requeuedVerifications: number;
}

export class HttpRecoveryClient {
  readonly #apiUrl: string;
  readonly #token: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(
    apiUrl: string,
    token: string,
    fetchImplementation: typeof globalThis.fetch = globalThis.fetch,
  ) {
    this.#apiUrl = apiUrl.replace(/\/$/, "");
    this.#token = token;
    this.#fetch = fetchImplementation;
  }

  async run(): Promise<RecoverySummary> {
    const response = await this.#fetch(
      `${this.#apiUrl}/v1/internal/recovery/run`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-agentrl-internal-token": this.#token,
        },
        body: "{}",
      },
    );
    if (!response.ok) {
      throw new Error(
        `Recovery API returned ${response.status}: ${await response.text()}`,
      );
    }
    const body = (await response.json()) as { recovered: RecoverySummary };
    return body.recovered;
  }
}

