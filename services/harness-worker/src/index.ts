import { spawn } from "node:child_process";

export interface HarnessCommand {
  executable: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

export interface HarnessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export async function runHarnessCommand(
  command: HarnessCommand,
  onStdoutLine?: (line: string) => void,
): Promise<HarnessResult> {
  const startedAt = performance.now();
  const child = spawn(command.executable, command.args, {
    cwd: command.cwd,
    env: command.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (!child.stdout || !child.stderr) {
    throw new Error("Harness process pipes were not created");
  }

  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  let stdoutBuffer = "";
  let stderr = "";

  child.stdout.on("data", (chunk: Buffer) => {
    stdoutChunks.push(chunk);
    if (!onStdoutLine) {
      return;
    }
    stdoutBuffer += chunk.toString("utf8");
    let newline = stdoutBuffer.indexOf("\n");
    while (newline >= 0) {
      const line = stdoutBuffer.slice(0, newline).replace(/\r$/, "");
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      if (line.trim()) {
        onStdoutLine(line);
      }
      newline = stdoutBuffer.indexOf("\n");
    }
  });

  child.stderr.on("data", (chunk: Buffer) => {
    stderrChunks.push(chunk);
    stderr += chunk.toString("utf8");
  });

  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 5000).unref();
  }, command.timeoutMs);

  const outcome = await new Promise<{
    exitCode: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exitCode, signal) => resolve({ exitCode, signal }));
  }).finally(() => clearTimeout(timeout));

  if (stdoutBuffer.trim() && onStdoutLine) {
    onStdoutLine(stdoutBuffer.replace(/\r$/, ""));
  }

  if (timedOut) {
    throw new HarnessTimeoutError(command.timeoutMs, stderr);
  }

  return {
    ...outcome,
    stdout: Buffer.concat(stdoutChunks).toString("utf8"),
    stderr: stderr || Buffer.concat(stderrChunks).toString("utf8"),
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
}

export class HarnessTimeoutError extends Error {
  constructor(
    readonly timeoutMs: number,
    readonly stderr: string,
  ) {
    super(`Harness timed out after ${timeoutMs}ms`);
  }
}
