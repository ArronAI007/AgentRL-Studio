import Link from "next/link";
import { RolloutEventStream } from "@/components/rollout-event-stream";
import {
  PageHeader,
  ProjectLinks,
  StudioPage,
} from "@/components/studio-page";
import {
  studioApi,
  studioArtifactText,
  studioOverview,
  studioSession,
} from "@/lib/studio-server";
import type { Rollout } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function RolloutDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const token = await studioSession();
  const rollout = await studioApi<Rollout>(
    token,
    `/v1/rollouts/${encodeURIComponent(id)}`,
  );
  const overview = await studioOverview(rollout.projectId);
  const trajectory = await studioArtifactText(token, rollout.episodeDigest);

  return (
    <StudioPage projectId={rollout.projectId}>
      <PageHeader
        index="04"
        label="Rollout evidence"
        title={rollout.task.id}
        description={`${rollout.status} rollout in ${rollout.experimentId} with ${rollout.integrityStatus ?? "unknown"} reward integrity.`}
      />
      <ProjectLinks
        projects={overview.projects}
        projectId={rollout.projectId}
        path="/rollouts"
      />
      <section className="mx-auto grid max-w-[1480px] grid-cols-12 border-x border-line bg-paper">
        <div className="col-span-12 border-b border-line p-5 md:col-span-8 md:border-b-0 md:border-r md:p-8">
          <div className="grid grid-cols-12 gap-px border border-line bg-line">
            <Metric label="Reward" value={rollout.reward ?? "—"} />
            <Metric
              label="Attempt"
              value={rollout.attempt}
            />
            <Metric
              label="Integrity"
              value={rollout.integrityStatus ?? "Unknown"}
            />
          </div>
          <dl className="mt-6 grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2">
            <Definition label="Rollout ID" value={rollout.id} />
            <Definition label="Experiment" value={rollout.experimentId} />
            <Definition label="Task" value={rollout.task.id} />
            <Definition label="Model" value={rollout.modelEndpoint.id} />
            <Definition label="Verifier" value={rollout.verifier.id} />
            <Definition
              label="Episode digest"
              value={rollout.episodeDigest ?? "Not produced"}
            />
            <Definition
              label="Raw session"
              value={rollout.rawSessionArtifactDigest ?? "Not produced"}
            />
            <Definition
              label="Final state"
              value={rollout.finalStateDigest ?? "Not produced"}
            />
            <Definition
              label="Reward digest"
              value={rollout.rewardDigest ?? "Not verified"}
            />
          </dl>
          <div className="mt-6">
            <div className="flex items-end justify-between border-b border-ink pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                  Standard trajectory
                </p>
                <h2 className="mt-1 text-2xl font-bold tracking-[-0.04em]">
                  Final episode
                </h2>
              </div>
              {trajectory?.truncated ? (
                <p className="text-[10px] font-bold text-muted">
                  Preview truncated at 30,000 characters
                </p>
              ) : null}
            </div>
            {trajectory ? (
              <pre className="max-h-[720px] overflow-auto border-x border-b border-line bg-neutral p-4 font-mono text-[10px] leading-5">
                {trajectory.content}
              </pre>
            ) : (
              <p className="mt-4 border-l-2 border-line pl-4 text-sm text-muted">
                No finalized episode artifact is available for this rollout.
              </p>
            )}
          </div>
          {rollout.failureMessage ? (
            <div className="mt-6 border-l-2 border-swiss-red bg-neutral p-4">
              <p className="text-xs font-bold text-swiss-red">Failure</p>
              <p className="mt-2 text-sm leading-6">{rollout.failureMessage}</p>
            </div>
          ) : null}
        </div>
        <aside className="col-span-12 p-5 md:col-span-4 md:p-8">
          <RolloutEventStream rolloutId={rollout.id} />
          <div className="mt-8 grid gap-px border border-line bg-line">
            <Link
              href={`/tasks/${encodeURIComponent(rollout.task.id)}?projectId=${encodeURIComponent(rollout.projectId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Open task
            </Link>
            <Link
              href={`/experiments/${encodeURIComponent(rollout.experimentId)}?projectId=${encodeURIComponent(rollout.projectId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Open experiment
            </Link>
            <Link
              href={`/compare?projectId=${encodeURIComponent(rollout.projectId)}&experimentId=${encodeURIComponent(rollout.experimentId)}`}
              className="bg-paper p-4 text-sm font-bold hover:bg-neutral"
            >
              Compare training frameworks
            </Link>
          </div>
        </aside>
      </section>
    </StudioPage>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="col-span-12 bg-paper p-4 sm:col-span-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
        {label}
      </p>
      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  );
}

function Definition({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-paper p-4">
      <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
        {label}
      </dt>
      <dd className="mt-2 break-all font-mono text-[11px] leading-5">{value}</dd>
    </div>
  );
}
