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

  const requestedProjectId = new URL(request.url).searchParams.get("projectId");
  const projectsResponse = await controlApi(token, "/v1/projects");
  if (!projectsResponse.ok) {
    return proxyError(projectsResponse, await projectsResponse.text());
  }
  const { projects } = (await projectsResponse.json()) as {
    projects: Overview["projects"];
  };
  const projectId = requestedProjectId ?? projects[0]?.id ?? null;
  if (requestedProjectId && !projects.some((project) => project.id === projectId)) {
    return Response.json(
      {
        error: {
          code: "project_not_found",
          message: `Project not found: ${requestedProjectId}`,
        },
      },
      { status: 404 },
    );
  }
  if (!projectId) {
    return Response.json({
      projectId: null,
      projects,
      tasks: [],
      experiments: [],
      models: [],
      rollouts: [],
    } satisfies Overview);
  }

  const query = `?projectId=${encodeURIComponent(projectId)}`;
  const responses = await Promise.all([
    controlApi(token, `/v1/tasks${query}`),
    controlApi(token, `/v1/experiments${query}`),
    controlApi(token, `/v1/models${query}`),
    controlApi(token, `/v1/rollouts${query}`),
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
    projectId,
    projects,
    tasks: tasks.tasks,
    experiments: experiments.experiments,
    models: models.models,
    rollouts: rollouts.rollouts,
  };
  return Response.json(overview);
}
