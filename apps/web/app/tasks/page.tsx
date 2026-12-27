import Link from "next/link";
import {
  EmptyPanel,
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import { queryValue, studioOverview } from "@/lib/studio-server";

export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const overview = await studioOverview(queryValue(query.projectId));

  return (
    <StudioPage projectId={overview.projectId}>
      <PageHeader
        index="02"
        label="Task registry"
        title="Tasks"
        description="Versioned environments, harnesses and verifiers available to the selected project."
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={overview.projectId}
        path="/tasks"
      />
      <section className="mx-auto max-w-[1480px] px-5 py-8 md:px-8">
        {overview.tasks.length ? (
          <div className="overflow-x-auto border border-line bg-paper">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-ink text-[10px] uppercase tracking-[0.14em]">
                  <th className="px-5 py-3 font-bold">Task</th>
                  <th className="px-5 py-3 font-bold">Description</th>
                  <th className="px-5 py-3 font-bold">Environment</th>
                  <th className="px-5 py-3 font-bold">Harness</th>
                  <th className="px-5 py-3 font-bold">Verifier</th>
                  <th className="px-5 py-3 font-bold">Open</th>
                </tr>
              </thead>
              <tbody>
                {overview.tasks.map((task) => (
                  <tr key={task.id} className="border-b border-line last:border-b-0">
                    <td className="min-w-60 px-5 py-5 align-top">
                      <p className="font-bold">{task.name}</p>
                      <p className="mt-1 font-mono text-[10px] text-muted">
                        {task.id}
                      </p>
                    </td>
                    <td className="max-w-sm px-5 py-5 align-top text-xs leading-5 text-muted">
                      {task.description}
                    </td>
                    <td className="min-w-56 px-5 py-5 align-top font-mono text-[10px]">
                      {task.environment.id}
                    </td>
                    <td className="min-w-44 px-5 py-5 align-top font-mono text-[10px]">
                      {task.defaultHarness.id}
                    </td>
                    <td className="min-w-56 px-5 py-5 align-top font-mono text-[10px]">
                      {task.verifier.id}
                    </td>
                    <td className="px-5 py-5 align-top">
                      <Link
                        href={`/tasks/${encodeURIComponent(task.id)}?projectId=${encodeURIComponent(task.projectId)}`}
                        className="text-xs font-bold underline underline-offset-4"
                      >
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyPanel
            title="No tasks in this project"
            description="Register or import a TaskSpec through the Control API before starting a rollout."
          />
        )}
      </section>
    </StudioPage>
  );
}
