import {
  controlApi,
  proxyError,
} from "@/lib/server-api";
import type { Overview } from "@/lib/types";

export type OverviewResult =
  | { ok: true; overview: Overview }
  | { ok: false; response: Response };

export async function loadOverview(
  token: string,
  requestedProjectId: string | null,
): Promise<OverviewResult> {
  const projectsResponse = await controlApi(token, "/v1/projects");
  if (!projectsResponse.ok) {
    return {
      ok: false,
      response: proxyError(projectsResponse, await projectsResponse.text()),
    };
  }
  const { projects } = (await projectsResponse.json()) as {
    projects: Overview["projects"];
  };
  const projectId = requestedProjectId ?? projects[0]?.id ?? null;
  if (
    requestedProjectId &&
    !projects.some((project) => project.id === projectId)
  ) {
    return {
      ok: false,
      response: Response.json(
        {
          error: {
            code: "project_not_found",
            message: `Project not found: ${requestedProjectId}`,
          },
        },
        { status: 404 },
      ),
    };
  }
  if (!projectId) {
    return {
      ok: true,
      overview: {
        projectId: null,
        projects,
        tasks: [],
        experiments: [],
        models: [],
        rollouts: [],
        trainingRuns: [],
      },
    };
  }

  const query = `?projectId=${encodeURIComponent(projectId)}`;
  const responses = await Promise.all([
    controlApi(token, `/v1/tasks${query}`),
    controlApi(token, `/v1/experiments${query}`),
    controlApi(token, `/v1/models${query}`),
    controlApi(token, `/v1/rollouts${query}`),
    controlApi(token, `/v1/training-runs${query}`),
  ]);
  for (const response of responses) {
    if (!response.ok) {
      return {
        ok: false,
        response: proxyError(response, await response.text()),
      };
    }
  }

  const [tasks, experiments, models, rollouts, trainingRuns] =
    await Promise.all(responses.map((response) => response.json()));
  return {
    ok: true,
    overview: {
      projectId,
      projects,
      tasks: tasks.tasks,
      experiments: experiments.experiments,
      models: models.models,
      rollouts: rollouts.rollouts,
      trainingRuns: trainingRuns.trainingRuns,
    },
  };
}
