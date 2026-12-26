import { z } from "zod";
import { PgBossQueue } from "@agentrl/job-queue";
import { OutboxDispatcher } from "./dispatcher.js";
import { HttpOutboxClient } from "./http-outbox.js";
import { HttpRecoveryClient } from "./http-recovery.js";

const config = z
  .object({
    AGENTRL_API_URL: z.string().url(),
    AGENTRL_DATABASE_URL: z.string().min(1),
    AGENTRL_INTERNAL_TOKEN: z.string().min(1),
    AGENTRL_CONTROL_POLL_MS: z.coerce.number().int().min(250).default(1000),
  })
  .parse(process.env);

const queue = new PgBossQueue(config.AGENTRL_DATABASE_URL);
await queue.start();
const dispatcher = new OutboxDispatcher(
  new HttpOutboxClient(config.AGENTRL_API_URL, config.AGENTRL_INTERNAL_TOKEN),
  queue,
);
const recovery = new HttpRecoveryClient(
  config.AGENTRL_API_URL,
  config.AGENTRL_INTERNAL_TOKEN,
);

let running = true;
let lastRecoveryAt = 0;
let wake: (() => void) | undefined;
process.once("SIGINT", () => {
  running = false;
  wake?.();
});
process.once("SIGTERM", () => {
  running = false;
  wake?.();
});

while (running) {
  const now = Date.now();
  if (now - lastRecoveryAt >= 30_000) {
    lastRecoveryAt = now;
    try {
      await recovery.run();
    } catch (error) {
      process.stderr.write(
        `[control-worker] lease recovery failed: ${
          error instanceof Error ? error.stack ?? error.message : String(error)
        }\n`,
      );
    }
  }

  try {
    const dispatched = await dispatcher.dispatchOnce();
    if (dispatched) {
      continue;
    }
  } catch (error) {
    process.stderr.write(
      `[control-worker] outbox dispatch failed: ${
        error instanceof Error ? error.stack ?? error.message : String(error)
      }\n`,
    );
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, config.AGENTRL_CONTROL_POLL_MS);
    function done() {
      clearTimeout(timer);
      wake = undefined;
      resolve();
    }
    wake = done;
  });
}

await queue.stop();
