import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DiscoveredNemoGymEnvironment {
  id: string;
  version: string;
  digest: string;
  projectId: string;
  provider: "nemo_gym";
  source: string;
  spec: Record<string, unknown>;
  createdBy: string;
}

export interface DiscoverNemoGymOptions {
  path: string;
  projectId: string;
  createdBy: string;
  pythonExecutable: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  version?: string;
  environmentId?: string;
  source?: string;
}

export async function discoverNemoGymEnvironment(
  options: DiscoverNemoGymOptions,
): Promise<DiscoveredNemoGymEnvironment> {
  const localPython = path.resolve(options.cwd, "python");
  const pythonPath = [localPython, options.env.PYTHONPATH]
    .filter((value): value is string => Boolean(value))
    .join(path.delimiter);
  const args = [
    "-m",
    "agentrl.cli",
    "inspect-nemo-gym",
    options.path,
    "--project-id",
    options.projectId,
    "--created-by",
    options.createdBy,
  ];
  if (options.version) {
    args.push("--version", options.version);
  }
  if (options.environmentId) {
    args.push("--id", options.environmentId);
  }
  if (options.source) {
    args.push("--source", options.source);
  }

  const { stdout } = await execFileAsync(options.pythonExecutable, args, {
    cwd: options.cwd,
    env: {
      ...options.env,
      ...(existsSync(localPython) ? { PYTHONPATH: pythonPath } : {}),
    },
    maxBuffer: 20 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("NeMo Gym adapter did not return a JSON object");
  }
  return parsed as DiscoveredNemoGymEnvironment;
}
