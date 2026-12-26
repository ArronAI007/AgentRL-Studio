import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface PreparedWorkspace {
  root: string;
  workdir: string;
  artifactsDir: string;
  cleanup(): Promise<void>;
}

export async function prepareWorkspace(
  environmentsRoot: string,
  source: string,
  environmentSpec: Record<string, unknown>,
  runRoot: string,
): Promise<PreparedWorkspace> {
  const root = path.resolve(environmentsRoot);
  const sourceDir = path.resolve(root, source);
  assertInside(root, sourceDir, "environment source");
  const realRoot = await realpath(root);
  const realSource = await realpath(sourceDir);
  assertInside(realRoot, realSource, "environment source");

  await mkdir(runRoot, { recursive: true });
  const directory = await mkdtemp(path.join(runRoot, "agentrl-pi-"));
  await copyDirectory(realSource, directory);

  const configuredWorkspace =
    typeof environmentSpec.workspace === "string"
      ? environmentSpec.workspace
      : "workspace";
  const workdir = path.resolve(directory, configuredWorkspace);
  assertInside(directory, workdir, "environment workspace");
  await mkdir(workdir, { recursive: true });
  assertInside(await realpath(directory), await realpath(workdir), "workspace");

  const artifactsDir = path.join(directory, ".agentrl", "artifacts");
  await mkdir(artifactsDir, { recursive: true });

  return {
    root: directory,
    workdir,
    artifactsDir,
    async cleanup() {
      await rm(directory, { recursive: true, force: true });
    },
  };
}

async function copyDirectory(source: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Environment contains unsupported symlink: ${entry.name}`);
    }
    if (entry.isDirectory()) {
      await copyDirectory(from, to);
      continue;
    }
    if (entry.isFile()) {
      await copyFile(from, to);
      continue;
    }
    throw new Error(`Environment contains unsupported entry: ${entry.name}`);
  }
}

export async function listFiles(
  root: string,
): Promise<Array<{ path: string; bytes: Uint8Array }>> {
  const files: Array<{ path: string; bytes: Uint8Array }> = [];
  await visit(root, root, files);
  return files;
}

export async function archiveDirectory(
  directory: string,
  target: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn("tar", ["-czf", target, "-C", directory, "."], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    if (!child.stderr) {
      reject(new Error("tar stderr pipe was not created"));
      return;
    }
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`tar exited with ${code}: ${stderr}`));
      }
    });
  });
}

export async function readDirectorySummary(
  root: string,
): Promise<Array<{ path: string; bytes: Uint8Array }>> {
  return listFiles(root);
}

async function visit(
  root: string,
  current: string,
  output: Array<{ path: string; bytes: Uint8Array }>,
): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== ".git") {
        await visit(root, absolute, output);
      }
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const bytes = await readFile(absolute);
    output.push({
      path: path.relative(root, absolute).split(path.sep).join("/"),
      bytes,
    });
  }
}

function assertInside(root: string, target: string, label: string): void {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes configured root`);
  }
}
