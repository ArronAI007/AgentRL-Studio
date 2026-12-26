#!/usr/bin/env node
import { runHarnessCommand } from "./index.js";

const executable = process.env.AGENTRL_HARNESS_EXECUTABLE;
if (!executable) {
  throw new Error("AGENTRL_HARNESS_EXECUTABLE is required");
}

const result = await runHarnessCommand({
  executable,
  args: process.argv.slice(2),
  cwd: process.env.AGENTRL_HARNESS_CWD ?? process.cwd(),
  env: process.env,
  timeoutMs: Number(process.env.AGENTRL_HARNESS_TIMEOUT_MS ?? 900_000),
});

process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.exitCode ?? 1;

