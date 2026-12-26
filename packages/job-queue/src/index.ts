import PgBoss from "pg-boss";
import type {
  PublishEvent,
  WorkerLease,
} from "@agentrl/adapter-api";

type QueueKind = WorkerLease["kind"];

interface QueueJob {
  id: string;
  data: Record<string, unknown>;
  retrycount?: number;
}

interface PgBossClient {
  start(): Promise<void>;
  stop(options?: { graceful?: boolean }): Promise<void>;
  createQueue(name: string): Promise<void>;
  send(
    name: string,
    data: Record<string, unknown>,
    options: Record<string, unknown>,
  ): Promise<string | null>;
  fetch(name: string, options?: Record<string, unknown>): Promise<unknown>;
  complete(
    name: string,
    id: string,
    data?: Record<string, unknown>,
  ): Promise<void>;
  fail(
    name: string,
    id: string,
    data?: Record<string, unknown>,
  ): Promise<void>;
  touch(name: string, id: string): Promise<void>;
}

export interface JobQueue {
  start(): Promise<void>;
  stop(): Promise<void>;
  publish(event: PublishEvent): Promise<void>;
  claim(
    kind: QueueKind,
    workerId: string,
    leaseSeconds: number,
  ): Promise<WorkerLease | null>;
  complete(
    lease: WorkerLease,
    result: Record<string, unknown>,
  ): Promise<void>;
  fail(
    lease: WorkerLease,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void>;
  heartbeat(lease: WorkerLease): Promise<void>;
}

export class PgBossQueue implements JobQueue {
  readonly #boss: PgBossClient;
  readonly queues: QueueKind[] = ["rollout", "verification", "training", "evaluation"];

  constructor(connectionString: string) {
    this.#boss = new PgBoss(connectionString) as unknown as PgBossClient;
  }

  async start(): Promise<void> {
    await this.#boss.start();
    for (const queue of this.queues) {
      await this.#boss.createQueue(queue);
    }
  }

  async stop(): Promise<void> {
    await this.#boss.stop({ graceful: true });
  }

  async publish(event: PublishEvent): Promise<void> {
    await this.#boss.send(event.kind, event.payload, {
      singletonKey: event.id,
      retryLimit: 3,
      retryDelay: 5,
      retryBackoff: true,
      expireInSeconds: 900,
    });
  }

  async claim(
    kind: QueueKind,
    _workerId: string,
    leaseSeconds: number,
  ): Promise<WorkerLease | null> {
    const fetched = await this.#boss.fetch(kind, { batchSize: 1 });
    const job = normalizeJob(fetched);
    if (!job) {
      return null;
    }

    const payload = job.data;
    return {
      leaseId: job.id,
      jobId: stringValue(payload.jobId, job.id),
      kind,
      ...(stringValue(payload.rolloutId)
        ? { rolloutId: stringValue(payload.rolloutId) }
        : {}),
      payload,
      attempt: (job.retrycount ?? 0) + 1,
      expiresAt: new Date(Date.now() + leaseSeconds * 1000).toISOString(),
    };
  }

  async complete(
    lease: WorkerLease,
    result: Record<string, unknown>,
  ): Promise<void> {
    await this.#boss.complete(lease.kind, lease.leaseId, result);
  }

  async fail(
    lease: WorkerLease,
    failure: { code: string; message: string; retryable: boolean },
  ): Promise<void> {
    await this.#boss.fail(lease.kind, lease.leaseId, failure);
  }

  async heartbeat(lease: WorkerLease): Promise<void> {
    await this.#boss.touch(lease.kind, lease.leaseId);
  }
}

function normalizeJob(fetched: unknown): QueueJob | null {
  const candidate = Array.isArray(fetched) ? fetched[0] : fetched;
  if (!candidate || typeof candidate !== "object") {
    return null;
  }
  const record = candidate as Record<string, unknown>;
  if (typeof record.id !== "string") {
    return null;
  }
  const data =
    record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : {};
  return {
    id: record.id,
    data,
    ...(typeof record.retrycount === "number"
      ? { retrycount: record.retrycount }
      : {}),
  };
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

