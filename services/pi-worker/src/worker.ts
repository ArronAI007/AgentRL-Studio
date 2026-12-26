import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  runHarnessCommand,
  HarnessTimeoutError,
} from "@agentrl/harness-worker";
import {
  InternalApiClient,
  createEpisode,
  finalStateDigest,
  type WorkerLease,
} from "./internal-client.js";
import { PiEventMapper } from "./pi-events.js";
import {
  buildPiArguments,
  buildTaskPrompt,
  preparePiRuntime,
} from "./pi-runtime.js";
import {
  archiveDirectory,
  listFiles,
  prepareWorkspace,
} from "./workspace.js";
import {
  buildSandboxedCommand,
  sandboxForExecutionPolicy,
  type SandboxOptions,
} from "./sandbox.js";

export interface PiWorkerOptions {
  api: InternalApiClient;
  workerId: string;
  environmentsRoot: string;
  piExecutable?: string;
  piArgs?: string[];
  harnessTimeoutMs: number;
  modelApiKey?: string;
  sandbox: SandboxOptions;
  executionRuntime?: "docker" | "kubernetes" | "slurm";
}

export class PiWorker {
  constructor(readonly options: PiWorkerOptions) {}

  async process(lease: WorkerLease): Promise<void> {
    const rolloutId = lease.rolloutId;
    if (!rolloutId) {
      await this.options.api.fail(lease, {
        code: "missing_rollout_id",
        message: "Rollout job did not contain a rollout id",
        retryable: false,
      });
      return;
    }

    const heartbeat = setInterval(() => {
      void this.options.api.heartbeat(lease).catch((error: unknown) => {
        process.stderr.write(
          `[pi-worker:${this.options.workerId}] heartbeat failed: ${String(error)}\n`,
        );
      });
    }, 30_000);

    let completion: Record<string, unknown>;
    try {
      completion = await this.#execute(lease, rolloutId);
    } catch (error) {
      const retryable =
        error instanceof HarnessTimeoutError ||
        (error instanceof Error && /spawn|ENOENT|ECONN|socket/i.test(error.message));
      try {
        await this.options.api.fail(lease, {
          code:
            error instanceof HarnessTimeoutError
              ? "harness_timeout"
              : "harness_execution_failed",
          message: error instanceof Error ? error.message : String(error),
          retryable,
        });
      } finally {
        clearInterval(heartbeat);
      }
      return;
    }

    try {
      await this.options.api.complete(lease, completion);
    } catch (error) {
      // Keep the job unacknowledged so a completed upload can be retried by lease redelivery.
      process.stderr.write(
        `[pi-worker:${this.options.workerId}] completion report failed: ${String(error)}\n`,
      );
    } finally {
      clearInterval(heartbeat);
    }
  }

  async #execute(
    lease: WorkerLease,
    rolloutId: string,
  ): Promise<Record<string, unknown>> {
    const context = await this.options.api.getExecutionContext(rolloutId);
    if (context.harness.kind !== "pi") {
      throw new Error(
        `Pi worker cannot execute harness kind ${context.harness.kind}`,
      );
    }
    const executionRuntime = this.options.executionRuntime ?? "docker";
    const sandbox = sandboxForExecutionPolicy(
      this.options.sandbox,
      executionRuntime,
      context.executionPolicy,
    );

    const workspace = await prepareWorkspace(
      this.options.environmentsRoot,
      context.environment.source,
      context.environment.spec,
      this.options.sandbox.localRunRoot,
    );

    try {
      const sessionDir = path.join(workspace.root, ".agentrl");
      const agentDir = path.join(sessionDir, "pi-agent");
      const piSessionDir = path.join(sessionDir, "pi-sessions");
      const eventsPath = path.join(sessionDir, "pi-events.ndjson");
      const finalStatePath = path.join(workspace.root, ".agentrl-final-state.tar.gz");
      await preparePiRuntime(
        { agentDir, sessionDir: piSessionDir },
        context,
      );
      const mapper = new PiEventMapper();
      let malformedLines = 0;
      const startedAt = new Date().toISOString();
      const eventLines: string[] = [];

      const executable =
        this.options.piExecutable ?? context.harness.executable;
      const args = this.options.piArgs && this.options.piArgs.length > 0
        ? withJsonMode(this.options.piArgs)
        : [
            ...buildPiArguments(
              context.harness.defaultArgs,
              context.model.model,
            ),
            buildTaskPrompt(context),
          ];
      const modelApiKey =
        this.options.modelApiKey ?? process.env.OPENAI_API_KEY ?? "agentrl-local";
      const sandboxed = buildSandboxedCommand({
        sandbox,
        workspaceRoot: workspace.root,
        workdir: workspace.workdir,
        artifactsDir: workspace.artifactsDir,
        executable,
        args,
        timeoutMs: this.options.harnessTimeoutMs,
        environment: {
          AGENTRL_ROLLOUT_ID: rolloutId,
          AGENTRL_TASK_ID: context.task.id,
          AGENTRL_WORKDIR: workspace.workdir,
          AGENTRL_ARTIFACTS_DIR: workspace.artifactsDir,
          AGENTRL_INPUT_JSON: JSON.stringify(context.rollout.input),
          AGENTRL_MODEL_PROVIDER: context.model.provider,
          AGENTRL_MODEL_BASE_URL: context.model.baseUrl,
          AGENTRL_MODEL_NAME: context.model.model,
          AGENTRL_MODEL_API_KEY: modelApiKey,
          PI_MODEL_BASE_URL: context.model.baseUrl,
          PI_MODEL: context.model.model,
          PI_MODEL_API_KEY: modelApiKey,
          PI_CODING_AGENT_DIR: agentDir,
          PI_CODING_AGENT_SESSION_DIR: piSessionDir,
          PI_OFFLINE: "1",
          PI_TELEMETRY: "0",
          PI_SKIP_VERSION_CHECK: "1",
          OPENAI_BASE_URL: context.model.baseUrl,
          ...(this.options.modelApiKey
            ? { OPENAI_API_KEY: this.options.modelApiKey }
            : {}),
        },
      });
      const result = await runHarnessCommand(
        sandboxed.command,
        (line) => {
          eventLines.push(line);
          try {
            const event = JSON.parse(line) as Record<string, unknown>;
            if (!event || typeof event !== "object" || Array.isArray(event)) {
              malformedLines += 1;
              return;
            }
            const timestamp =
              typeof event.timestamp === "string"
                ? event.timestamp
                : new Date().toISOString();
            mapper.consume(event, timestamp);
          } catch {
            malformedLines += 1;
          }
        },
      );
      const completedAt = new Date().toISOString();

      await writeFile(
        eventsPath,
        eventLines.length > 0 ? `${eventLines.join("\n")}\n` : result.stdout,
        "utf8",
      );
      const eventArtifact = await this.options.api.uploadArtifact(
        await readFile(eventsPath),
        "application/x-ndjson",
      );
      const stderrArtifact = await this.options.api.uploadArtifact(
        Buffer.from(result.stderr, "utf8"),
        "text/plain",
      );

      if (result.exitCode !== 0) {
        throw new Error(
          `Pi exited with code ${result.exitCode ?? "null"} (events ${eventArtifact.digest})`,
        );
      }

      const sessionArtifacts = [];
      for (const sessionFile of await listSessionFiles(piSessionDir)) {
        sessionArtifacts.push(
          await this.options.api.uploadArtifact(
            await readFile(sessionFile),
            "application/x-ndjson",
          ),
        );
      }
      const rawSessionArtifactDigest =
        sessionArtifacts[0]?.digest ?? eventArtifact.digest;

      const generatedArtifacts = [];
      for (const relativePath of await listArtifactPaths(workspace.artifactsDir)) {
        const absolutePath = path.join(workspace.artifactsDir, relativePath);
        generatedArtifacts.push(
          await this.options.api.uploadArtifact(
            await readFile(absolutePath),
            mediaTypeFor(relativePath),
          ),
        );
      }

      const stateFiles = await listFiles(workspace.workdir);
      const stateDigest = finalStateDigest(stateFiles);
      await archiveDirectory(workspace.workdir, finalStatePath);
      const stateArtifact = await this.options.api.uploadArtifact(
        await readFile(finalStatePath),
        "application/gzip",
      );

      const signals: Record<string, number> = {
        ...mapper.signals,
        malformed_event_lines: malformedLines,
        unknown_event_types: mapper.unknownEventTypes.size,
      };
      if (mapper.unknownEventTypes.size > 0) {
        signals.unknown_event_type_names = mapper.unknownEventTypes.size;
      }

      const episode = createEpisode({
        lease,
        context,
        calls: mapper.calls,
        actions: mapper.actions,
        observations: mapper.observations,
        signals,
        artifacts: [
          eventArtifact,
          stderrArtifact,
          ...sessionArtifacts,
          stateArtifact,
          ...generatedArtifacts,
        ],
        finalStateDigest: stateDigest,
        durationMs: result.durationMs,
        startedAt,
        completedAt,
        evidenceRefs: [
          eventArtifact.digest,
          stderrArtifact.digest,
          ...sessionArtifacts.map((artifact) => artifact.digest),
          stateArtifact.digest,
        ],
        costUsd: mapper.costUsd,
        toolMs: mapper.toolMs,
      });
      const episodeBytes = Buffer.from(JSON.stringify(episode), "utf8");
      const episodeArtifact = await this.options.api.uploadArtifact(
        episodeBytes,
        "application/vnd.agentrl.episode+json",
      );

      return {
        rolloutId,
        episodeArtifactDigest: episodeArtifact.digest,
        rawSessionArtifactDigest,
        finalStateDigest: stateDigest,
        finalStateArtifactDigest: stateArtifact.digest,
        durationMs: result.durationMs,
      };
    } finally {
      await workspace.cleanup().catch((error: unknown) => {
        process.stderr.write(
          `[pi-worker:${this.options.workerId}] workspace cleanup failed: ${String(error)}\n`,
        );
      });
    }
  }
}

function withJsonMode(defaultArgs: string[]): string[] {
  if (defaultArgs.includes("--mode")) {
    return [...defaultArgs];
  }
  return [...defaultArgs, "--mode", "json"];
}

async function listArtifactPaths(root: string): Promise<string[]> {
  return (await listFiles(root)).map((file) => file.path);
}

async function listSessionFiles(root: string): Promise<string[]> {
  return (await listFiles(root))
    .map((file) => path.join(root, file.path))
    .filter((file) => file.endsWith(".jsonl"));
}

function mediaTypeFor(filePath: string): string {
  if (filePath.endsWith(".json")) {
    return "application/vnd.agentrl.artifact+json";
  }
  if (filePath.endsWith(".log") || filePath.endsWith(".txt")) {
    return "text/plain";
  }
  if (filePath.endsWith(".html")) {
    return "text/html";
  }
  if (filePath.endsWith(".png")) {
    return "image/png";
  }
  return "application/octet-stream";
}
