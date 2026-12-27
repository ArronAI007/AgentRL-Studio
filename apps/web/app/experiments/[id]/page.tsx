import Link from "next/link";
import { notFound } from "next/navigation";
import {
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import { studioApi, studioOverview, studioSession } from "@/lib/studio-server";
import type { Experiment } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ExperimentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const token = await studioSession();
  const { experiments } = await studioApi<{ experiments: Experiment[] }>(
    token,
    "/v1/experiments",
  );
  const experiment = experiments.find((item) => item.id === id);
  if (!experiment) {
    notFound();
  }
  const overview = await studioOverview(experiment.projectId);
  const rollouts = overview.rollouts.filter(
    (rollout) => rollout.experimentId === experiment.id,
  );
  const trainingRuns = overview.trainingRuns.filter(
    (trainingRun) => trainingRun.experimentId === experiment.id,
  );

  return (
    <StudioPage projectId={experiment.projectId}>
      <PageHeader
        index="03"
        label="Experiment detail"
        title={experiment.name}
        description={experiment.description}
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={experiment.projectId}
        path="/experiments"
      />
      <section className="mx-auto grid max-w-[1480px] grid-cols-12 border-x border-line bg-paper">
        <div className="col-span-12 border-b border-line p-5 md:col-span-8 md:border-b-0 md:border-r md:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                Training runs
              </p>
              <p className="mt-1 text-3xl font-bold">{trainingRuns.length}</p>
            </div>
            <Link
              href={`/compare?projectId=${encodeURIComponent(experiment.projectId)}&experimentId=${encodeURIComponent(experiment.id)}`}
              className="bg-swiss-red px-4 py-3 text-sm font-bold text-white"
            >
              Compare frameworks
            </Link>
          </div>
          {trainingRuns.length ? (
            <div className="mt-6 grid gap-px border border-line bg-line">
              {trainingRuns.map((trainingRun) => (
                <article
                  key={trainingRun.id}
                  className="grid grid-cols-12 items-center gap-4 bg-paper p-4 text-sm"
                >
                  <div className="col-span-12 md:col-span-5">
                    <p className="font-bold">{trainingRun.backend.id}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted">
                      {trainingRun.id}
                    </p>
                  </div>
                  <div className="col-span-6 md:col-span-3">
                    <p className="text-[10px] uppercase text-muted">Status</p>
                    <p className="mt-1 font-bold">{trainingRun.status}</p>
                  </div>
                  <div className="col-span-6 md:col-span-4 md:text-right">
                    <p className="text-[10px] uppercase text-muted">Mean reward</p>
                    <p className="mt-1 text-xl font-bold">
                      {trainingRun.metrics.mean_reward ?? "—"}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="mt-6 border-l-2 border-line pl-4 text-sm text-muted">
              No training runs are attached to this experiment.
            </p>
          )}
        </div>
        <aside className="col-span-12 p-5 md:col-span-4 md:p-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Rollout records
          </p>
          <p className="mt-2 text-4xl font-bold tracking-[-0.04em]">
            {rollouts.length}
          </p>
          <div className="mt-6 grid gap-px border border-line bg-line">
            {rollouts.slice(0, 8).map((rollout) => (
              <Link
                key={rollout.id}
                href={`/rollouts/${encodeURIComponent(rollout.id)}?projectId=${encodeURIComponent(experiment.projectId)}`}
                className="bg-paper p-3 hover:bg-neutral"
              >
                <span className="block font-mono text-[10px]">{rollout.id}</span>
                <span className="mt-1 block text-xs font-bold">
                  {rollout.status} · {rollout.reward ?? "—"}
                </span>
              </Link>
            ))}
            {!rollouts.length ? (
              <p className="bg-paper p-4 text-xs text-muted">No rollouts yet.</p>
            ) : null}
          </div>
        </aside>
      </section>
    </StudioPage>
  );
}
