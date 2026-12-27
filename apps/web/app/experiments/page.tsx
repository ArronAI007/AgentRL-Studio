import Link from "next/link";
import {
  EmptyPanel,
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import { queryValue, studioOverview } from "@/lib/studio-server";

export const dynamic = "force-dynamic";

export default async function ExperimentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const overview = await studioOverview(queryValue(query.projectId));

  return (
    <StudioPage projectId={overview.projectId}>
      <PageHeader
        index="03"
        label="Training workspace"
        title="Experiments"
        description="Rollouts, evaluation runs and training jobs grouped under versioned experiment records."
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={overview.projectId}
        path="/experiments"
      />
      <section className="mx-auto max-w-[1480px] px-5 py-8 md:px-8">
        {overview.experiments.length ? (
          <div className="grid gap-px border border-line bg-line md:grid-cols-2">
            {overview.experiments.map((experiment) => {
              const rollouts = overview.rollouts.filter(
                (rollout) => rollout.experimentId === experiment.id,
              ).length;
              const trainingRuns = overview.trainingRuns.filter(
                (trainingRun) => trainingRun.experimentId === experiment.id,
              ).length;
              return (
                <article key={experiment.id} className="bg-paper p-6 md:p-8">
                  <p className="font-mono text-[10px] text-muted">{experiment.id}</p>
                  <h2 className="mt-3 text-3xl font-bold tracking-[-0.045em]">
                    {experiment.name}
                  </h2>
                  <p className="mt-3 min-h-12 max-w-xl text-sm leading-6 text-muted">
                    {experiment.description}
                  </p>
                  <dl className="mt-7 grid grid-cols-2 border-y border-line py-4 text-xs">
                    <div>
                      <dt className="text-muted">Rollouts</dt>
                      <dd className="mt-1 text-2xl font-bold">{rollouts}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Training runs</dt>
                      <dd className="mt-1 text-2xl font-bold">{trainingRuns}</dd>
                    </div>
                  </dl>
                  <div className="mt-5 flex items-center justify-between">
                    <time className="text-[10px] text-muted">
                      {new Date(experiment.createdAt).toLocaleDateString()}
                    </time>
                    <Link
                      href={`/experiments/${encodeURIComponent(experiment.id)}?projectId=${encodeURIComponent(experiment.projectId)}`}
                      className="text-sm font-bold underline underline-offset-4"
                    >
                      Open experiment
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyPanel
            title="No experiments in this project"
            description="Create an experiment through the Control API to group rollouts and training runs."
          />
        )}
      </section>
    </StudioPage>
  );
}
