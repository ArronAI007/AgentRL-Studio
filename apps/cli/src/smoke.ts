#!/usr/bin/env node
import path from "node:path";
import { AgentRLClient, AgentRLApiError } from "@agentrl/sdk";
import type { Episode } from "@agentrl/domain";
import { discoverHarborEnvironment, deriveHarborResourceIds } from "./harbor.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const taskId = "tsk_harbor_calculator_v1";
const projectId = "prj_local";
const version = "1.0.0";
const createdBy = process.env.AGENTRL_ACTOR ?? "smoke-test";
const apiUrl = process.env.AGENTRL_API_URL ?? "http://localhost:4000";
const token = requiredEnv("AGENTRL_API_TOKEN");
const modelEndpointId =
  process.env.AGENTRL_SMOKE_MODEL_ENDPOINT ?? "mdl_local_openai_v1";
const experimentId = "exp_harbor_smoke";
const timeoutMs = Number(process.env.AGENTRL_SMOKE_TIMEOUT_MS ?? 900_000);

const client = new AgentRLClient({ baseUrl: apiUrl, token });
await waitForHealth(apiUrl, 120_000);

let task = await client.getTask(taskId).catch((error: unknown) => {
  if (error instanceof AgentRLApiError && error.status === 404) {
    return null;
  }
  throw error;
});
if (!task) {
  const environment = await discoverHarborEnvironment({
    path: "examples/harbor-tasks/fix-calculator",
    projectId,
    version,
    createdBy,
    pythonExecutable: process.env.AGENTRL_PYTHON ?? "python3",
    cwd: repoRoot,
    env: process.env,
  });
  const ids = deriveHarborResourceIds(taskId, version);
  const imported = await client.importHarbor({
    projectId,
    environmentId: ids.environmentId,
    harnessVersionId: "har_pi_local_v1",
    verifierId: ids.verifierId,
    version,
    createdBy,
    source: environment.source,
    spec: environment.spec,
  });
  task = imported.task;
}

const experiments = await client.listExperiments(projectId);
if (!experiments.some((experiment) => experiment.id === experimentId)) {
  await client.createExperiment({
    id: experimentId,
    projectId,
    name: "Harbor smoke experiment",
    description: "Created by the stage-one acceptance runner.",
    createdBy,
  });
}

const created = await client.createRollout({
  projectId,
  experimentId,
  taskVersionId: task.id,
  harnessVersionId: task.defaultHarness.id,
  modelEndpointId,
  verifierVersionId: task.verifier.id,
  input: {},
});
const deadline = Date.now() + timeoutMs;
let rollout = created;
while (
  rollout.status === "queued" ||
  rollout.status === "running" ||
  rollout.status === "verifying"
) {
  if (Date.now() >= deadline) {
    throw new Error(
      `Rollout ${rollout.id} did not finish within ${timeoutMs}ms`,
    );
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  rollout = await client.getRollout(created.id);
}

if (rollout.status !== "succeeded" || rollout.reward !== 1) {
  throw new Error(
    `Smoke rollout failed: status=${rollout.status}, reward=${String(
      rollout.reward,
    )}, code=${rollout.failureCode ?? "none"}, message=${
      rollout.failureMessage ?? "none"
    }`,
  );
}
if (!rollout.episodeDigest) {
  throw new Error("Smoke rollout has no finalized episode digest");
}
const episode = JSON.parse(
  new TextDecoder().decode(
    await client.downloadArtifact(rollout.episodeDigest),
  ),
) as Episode;
if (
  episode.schemaVersion !== "agentrl.episode/v1" ||
  episode.rolloutId !== rollout.id ||
  !episode.reward?.passed ||
  episode.reward.scalar !== 1
) {
  throw new Error("Finalized episode is missing the deterministic reward");
}

process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      taskId: task.id,
      rolloutId: rollout.id,
      status: rollout.status,
      reward: rollout.reward,
      episodeDigest: rollout.episodeDigest,
      actions: episode.actions.length,
      observations: episode.observations.length,
    },
    null,
    2,
  )}\n`,
);

async function waitForHealth(baseUrl: string, maximumMs: number): Promise<void> {
  const deadline = Date.now() + maximumMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl.replace(/\/$/, "")}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Control API is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Control API did not become healthy at ${apiUrl}`);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

