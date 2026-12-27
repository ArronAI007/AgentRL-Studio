import Link from "next/link";
import {
  EmptyPanel,
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import { queryValue, studioOverview } from "@/lib/studio-server";

export const dynamic = "force-dynamic";

export default async function RolloutsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const overview = await studioOverview(queryValue(query.projectId));

  return (
    <StudioPage projectId={overview.projectId}>
      <PageHeader
        index="04"
        label="Execution evidence"
        title="Trajectories"
        description="Rollout records with episode digests, final state and replayable event history."
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={overview.projectId}
        path="/rollouts"
      />
      <section className="mx-auto max-w-[1480px] px-5 py-8 md:px-8">
        {overview.rollouts.length ? (
          <div className="border border-line bg-paper">
            <div className="hidden grid-cols-12 gap-4 border-b border-ink px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] md:grid">
              <span className="col-span-4">Rollout</span>
              <span className="col-span-2">Status</span>
              <span className="col-span-2">Reward</span>
              <span className="col-span-3">Integrity</span>
              <span className="col-span-1">Open</span>
            </div>
            {overview.rollouts.map((rollout) => (
              <article
                key={rollout.id}
                className="grid grid-cols-12 items-center gap-4 border-b border-line px-5 py-5 last:border-b-0"
              >
                <div className="col-span-12 md:col-span-4">
                  <p className="font-bold">{rollout.task.id}</p>
                  <p className="mt-1 break-all font-mono text-[10px] text-muted">
                    {rollout.id}
                  </p>
                </div>
                <div className="col-span-4 md:col-span-2">
                  <p className="text-[10px] uppercase text-muted md:hidden">
                    Status
                  </p>
                  <p className="mt-1 text-xs font-bold uppercase">
                    {rollout.status}
                  </p>
                </div>
                <div className="col-span-4 md:col-span-2">
                  <p className="text-[10px] uppercase text-muted md:hidden">
                    Reward
                  </p>
                  <p className="mt-1 text-xl font-bold">
                    {rollout.reward === undefined
                      ? "—"
                      : rollout.reward.toFixed(3)}
                  </p>
                </div>
                <div className="col-span-4 md:col-span-3">
                  <p className="text-[10px] uppercase text-muted md:hidden">
                    Integrity
                  </p>
                  <p className="mt-1 text-xs font-bold">
                    {rollout.integrityStatus ?? "Unknown"}
                  </p>
                </div>
                <div className="col-span-12 md:col-span-1">
                  <Link
                    href={`/rollouts/${encodeURIComponent(rollout.id)}?projectId=${encodeURIComponent(rollout.projectId)}`}
                    className="text-xs font-bold underline underline-offset-4"
                  >
                    Inspect
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyPanel
            title="No rollouts in this project"
            description="Start a rollout from the overview after registering a task, experiment and model endpoint."
          />
        )}
      </section>
    </StudioPage>
  );
}
