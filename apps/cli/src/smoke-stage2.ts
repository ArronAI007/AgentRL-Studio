#!/usr/bin/env node
import path from "node:path";
import {
  AgentRLClient,
  AgentRLApiError,
  type CreateTrainingRunInput,
} from "@agentrl/sdk";
import { discoverHarborEnvironment, deriveHarborResourceIds } from "./harbor.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const projectId = "prj_local";
const experimentId = "exp_harbor_smoke";
const taskId = "tsk_harbor_calculator_v1";
const modelEndpointId =
  process.env.AGENTRL_SMOKE_MODEL_ENDPOINT ?? "mdl_local_openai_v1";
const agreeServerUrl =
  process.env.AGENTRL_SMOKE_AGL_SERVER ?? "http://agent-lightning:8080";
const agreeUpstream =
  process.env.AGENTRL_SMOKE_AGL_UPSTREAM ??
  "http://host.docker.internal:8000/v1";
const agreeModel = process.env.AGL_MODEL_NAME ?? "qwen2.5-coder";
const apiUrl = process.env.AGENTRL_API_URL ?? "http://localhost:4000";
const token = requiredEnv("AGENTRL_API_TOKEN");
const createdBy = process.env.AGENTRL_ACTOR ?? "stage2-smoke";
const datasetId = "ds_harbor_smoke_v1";
const trainingRunId = "trn_harbor_smoke_v1";
const beforeEvaluationId = "eval_harbor_before_v1";
const afterEvaluationId = "eval_harbor_after_v1";
const client = new AgentRLClient({ baseUrl: apiUrl, token });

await waitForUrl(`${apiUrl.replace(/\/$/, "")}/health`, "Control API");
await waitForUrl(
  `${(process.env.AGENTRL_AGENT_LIGHTNING_URL ?? "http://localhost:8080").replace(/\/$/, "")}/healthz`,
  "Agent Lightning",
);

await ensureHarborTask();
const dataset = await client.getDataset(datasetId).catch(async (error: unknown) => {
  if (!(error instanceof AgentRLApiError) || error.status !== 404) {
    throw error;
  }
  return client.exportDataset({
    id: datasetId,
    version: "1.0.0",
    projectId,
    experimentId,
    format: "jsonl",
    metadata: { purpose: "stage-two-smoke" },
    createdBy,
  });
});

const backendConfig: CreateTrainingRunInput["backend"]["config"] = {
  serverUrl: agreeServerUrl,
  modelName: agreeModel,
  upstreamEndpoint: agreeUpstream,
  agentClass:
    "agentrl.integrations.agent_lightning:AgentRLSingleTurnAgent",
  stateDirectory: `/tmp/agentrl-agent-lightning/${trainingRunId}`,
  maxExamples: 1,
  defaultReward: 1,
  pollIntervalSeconds: 0.25,
  timeoutSeconds: 120,
};

let training = await client.getTrainingRun(trainingRunId).catch(async (error: unknown) => {
  if (!(error instanceof AgentRLApiError) || error.status !== 404) {
    throw error;
  }
  return client.createTrainingRun({
    id: trainingRunId,
    projectId,
    experimentId,
    datasetVersionId: dataset.id,
    baseModelEndpointId: modelEndpointId,
    trainedModelEndpointId: modelEndpointId,
    backend: {
      id: "agent-lightning",
      version: "1.0.4",
      config: backendConfig,
    },
    hyperparameters: { maxExamples: 1 },
    createdBy,
  });
});
training = await waitFor(
  () => client.getTrainingRun(trainingRunId),
  (value) => ["succeeded", "failed", "cancelled"].includes(value.status),
  "TrainingRun",
);
if (
  training.status !== "succeeded" ||
  (training.metrics.model_calls ?? 0) < 1 ||
  (training.metrics.mean_reward ?? 0) !== 1 ||
  training.trainedModelEndpointId !== modelEndpointId
) {
  throw new Error(
    `Agent Lightning training bridge failed: ${JSON.stringify(training)}`,
  );
}

await ensureEvaluation(beforeEvaluationId, "before");
await ensureEvaluation(afterEvaluationId, "after");
const before = await waitFor(
  () => client.getEvaluationRun(beforeEvaluationId),
  (value) => ["succeeded", "failed", "cancelled"].includes(value.status),
  "before evaluation",
);
const after = await waitFor(
  () => client.getEvaluationRun(afterEvaluationId),
  (value) => ["succeeded", "failed", "cancelled"].includes(value.status),
  "after evaluation",
);
if (before.status !== "succeeded" || after.status !== "succeeded") {
  throw new Error(
    `Evaluation comparison failed: before=${before.status}, after=${after.status}`,
  );
}
const comparison = await client.compareExperiment(
  experimentId,
  trainingRunId,
);
process.stdout.write(
  `${JSON.stringify(
    {
      ok: true,
      datasetId: dataset.id,
      trainingRunId,
      trainingMetrics: training.metrics,
      before,
      after,
      comparison,
    },
    null,
    2,
  )}\n`,
);

async function ensureHarborTask(): Promise<void> {
  const existing = await client.getTask(taskId).catch((error: unknown) => {
    if (error instanceof AgentRLApiError && error.status === 404) {
      return null;
    }
    throw error;
  });
  if (existing) {
    return;
  }
  const environment = await discoverHarborEnvironment({
    path: "examples/harbor-tasks/fix-calculator",
    projectId,
    version: "1.0.0",
    createdBy,
    pythonExecutable: process.env.AGENTRL_PYTHON ?? "python3",
    cwd: repoRoot,
    env: process.env,
  });
  const ids = deriveHarborResourceIds(taskId, "1.0.0");
  await client.importHarbor({
    projectId,
    environmentId: ids.environmentId,
    harnessVersionId: "har_pi_local_v1",
    verifierId: ids.verifierId,
    version: "1.0.0",
    createdBy,
    source: environment.source,
    spec: environment.spec,
  });
}

async function ensureEvaluation(
  id: string,
  stage: "before" | "after",
): Promise<void> {
  const existing = await client.getEvaluationRun(id).catch((error: unknown) => {
    if (error instanceof AgentRLApiError && error.status === 404) {
      return null;
    }
    throw error;
  });
  if (existing) {
    return;
  }
  await client.createEvaluationRun({
    id,
    projectId,
    experimentId,
    trainingRunId,
    stage,
    modelEndpointId,
    taskVersionIds: [taskId],
    input: {},
    createdBy,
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
