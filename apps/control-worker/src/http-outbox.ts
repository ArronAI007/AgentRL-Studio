import type {
  PublishEvent,
  QueuePublisher,
} from "@agentrl/adapter-api";
import type { OutboxClient } from "./dispatcher.js";

export class HttpOutboxClient implements OutboxClient {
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

  async claim(): Promise<PublishEvent | null> {
    const response = await this.#fetch(
      `${this.#apiUrl}/v1/internal/outbox/claim`,
      {
        method: "POST",
        headers: this.#headers(),
        body: "{}",
      },
    );
    await assertOk(response);
    const body = (await response.json()) as { event: PublishEvent | null };
    return body.event;
  }

  async acknowledge(id: string): Promise<void> {
    const response = await this.#fetch(
      `${this.#apiUrl}/v1/internal/outbox/${encodeURIComponent(id)}/published`,
      {
        method: "POST",
        headers: this.#headers(),
        body: JSON.stringify({ published: true }),
      },
    );
    await assertOk(response);
  }

  #headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      "x-agentrl-internal-token": this.#token,
    };
  }
}

export type PublishQueue = QueuePublisher;

async function assertOk(response: Response): Promise<void> {
  if (!response.ok) {
    throw new Error(
      `Control API returned ${response.status}: ${await response.text()}`,
    );
  }
}

