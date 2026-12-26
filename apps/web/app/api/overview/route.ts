import { controlApi, proxyError } from "@/lib/server-api";
import type { Overview } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const responses = await Promise.all([
    controlApi("/v1/tasks"),
    controlApi("/v1/experiments"),
    controlApi("/v1/models"),
    controlApi("/v1/rollouts"),
  ]);
  for (const response of responses) {
    if (!response.ok) {
      return proxyError(response, await response.text());
    }
  }

  const [tasks, experiments, models, rollouts] = await Promise.all(
    responses.map((response) => response.json()),
  );
  const overview: Overview = {
    tasks: tasks.tasks,
    experiments: experiments.experiments,
    models: models.models,
    rollouts: rollouts.rollouts,
  };
  return Response.json(overview);
}

