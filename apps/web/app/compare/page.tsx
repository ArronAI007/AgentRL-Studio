import Link from "next/link";
import { notFound } from "next/navigation";
import {
  EmptyPanel,
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import {
  queryValue,
  studioApi,
  studioOverview,
  studioSession,
} from "@/lib/studio-server";
import type { FrameworkComparison } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const overview = await studioOverview(queryValue(query.projectId));
  const requestedExperimentId = queryValue(query.experimentId);
  const experiment =
    overview.experiments.find((item) => item.id === requestedExperimentId) ??
    (requestedExperimentId ? undefined : overview.experiments[0]);
  if (requestedExperimentId && !experiment) {
    notFound();
  }

  let comparison: FrameworkComparison | null = null;
  if (experiment) {
    const token = await studioSession();
    comparison = await studioApi<FrameworkComparison>(
      token,
      `/v1/experiments/${encodeURIComponent(experiment.id)}/frameworks`,
    );
  }

  return (
    <StudioPage projectId={overview.projectId}>
      <PageHeader
        index="05"
        label="Cross-framework evaluation"
        title="Compare"
        description="Comparable evaluation metrics, ranking and deltas for training frameworks in one experiment."
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={overview.projectId}
        path="/compare"
      />
      <section className="mx-auto grid max-w-[1480px] grid-cols-12 border-x border-line bg-paper">
        <aside className="col-span-12 border-b border-line p-5 md:col-span-3 md:border-b-0 md:border-r md:p-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Experiment
          </p>
          <div className="mt-4 grid gap-px border border-line bg-line">
            {overview.experiments.map((item) => (
              <Link
                key={item.id}
                href={`/compare?projectId=${encodeURIComponent(item.projectId)}&experimentId=${encodeURIComponent(item.id)}`}
                className={`p-4 ${
                  item.id === experiment?.id
                    ? "bg-swiss-red font-bold text-white"
                    : "bg-paper hover:bg-neutral"
                }`}
              >
                <span className="block text-sm">{item.name}</span>
                <span
                  className={`mt-1 block font-mono text-[10px] ${
                    item.id === experiment?.id ? "text-white/70" : "text-muted"
                  }`}
                >
                  {item.id}
                </span>
              </Link>
            ))}
          </div>
        </aside>
        <div className="col-span-12 p-5 md:col-span-9 md:p-8">
          {!experiment ? (
            <EmptyPanel
              title="No experiment selected"
              description="Create an experiment and attach training runs before comparing frameworks."
            />
          ) : comparison?.entries.length ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-5">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                    Framework comparison
                  </p>
                  <h2 className="mt-2 text-4xl font-bold tracking-[-0.045em]">
                    {experiment.name}
                  </h2>
                </div>
                <p className="text-xs text-muted">
                  {comparison.commonTaskVersionIds.length} common task
                  {comparison.commonTaskVersionIds.length === 1 ? "" : "s"}
                </p>
              </div>
              <div className="mt-6 overflow-x-auto border border-line">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-ink text-[10px] uppercase tracking-[0.14em]">
                      <th className="px-4 py-3">Rank</th>
                      <th className="px-4 py-3">Backend</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Mean reward</th>
                      <th className="px-4 py-3">Pass rate</th>
                      <th className="px-4 py-3">Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.entries.map((entry) => (
                      <tr
                        key={entry.trainingRun.id}
                        className="border-b border-line last:border-b-0"
                      >
                        <td className="px-4 py-5 text-2xl font-bold">
                          {entry.rank ?? "—"}
                        </td>
                        <td className="min-w-56 px-4 py-5">
                          <p className="font-bold">{entry.trainingRun.backend.id}</p>
                          <p className="mt-1 font-mono text-[10px] text-muted">
                            {entry.trainingRun.id}
                          </p>
                        </td>
                        <td className="px-4 py-5 text-xs font-bold uppercase">
                          {entry.trainingRun.status}
                        </td>
                        <td className="px-4 py-5 text-xl font-bold">
                          {entry.comparableMetrics
                            ? entry.comparableMetrics.meanReward.toFixed(3)
                            : "—"}
                        </td>
                        <td className="px-4 py-5">
                          {entry.comparableMetrics
                            ? `${(entry.comparableMetrics.passRate * 100).toFixed(1)}%`
                            : "Not comparable"}
                        </td>
                        <td className="px-4 py-5 font-mono text-xs">
                          {entry.delta.meanReward === null
                            ? "—"
                            : entry.delta.meanReward.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyPanel
              title="No comparable training runs"
              description="Run training and evaluate the same task set before this comparison can rank frameworks."
            />
          )}
        </div>
      </section>
    </StudioPage>
  );
}
