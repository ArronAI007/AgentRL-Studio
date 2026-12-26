import type { HarnessCommand } from "@agentrl/harness-worker";
import path from "node:path";

export interface SandboxOptions {
  mode: "local" | "docker";
  image?: string;
  network?: string;
  localRunRoot: string;
  hostRunRoot?: string;
}

export interface SandboxedCommand {
  command: HarnessCommand;
}

export function sandboxForExecutionPolicy(
  sandbox: SandboxOptions,
  workerRuntime: "docker" | "kubernetes" | "slurm",
  policy: {
    runtime: "docker" | "kubernetes" | "slurm";
    sandboxNetwork: "none" | "bridge";
  },
): SandboxOptions {
  if (policy.runtime !== workerRuntime) {
    throw new Error(
      `Pi worker runtime ${workerRuntime} cannot execute policy runtime ${policy.runtime}`,
    );
  }
  if (workerRuntime !== "docker") {
    if (sandbox.mode !== "local") {
      throw new Error(
        `${workerRuntime} workers must use local sandbox mode inside their managed allocation`,
      );
    }
    return sandbox;
  }
  return {
    ...sandbox,
    network: policy.sandboxNetwork,
  };
}

export function buildSandboxedCommand(input: {
  sandbox: SandboxOptions;
  workspaceRoot: string;
  workdir: string;
  artifactsDir: string;
  executable: string;
  args: string[];
  environment: Record<string, string>;
  timeoutMs: number;
}): SandboxedCommand {
  if (input.sandbox.mode === "local") {
    return {
      command: {
        executable: input.executable,
        args: input.args,
        cwd: input.workdir,
        env: sanitizedProcessEnvironment(input.environment),
        timeoutMs: input.timeoutMs,
      },
    };
  }

  if (!input.sandbox.image || !input.sandbox.hostRunRoot) {
    throw new Error(
      "Docker sandbox requires AGENTRL_SANDBOX_IMAGE and AGENTRL_SANDBOX_HOST_ROOT",
    );
  }

  const relativeRun = path.relative(input.sandbox.localRunRoot, input.workspaceRoot);
  if (relativeRun.startsWith("..") || path.isAbsolute(relativeRun)) {
    throw new Error("Workspace is outside the configured sandbox run root");
  }
  const hostWorkspace = path.join(input.sandbox.hostRunRoot, relativeRun);
  const containerWorkspace = "/workspace";
  const containerWorkdir = path.posix.join(
    containerWorkspace,
    path.relative(input.workspaceRoot, input.workdir).split(path.sep).join("/"),
  );
  const containerArtifacts = path.posix.join(
    containerWorkspace,
    path.relative(input.workspaceRoot, input.artifactsDir).split(path.sep).join("/"),
  );
  const mappedEnvironment = mapWorkspaceEnvironment(
    input.environment,
    input.workspaceRoot,
    containerWorkspace,
  );
  const containerEnvironment: Record<string, string> = {
    ...mappedEnvironment,
    HOME: "/tmp",
    AGENTRL_WORKDIR: containerWorkdir,
    AGENTRL_ARTIFACTS_DIR: containerArtifacts,
  };
  const args = [
    "run",
    "--rm",
    "--init",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=256m",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--network",
    input.sandbox.network ?? "bridge",
    "--add-host",
    "host.docker.internal:host-gateway",
    "--mount",
    `type=bind,source=${hostWorkspace},target=${containerWorkspace}`,
    "--workdir",
    containerWorkdir,
  ];
  for (const key of Object.keys(containerEnvironment).sort()) {
    args.push("--env", key);
  }
  args.push(
    input.sandbox.image,
    input.executable,
    ...input.args,
  );

  return {
    command: {
      executable: "docker",
      args,
      cwd: input.workspaceRoot,
      env: sanitizedProcessEnvironment(containerEnvironment),
      timeoutMs: input.timeoutMs,
    },
  };
}

function mapWorkspaceEnvironment(
  environment: Record<string, string>,
  workspaceRoot: string,
  containerWorkspace: string,
): Record<string, string> {
  const result = { ...environment };
  for (const key of [
    "PI_CODING_AGENT_DIR",
    "PI_CODING_AGENT_SESSION_DIR",
  ]) {
    const value = environment[key];
    if (!value) {
      continue;
    }
    const relative = path.relative(workspaceRoot, value);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`${key} is outside the workspace root`);
    }
    result[key] = path.posix.join(
      containerWorkspace,
      relative.split(path.sep).join("/"),
    );
  }
  return result;
}

function sanitizedProcessEnvironment(
  values: Record<string, string>,
): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "LANG",
    "LC_ALL",
    "TZ",
    "NO_COLOR",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
  ] as const;
  const result: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
  };
  for (const key of allowed) {
    const value = values[key] ?? process.env[key];
    if (value) {
      result[key] = value;
    }
  }
  return { ...result, ...values };
}
