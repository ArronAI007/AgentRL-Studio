import {
  BUILT_IN_ADAPTERS,
  type AdapterDescriptor,
} from "@agentrl/adapter-api";
import type { EvaluationRun, TrainingRun } from "@agentrl/domain";
import { contentDigest } from "@agentrl/domain";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "./db/client.js";
import {
  environmentVersions,
  evaluationRuns,
  experiments,
  rollouts,
} from "./db/schema.js";
import { ApiError } from "./errors.js";
import type { Stage2Service } from "./stage2.js";

interface EvaluationRollout {
  evaluationRunId: string | null;
  taskVersionId: string;
  reward: number | null;
}

export interface FrameworkComparisonEntry {
  trainingRun: TrainingRun;
  before: EvaluationRun | null;
  after: EvaluationRun | null;
  delta: {
    meanReward: number | null;
    passRate: number | null;
  };
  comparableMetrics: {
    meanReward: number;
    passRate: number;
    rolloutCount: number;
  } | null;
  comparable: boolean;
  rank: number | null;
}

export class Stage3Service {
  constructor(
    readonly db: Database,
    readonly stage2: Stage2Service,
  ) {}

  listAdapters(): AdapterDescriptor[] {
    return BUILT_IN_ADAPTERS.map((adapter) => ({
      ...adapter,
      capabilities: { ...adapter.capabilities },
    }));
  }

  async listEnvironments(projectId = ""): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(environmentVersions)
      .where(
        projectId ? eq(environmentVersions.projectId, projectId) : undefined,
      )
      .orderBy(desc(environmentVersions.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async compareFrameworks(
    experimentId: string,
    requestedTrainingRunIds: string[] = [],
  ): Promise<Record<string, unknown>> {
    const [experiment] = await this.db
      .select({ id: experiments.id, projectId: experiments.projectId })
      .from(experiments)
      .where(eq(experiments.id, experimentId))
      .limit(1);
    if (!experiment) {
      throw new ApiError(
        404,
        "experiment_not_found",
        `Experiment not found: ${experimentId}`,
      );
    }

    const experimentRuns = (
      await this.stage2.listTrainingRuns(experiment.projectId)
    ).filter((run) => run.experimentId === experimentId);
    const requested = [...new Set(requestedTrainingRunIds)];
    let trainingRuns = experimentRuns;
    if (requested.length > 0) {
      const byId = new Map(experimentRuns.map((run) => [run.id, run]));
      const missing = requested.filter((id) => !byId.has(id));
      if (missing.length > 0) {
        throw new ApiError(
          400,
          "invalid_training_run_selection",
          `Training runs are not in experiment ${experimentId}: ${missing.join(", ")}`,
        );
      }
      trainingRuns = requested.map((id) => byId.get(id)!);
    }
    if (trainingRuns.length === 0) {
      return {
        experimentId,
        trainingRunIds: [],
        commonTaskVersionIds: [],
        taskSetDigest: null,
        entries: [],
      };
    }

    const trainingRunIds = trainingRuns.map((run) => run.id);
    const storedEvaluations = await this.db
      .select()
      .from(evaluationRuns)
      .where(
        and(
          eq(evaluationRuns.experimentId, experimentId),
          inArray(evaluationRuns.trainingRunId, trainingRunIds),
        ),
      )
      .orderBy(desc(evaluationRuns.createdAt));
    const evaluations: EvaluationRun[] = [];
    for (const row of storedEvaluations) {
      evaluations.push(await this.stage2.getEvaluationRun(row.id));
    }

    const afterIds = evaluations
      .filter((run) => run.stage === "after" && run.status === "succeeded")
      .map((run) => run.id);
    const childRollouts =
      afterIds.length === 0
        ? []
        : await this.db
            .select({
              evaluationRunId: rollouts.evaluationRunId,
              taskVersionId: rollouts.taskVersionId,
              reward: rollouts.reward,
            })
            .from(rollouts)
            .where(inArray(rollouts.evaluationRunId, afterIds));

    return summarizeFrameworkComparisons(
      experimentId,
      trainingRuns,
      evaluations,
      childRollouts,
    );
  }
}

export function summarizeFrameworkComparisons(
  experimentId: string,
  trainingRuns: TrainingRun[],
  evaluations: EvaluationRun[],
  childRollouts: EvaluationRollout[],
): Record<string, unknown> {
  const selection = trainingRuns.map((trainingRun) => ({
    trainingRun,
    before: latestEvaluation(evaluations, trainingRun.id, "before"),
    after: latestEvaluation(evaluations, trainingRun.id, "after"),
  }));
  const eligible = selection.filter(
    (item) =>
      item.trainingRun.status === "succeeded" &&
      item.after?.status === "succeeded" &&
      Boolean(item.after),
  );
  const taskSets = eligible.map((item) => {
    const id = item.after!.id;
    return new Set(
      childRollouts
        .filter((rollout) => rollout.evaluationRunId === id)
        .map((rollout) => rollout.taskVersionId),
    );
  });
  const firstTaskSet = taskSets[0];
  const commonTasks = firstTaskSet
    ? [...firstTaskSet]
        .filter((taskId) => taskSets.every((tasks) => tasks.has(taskId)))
        .sort()
    : [];

  const entries: FrameworkComparisonEntry[] = selection.map((item) => {
    const rewards = item.after
      ? childRollouts
          .filter(
            (rollout) =>
              rollout.evaluationRunId === item.after?.id &&
              commonTasks.includes(rollout.taskVersionId) &&
              rollout.reward !== null,
          )
          .map((rollout) => rollout.reward!)
      : [];
    const commonTaskCoverage = new Set(
      childRollouts
        .filter(
          (rollout) =>
            rollout.evaluationRunId === item.after?.id &&
            commonTasks.includes(rollout.taskVersionId) &&
            rollout.reward !== null,
        )
        .map((rollout) => rollout.taskVersionId),
    );
    const comparable =
      item.trainingRun.status === "succeeded" &&
      item.after?.status === "succeeded" &&
      commonTasks.length > 0 &&
      commonTaskCoverage.size === commonTasks.length;
    const comparableMetrics = comparable
      ? {
          meanReward: average(rewards),
          passRate: rewards.filter((reward) => reward > 0).length / rewards.length,
          rolloutCount: rewards.length,
        }
      : null;
    return {
      trainingRun: item.trainingRun,
      before: item.before,
      after: item.after,
      delta: {
        meanReward: delta(item.before?.meanReward, item.after?.meanReward),
        passRate: delta(item.before?.passRate, item.after?.passRate),
      },
      comparableMetrics,
      comparable,
      rank: null,
    };
  });

  const ranked = entries
    .filter(
      (
        entry,
      ): entry is FrameworkComparisonEntry & {
        comparableMetrics: NonNullable<
          FrameworkComparisonEntry["comparableMetrics"]
        >;
      } => entry.comparableMetrics !== null,
    )
    .sort(
      (left, right) =>
        right.comparableMetrics.meanReward -
          left.comparableMetrics.meanReward ||
        right.comparableMetrics.passRate - left.comparableMetrics.passRate,
    );
  let previousKey = "";
  let currentRank = 0;
  ranked.forEach((entry, index) => {
    const key = `${entry.comparableMetrics.meanReward}:${entry.comparableMetrics.passRate}`;
    if (key !== previousKey) {
      currentRank = index + 1;
      previousKey = key;
    }
    entry.rank = currentRank;
  });

  return {
    experimentId,
    trainingRunIds: trainingRuns.map((run) => run.id),
    commonTaskVersionIds: commonTasks,
    taskSetDigest:
      commonTasks.length > 0 ? contentDigest(commonTasks) : null,
    entries,
  };
}

function latestEvaluation(
  evaluations: EvaluationRun[],
  trainingRunId: string,
  stage: EvaluationRun["stage"],
): EvaluationRun | null {
  const candidates = evaluations
    .filter(
      (run) =>
        run.trainingRunId === trainingRunId &&
        run.stage === stage,
    )
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return (
    candidates.find((run) => run.status === "succeeded") ??
    candidates[0] ??
    null
  );
}

function delta(
  before: number | undefined,
  after: number | undefined,
): number | null {
  return before === undefined || after === undefined ? null : after - before;
}

function average(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
