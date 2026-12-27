import {
  controlApi,
  proxyError,
  sessionToken,
  unauthorized,
} from "@/lib/server-api";
import type { Overview } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const token = sessionToken(request);
  if (!token) {
    return unauthorized();
  }
  const responses = await Promise.all([
    controlApi(token, "/v1/tasks"),
    controlApi(token, "/v1/experiments"),
    controlApi(token, "/v1/models"),
    controlApi(token, "/v1/rollouts"),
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
