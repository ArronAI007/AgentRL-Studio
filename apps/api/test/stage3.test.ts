import { describe, expect, it } from "vitest";
import type { Database } from "../src/db/client.js";
import type { Stage2Service } from "../src/stage2.js";
import {
  Stage3Service,
  summarizeFrameworkComparisons,
} from "../src/stage3.js";

describe("Stage3Service", () => {
  it("publishes the built-in backend capability matrix", () => {
    const service = new Stage3Service(
      null as unknown as Database,
      null as unknown as Stage2Service,
    );
    const adapters = service.listAdapters();

    expect(adapters.map((adapter) => adapter.id)).toEqual([
      "agent-lightning",
      "rllm",
      "verl",
      "skyrl",
      "areal",
      "harbor",
      "nemo-gym",
    ]);
    expect(adapters.find((adapter) => adapter.id === "rllm")).toMatchObject({
      kind: "trainer",
      runtime: "isolated-bridge",
      requiresGpu: true,
      available: false,
    });
  });

  it("compares backends only on their common evaluation tasks", () => {
    const baseRun = trainingRun("agent-lightning", "succeeded");
    const otherRun = trainingRun("rllm", "succeeded");
    const failedRun = trainingRun("verl", "failed");
    const evaluations = [
      evaluationRun("eval_agent", baseRun.id, "after", 0.5, 0.5, "2026-01-03"),
      evaluationRun("eval_rllm", otherRun.id, "after", 1, 1, "2026-01-02"),
      evaluationRun("eval_verl", failedRun.id, "after", 0, 0, "2026-01-01"),
    ];
    const results = summarizeFrameworkComparisons(
      "experiment",
      [baseRun, otherRun, failedRun],
      evaluations,
      [
        rollout("eval_agent", "task_a", 0),
        rollout("eval_agent", "task_b", 1),
        rollout("eval_rllm", "task_a", 1),
        rollout("eval_rllm", "task_c", 1),
        rollout("eval_verl", "task_a", 0),
      ],
    );
    const entries = results.entries as Array<{
      trainingRun: { id: string };
      comparable: boolean;
      rank: number | null;
      comparableMetrics: { meanReward: number } | null;
    }>;

    expect(results.commonTaskVersionIds).toEqual(["task_a"]);
    expect(entries.find((entry) => entry.trainingRun.id === baseRun.id)).toMatchObject({
      comparable: true,
      rank: 2,
      comparableMetrics: { meanReward: 0 },
    });
    expect(entries.find((entry) => entry.trainingRun.id === otherRun.id)).toMatchObject({
      comparable: true,
      rank: 1,
      comparableMetrics: { meanReward: 1 },
    });
    expect(entries.find((entry) => entry.trainingRun.id === failedRun.id)).toMatchObject({
      comparable: false,
      rank: null,
    });
  });
});

function trainingRun(
  backendId: string,
  status: "succeeded" | "failed",
) {
  return {
    id: `trn_${backendId.replace("-", "_")}`,
    projectId: "project",
    experimentId: "experiment",
    backend: {
      id: backendId,
      version: "1.0.0",
      digest: `sha256:${"1".repeat(64)}` as const,
    },
    datasetVersionId: "dataset",
    baseModelEndpointId: "model",
    status,
    attempt: 1,
    recipe: {},
    metrics: {},
    progress: 1,
    createdBy: "operator",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function evaluationRun(
  id: string,
  trainingRunId: string,
  stage: "before" | "after",
  meanReward: number,
  passRate: number,
  date: string,
) {
  return {
    id,
    projectId: "project",
    experimentId: "experiment",
    trainingRunId,
    stage,
    modelEndpointId: "model",
    status: "succeeded" as const,
    rolloutCount: 1,
    meanReward,
    passRate,
    createdBy: "operator",
    createdAt: `${date}T00:00:00.000Z`,
  };
}

function rollout(evaluationRunId: string, taskVersionId: string, reward: number) {
  return { evaluationRunId, taskVersionId, reward };
}
