import os from "node:os";
import { z } from "zod";
import { parseWorkerConfig } from "@agentrl/config";
import { InternalApiClient } from "./internal-client.js";
import { PiWorker } from "./worker.js";

const config = parseWorkerConfig();
const workerId =
  config.AGENTRL_WORKER_ID ?? `pi-${os.hostname()}-${process.pid}`;
const sandbox = z
  .object({
    AGENTRL_SANDBOX_MODE: z.enum(["local", "docker"]),
    AGENTRL_SANDBOX_IMAGE: z.string().min(1).optional(),
    AGENTRL_SANDBOX_NETWORK: z.string().min(1).default("bridge"),
    AGENTRL_SANDBOX_RUN_ROOT: z.string().min(1).default(os.tmpdir()),
    AGENTRL_SANDBOX_HOST_ROOT: z.string().min(1).optional(),
  })
  .parse(process.env);
const parsedPiArgs = process.env.AGENTRL_PI_ARGS_JSON
  ? z.array(z.string()).parse(JSON.parse(process.env.AGENTRL_PI_ARGS_JSON))
  : undefined;
const piArgs =
  parsedPiArgs && parsedPiArgs.length > 0 ? parsedPiArgs : undefined;
const api = new InternalApiClient(
  config.AGENTRL_API_URL,
  config.AGENTRL_INTERNAL_TOKEN,
  workerId,
);
const worker = new PiWorker({
  api,
  workerId,
  environmentsRoot: process.env.AGENTRL_ENVIRONMENTS_ROOT ?? process.cwd(),
  ...(process.env.AGENTRL_PI_EXECUTABLE
    ? { piExecutable: process.env.AGENTRL_PI_EXECUTABLE }
    : {}),
  ...(piArgs ? { piArgs } : {}),
  harnessTimeoutMs: Number(
    process.env.AGENTRL_HARNESS_TIMEOUT_MS ?? 900_000,
  ),
  ...(process.env.AGENTRL_MODEL_API_KEY
    ? { modelApiKey: process.env.AGENTRL_MODEL_API_KEY }
    : {}),
  sandbox: {
    mode: sandbox.AGENTRL_SANDBOX_MODE,
    ...(sandbox.AGENTRL_SANDBOX_IMAGE
      ? { image: sandbox.AGENTRL_SANDBOX_IMAGE }
      : {}),
    network: sandbox.AGENTRL_SANDBOX_NETWORK,
    localRunRoot: sandbox.AGENTRL_SANDBOX_RUN_ROOT,
    ...(sandbox.AGENTRL_SANDBOX_HOST_ROOT
      ? { hostRunRoot: sandbox.AGENTRL_SANDBOX_HOST_ROOT }
      : {}),
  },
  executionRuntime: config.AGENTRL_EXECUTION_RUNTIME,
});

let running = true;
let wake: (() => void) | undefined;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    running = false;
    wake?.();
  });
}

while (running) {
  try {
    const lease = await api.claim(
      "rollout",
      config.AGENTRL_EXECUTION_RUNTIME,
    );
    if (lease) {
      await worker.process(lease);
      continue;
    }
  } catch (error) {
    process.stderr.write(
      `[pi-worker:${workerId}] claim failed: ${
        error instanceof Error ? error.stack ?? error.message : String(error)
      }\n`,
    );
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, config.AGENTRL_WORKER_POLL_MS);
    function done() {
      clearTimeout(timer);
      wake = undefined;
      resolve();
    }
    wake = done;
  });
}
