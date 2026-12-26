import type {
  PublishEvent,
  QueuePublisher,
} from "@agentrl/adapter-api";

export interface OutboxClient {
  claim(): Promise<PublishEvent | null>;
  acknowledge(id: string): Promise<void>;
}

export class OutboxDispatcher {
  constructor(
    readonly outbox: OutboxClient,
    readonly queue: QueuePublisher,
  ) {}

  async dispatchOnce(): Promise<boolean> {
    const event = await this.outbox.claim();
    if (!event) {
      return false;
    }
    await this.queue.publish(event);
    await this.outbox.acknowledge(event.id);
    return true;
  }
}

