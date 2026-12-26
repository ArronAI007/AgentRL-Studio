#!/usr/bin/env node
import path from "node:path";
import { AgentRLApiError, AgentRLClient } from "@agentrl/sdk";
import { discoverNemoGymEnvironment } from "./nemo-gym.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const projectId = "prj_local";
const experimentId = "exp_harbor_smoke";
const datasetId = "ds_harbor_smoke_v1";
const baselineTrainingRunId = "trn_harbor_smoke_v1";
const rllmTrainingRunId = "trn_harbor_rllm_unavailable_v1";
const modelEndpointId =
  process.env.AGENTRL_SMOKE_MODEL_ENDPOINT ?? "mdl_local_openai_v1";
const apiUrl = process.env.AGENTRL_API_URL ?? "http://localhost:4000";
const token = requiredEnv("AGENTRL_API_TOKEN");
const client = new AgentRLClient({ baseUrl: apiUrl, token });

await waitForUrl(`${apiUrl.replace(/\/$/, "")}/health`, "Control API");
const adapters = await client.listAdapters();
const adapterIds = new Set(
  adapters.map((adapter) => String(adapter.id ?? "")),
);
for (const expected of [
  "agent-lightning",
  "rllm",
  "verl",
  "skyrl",
  "areal",
  "harbor",
  "nemo-gym",
]) {
  if (!adapterIds.has(expected)) {
    throw new Error(`Adapter capability matrix is missing ${expected}`);
  }
}

const environment = await ensureNemoGymEnvironment();
const dataset = await client.getDataset(datasetId);
let rllmTraining = await client
  .getTrainingRun(rllmTrainingRunId)
  .catch(async (error: unknown) => {
    if (!(error instanceof AgentRLApiError) || error.status !== 404) {
      throw error;
    }
    return client.createTrainingRun({
      id: rllmTrainingRunId,
      projectId,
      experimentId,
      datasetVersionId: dataset.id,
      baseModelEndpointId: modelEndpointId,
      trainedModelEndpointId: modelEndpointId,
      backend: {
        id: "rllm",
        version: "0.3.0.pre",
        config: {
          workflowClass: "agentrl.integrations.agent_lightning:AgentRLSingleTurnAgent",
        },
      },
      hyperparameters: { epochs: 1 },
      createdBy: "stage3-smoke",
    });
  });
rllmTraining = await waitFor(
  () => client.getTrainingRun(rllmTrainingRunId),
  (value) => ["succeeded", "failed", "cancelled"].includes(value.status),
  "rLLM fail-closed TrainingRun",
);
if (
  rllmTraining.status !== "failed" ||
  !rllmTraining.message?.includes("bridge is not configured")
) {
  throw new Error(
    `rLLM adapter did not fail closed without its isolated bridge: ${JSON.stringify(rllmTraining)}`,
  );
}

const comparison = await client.compareFrameworks(experimentId, [
  baselineTrainingRunId,
  rllmTrainingRunId,
]);
const entries = (comparison.entries ?? []) as Array<{
  trainingRun: { id: string; backend: { id: string } };
  comparable: boolean;
  rank: number | null;
  comparableMetrics: { meanReward: number; passRate: number } | null;
}>;
const baseline = entries.find(
  (entry) => entry.trainingRun.id === baselineTrainingRunId,
);
const unavailable = entries.find(
  (entry) => entry.trainingRun.id === rllmTrainingRunId,
);
if (
  !baseline?.comparable ||
  baseline.rank !== 1 ||
  baseline.comparableMetrics?.meanReward !== 1 ||
  !unavailable ||
  unavailable.comparable ||
  unavailable.rank !== null
) {
  throw new Error(`Cross-framework comparison is invalid: ${JSON.stringify(comparison)}`);
}

process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      adapterCount: adapters.length,
      environmentId: environment.id,
      rllmTrainingRun: {
        id: rllmTraining.id,
        status: rllmTraining.status,
        message: rllmTraining.message,
      },
      comparison,
    },
    null,
    2,
  )}\n`,
);

async function ensureNemoGymEnvironment() {
  const environmentId = "env_nemo_gym_calculator_0_1_0";
  const existing = await client.listEnvironments(projectId);
  const found = existing.find((item) => item.id === environmentId);
  if (found) {
    return found;
  }
  const discovered = await discoverNemoGymEnvironment({
    path: "examples/nemo-gym/calculator",
    projectId,
    createdBy: "stage3-smoke",
    pythonExecutable: process.env.AGENTRL_PYTHON ?? "python3",
    cwd: repoRoot,
    env: process.env,
    source: "examples/nemo-gym/calculator",
  });
  return client.createEnvironment({
    id: discovered.id,
    projectId: discovered.projectId,
    version: discovered.version,
    provider: discovered.provider,
    source: discovered.source,
    spec: discovered.spec,
    createdBy: discovered.createdBy,
  });
}

async function waitFor<T>(
  load: () => Promise<T>,
  done: (value: T) => boolean,
  label: string,
): Promise<T> {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const value = await load();
    if (done(value)) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${label} did not reach a terminal state`);
}

async function waitForUrl(url: string, label: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Dependency is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${label} did not become healthy at ${url}`);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}
