import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { HarborImportInput } from "@agentrl/sdk";

const execFileAsync = promisify(execFile);

export interface DiscoveredHarborEnvironment {
  id: string;
  version: string;
  digest: string;
  projectId: string;
  provider: "harbor";
  source: string;
  spec: HarborImportInput["spec"];
  createdBy: string;
}

export interface DiscoverHarborOptions {
  path: string;
  projectId: string;
  version: string;
  createdBy: string;
  environmentId?: string;
  source?: string;
  pythonExecutable: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export async function discoverHarborEnvironment(
  options: DiscoverHarborOptions,
): Promise<DiscoveredHarborEnvironment> {
  const localPython = path.resolve(options.cwd, "python");
  const pythonPath = [localPython, options.env.PYTHONPATH]
    .filter((value): value is string => Boolean(value))
    .join(path.delimiter);
  const args = [
    "-m",
    "agentrl.cli",
    "import-harbor",
    options.path,
    "--project-id",
    options.projectId,
    "--version",
    options.version,
    "--created-by",
    options.createdBy,
    "--source",
    options.source ?? defaultSource(options.path, options.cwd),
  ];
  if (options.environmentId) {
    args.push("--id", options.environmentId);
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
    throw new Error("Harbor adapter did not return a JSON object");
  }
  return parsed as DiscoveredHarborEnvironment;
}

export function deriveHarborResourceIds(
  taskId: string,
  version: string,
  overrides: {
    environmentId?: string;
    verifierId?: string;
  } = {},
): { environmentId: string; verifierId: string } {
  const slug = resourceSlug(`${taskId}_${version}`);
  return {
    environmentId: overrides.environmentId ?? `env_${slug}`,
    verifierId: overrides.verifierId ?? `ver_${slug}`,
  };
}

export function resourceSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function defaultSource(inputPath: string, cwd: string): string {
  const relative = path.relative(cwd, path.resolve(cwd, inputPath));
  return relative.startsWith("..") || path.isAbsolute(relative)
    ? path.resolve(cwd, inputPath)
    : relative.split(path.sep).join("/");
}

