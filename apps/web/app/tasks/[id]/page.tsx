import Link from "next/link";
import {
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import { queryValue, studioApi, studioOverview, studioSession } from "@/lib/studio-server";
import type { TaskSpec } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const token = await studioSession();
  const task = await studioApi<TaskSpec>(
    token,
    `/v1/tasks/${encodeURIComponent(id)}`,
  );
  const overview = await studioOverview(task.projectId);
  const projectId =
    overview.projectId ?? queryValue(query.projectId) ?? null;

  return (
    <StudioPage projectId={projectId}>
      <PageHeader
        index="02"
        label="Task detail"
        title={task.name}
        description={task.description}
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={projectId}
        path="/tasks"
      />
      <section className="mx-auto grid max-w-[1480px] grid-cols-12 border-x border-line bg-paper">
        <div className="col-span-12 border-b border-line p-5 md:col-span-7 md:border-b-0 md:border-r md:p-8">
          <dl className="grid grid-cols-1 gap-px border border-line sm:grid-cols-2">
            <Detail label="Task ID" value={task.id} />
            <Detail label="Version" value={task.version} />
            <Detail label="Project" value={task.projectId} />
            <Detail label="Digest" value={task.digest} />
            <Detail label="Environment" value={task.environment.id} />
            <Detail label="Harness" value={task.defaultHarness.id} />
            <Detail label="Verifier" value={task.verifier.id} />
          </dl>
          <pre className="mt-6 overflow-x-auto border border-line bg-neutral p-4 font-mono text-[11px] leading-5">
            {JSON.stringify(task.metadata, null, 2)}
          </pre>
        </div>
        <aside className="col-span-12 p-5 md:col-span-5 md:p-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Next views
          </p>
          <div className="mt-5 grid gap-px border border-line">
            <Link
              href={`/experiments?projectId=${encodeURIComponent(task.projectId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Experiments in this project
            </Link>
            <Link
              href={`/rollouts?projectId=${encodeURIComponent(task.projectId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Rollouts and trajectories
            </Link>
            <Link
              href={`/?projectId=${encodeURIComponent(task.projectId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Back to overview
            </Link>
          </div>
        </aside>
      </section>
    </StudioPage>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-paper p-4">
      <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
        {label}
      </dt>
      <dd className="mt-2 break-all font-mono text-[11px] leading-5">{value}</dd>
    </div>
  );
}
