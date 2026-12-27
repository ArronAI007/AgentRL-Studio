"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StudioNavigation } from "@/components/studio-navigation";
import { rolloutEventTypes } from "@/lib/rollout-events";
import type {
  Overview,
  Rollout,
  RolloutEvent,
  RolloutStatus,
} from "@/lib/types";

const statusLabel: Record<RolloutStatus, string> = {
  queued: "Queued",
  running: "Running",
  verifying: "Verifying",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
};

export default function HomePage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [events, setEvents] = useState<RolloutEvent[]>([]);
  const [modelId, setModelId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [token, setToken] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [stale, setStale] = useState(false);
  const selectedProjectRef = useRef<string | null>(null);

  const refresh = useCallback(async (projectId = selectedProjectId) => {
    const activeProjectId =
      projectId ??
      selectedProjectRef.current ??
      (typeof window === "undefined"
        ? null
        : new URLSearchParams(window.location.search).get("projectId"));
    if (
      activeProjectId &&
      selectedProjectRef.current &&
      activeProjectId !== selectedProjectRef.current
    ) {
      return;
    }
    const query = activeProjectId
      ? `?projectId=${encodeURIComponent(activeProjectId)}`
      : "";
    const response = await fetch(`/api/overview${query}`, { cache: "no-store" });
    if (response.status === 401) {
      setAuthenticated(false);
      setOverview(null);
      setSelectedId(null);
      setEvents([]);
      selectedProjectRef.current = null;
      setStale(false);
      setLastUpdatedAt(null);
      return;
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      throw new Error(body?.error?.message ?? `Request failed: ${response.status}`);
    }
    const next = (await response.json()) as Overview;
    if (
      activeProjectId &&
      selectedProjectRef.current &&
      activeProjectId !== selectedProjectRef.current
    ) {
      return;
    }
    setAuthenticated(true);
    setOverview(next);
    selectedProjectRef.current = next.projectId;
    setSelectedProjectId(next.projectId);
    setError(null);
    setStale(false);
    setLastUpdatedAt(new Date());
    setSelectedId((current) => {
      if (current && next.rollouts.some((rollout) => rollout.id === current)) {
        return current;
      }
      return next.rollouts[0]?.id ?? null;
    });
    setModelId((current) => {
      if (current && next.models.some((model) => model.id === current)) {
        return current;
      }
      return next.models[0]?.id ?? "";
    });
  }, [selectedProjectId]);

  const reportRefreshError = useCallback((caught: unknown) => {
    setStale(true);
    setError(caught instanceof Error ? caught.message : String(caught));
  }, []);

  useEffect(() => {
    if (authenticated === false) {
      return;
    }
    void refresh().catch(reportRefreshError);
    const timer = window.setInterval(() => {
      void refresh().catch(reportRefreshError);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [authenticated, refresh, reportRefreshError]);

  const selected = useMemo(
    () => overview?.rollouts.find((rollout) => rollout.id === selectedId) ?? null,
    [overview, selectedId],
  );
  const projectId = overview?.projectId;
  const activeTask = projectId
    ? overview?.tasks.find((task) => task.projectId === projectId)
    : undefined;
  const activeExperiment = projectId
    ? overview?.experiments.find((experiment) => experiment.projectId === projectId)
    : undefined;
  const models = projectId
    ? (overview?.models.filter((model) => model.projectId === projectId) ?? [])
    : [];

  useEffect(() => {
    setEvents([]);
    if (authenticated !== true || !selectedId) {
      return;
    }
    const source = new EventSource(
      `/api/rollouts/${encodeURIComponent(selectedId)}/events`,
    );
    const onEvent = (message: MessageEvent<string>) => {
      const parsed = JSON.parse(message.data) as RolloutEvent;
      setEvents((current) =>
        current.some((event) => event.sequence === parsed.sequence)
          ? current
          : [...current, parsed],
      );
      void refresh().catch(reportRefreshError);
    };
    for (const type of rolloutEventTypes) {
      source.addEventListener(type, onEvent as EventListener);
    }
    return () => source.close();
  }, [authenticated, refresh, reportRefreshError, selectedId]);

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthenticating(true);
    setAuthError(null);
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? `Sign in failed: ${response.status}`);
      }
      setToken("");
      await refresh();
    } catch (caught) {
      setAuthError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setAuthenticating(false);
    }
  }

  function selectProject(projectId: string) {
    if (projectId === selectedProjectId) {
      return;
    }
    selectedProjectRef.current = projectId;
    setSelectedProjectId(projectId);
    setSelectedId(null);
    setModelId("");
    setEvents([]);
    setError(null);
    setStale(false);
    setLastUpdatedAt(null);
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", projectId);
    window.history.replaceState(null, "", url);
  }

  async function createRollout() {
    if (!overview?.projectId || !modelId) {
      return;
    }
    const task = overview.tasks.find(
      (item) => item.projectId === overview.projectId,
    );
    const experiment = overview.experiments.find(
      (item) => item.projectId === overview.projectId,
    );
    const model = overview.models.find(
      (item) => item.id === modelId && item.projectId === overview.projectId,
    );
    if (!task || !experiment || !model) {
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/rollouts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: task.projectId,
          experimentId: experiment.id,
          taskVersionId: task.id,
          harnessVersionId: task.defaultHarness.id,
          modelEndpointId: model.id,
          verifierVersionId: task.verifier.id,
          input: {},
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(
          body?.error?.message ?? `Rollout creation failed: ${response.status}`,
        );
      }
      const rollout = (await response.json()) as Rollout;
      setSelectedId(rollout.id);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSubmitting(false);
    }
  }

  const rollouts = overview?.rollouts ?? [];
  const scored = rollouts.filter((rollout) => rollout.reward !== undefined);
  const averageReward =
    scored.length > 0
      ? scored.reduce((sum, rollout) => sum + (rollout.reward ?? 0), 0) /
        scored.length
      : null;
  const selectedIndex = selected
    ? rollouts.findIndex((rollout) => rollout.id === selected.id) + 1
    : 0;

  if (authenticated !== true) {
    return (
      <main className="min-h-screen border-t-[6px] border-swiss-red bg-neutral text-ink">
        <div className="mx-auto grid min-h-screen max-w-[980px] grid-cols-12 px-5 md:px-8">
          <section className="col-span-12 self-center border-x border-line bg-paper">
            <div className="grid grid-cols-12 gap-px">
              <div className="col-span-12 border-b border-line p-6 md:col-span-7 md:border-b-0 md:border-r md:p-10">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">
                  Control plane
                </p>
                <h1 className="mt-4 text-5xl font-bold leading-[0.9] tracking-[-0.055em] md:text-7xl">
                  AgentRL
                  <br />
                  Studio
                </h1>
                <p className="mt-6 max-w-md text-lg leading-tight">
                  Sign in with the API token issued for your role and project.
                </p>
              </div>
              <div className="col-span-12 p-6 md:col-span-5 md:p-10">
                {authenticated === null ? (
                  <p className="text-sm font-bold">Checking session…</p>
                ) : (
                  <form onSubmit={(event) => void signIn(event)}>
                    <label
                      htmlFor="api-token"
                      className="block text-[11px] font-bold uppercase tracking-[0.16em] text-muted"
                    >
                      API token
                    </label>
                    <input
                      id="api-token"
                      type="password"
                      value={token}
                      onChange={(event) => setToken(event.target.value)}
                      autoComplete="off"
                      required
                      className="mt-2 w-full border border-ink bg-paper px-3 py-3 font-mono text-sm"
                    />
                    <p className="mt-3 text-xs leading-5 text-muted">
                      The token is stored in an HttpOnly browser session.
                    </p>
                    {authError ? (
                      <p
                        role="alert"
                        className="mt-4 text-sm font-bold text-swiss-red"
                      >
                        {authError}
                      </p>
                    ) : null}
                    <button
                      type="submit"
                      disabled={authenticating}
                      className="mt-5 w-full bg-swiss-red px-4 py-3 text-left text-sm font-bold text-white disabled:bg-line"
                    >
                      {authenticating ? "Signing in…" : "Sign in"}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen border-t-[6px] border-swiss-red bg-neutral text-ink">
      <StudioNavigation projectId={selectedProjectId} />
      <header className="grid-surface border-b border-line bg-paper">
        <div className="mx-auto grid max-w-[1480px] grid-cols-12 gap-px px-5 py-6 md:px-8">
          <div className="col-span-12 md:col-span-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">
              Control plane
            </p>
            <h1 className="mt-3 text-[clamp(2.2rem,5vw,4.8rem)] font-bold leading-[0.88] tracking-[-0.055em]">
              AgentRL
              <br />
              Studio
            </h1>
          </div>
          <div className="col-span-12 mt-8 border-l-2 border-swiss-red pl-4 md:col-span-5 md:mt-0">
            <p className="max-w-xl text-[clamp(1rem,1.8vw,1.45rem)] leading-tight">
              Versioned task rollouts, standard trajectories, deterministic
              rewards and training provenance in one ledger.
            </p>
            <label
              htmlFor="project"
              className="mt-6 block text-[10px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Project
            </label>
            <select
              id="project"
              value={selectedProjectId ?? ""}
              onChange={(event) => selectProject(event.target.value)}
              disabled={!overview?.projects.length}
              className="mt-2 min-w-64 border border-ink bg-paper px-3 py-2 text-sm"
            >
              {overview?.projects.length ? (
                overview.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))
              ) : (
                <option value="">No project available</option>
              )}
            </select>
            <p className="mt-2 text-[10px] text-muted">
              {lastUpdatedAt
                ? `Updated ${lastUpdatedAt.toLocaleTimeString()}`
                : "Waiting for first update"}
            </p>
          </div>
          <div className="col-span-12 mt-8 grid grid-cols-3 gap-4 md:col-span-3 md:mt-0">
            <Metric label="Tasks" value={overview?.tasks.length ?? 0} />
            <Metric label="Rollouts" value={rollouts.length} />
            <Metric
              label="Mean reward"
              value={averageReward === null ? "—" : averageReward.toFixed(2)}
            />
          </div>
        </div>
      </header>

      {stale ? (
        <div
          role="alert"
          className="border-b border-swiss-red bg-paper px-5 py-3 text-sm font-bold text-swiss-red md:px-8"
        >
          Control API connection interrupted.{" "}
          {lastUpdatedAt
            ? `Showing data from ${lastUpdatedAt.toLocaleString()}.`
            : "No fresh data has been received."}{" "}
          Retrying every two seconds.
          {error ? ` ${error}` : ""}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="border-b border-swiss-red bg-paper px-5 py-3 text-sm font-bold text-swiss-red md:px-8"
        >
          {error}
        </div>
      ) : null}

      <section className="mx-auto grid max-w-[1480px] grid-cols-12 border-x border-line bg-paper">
        <aside className="col-span-12 border-b border-line p-5 md:col-span-3 md:border-b-0 md:border-r md:p-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Active task
          </p>
          {activeTask ? (
            <>
              <h2 className="mt-3 text-2xl font-bold tracking-[-0.035em]">
                {activeTask.name}
              </h2>
              <p className="mt-3 text-sm leading-5 text-muted">
                {activeTask.description}
              </p>
              <dl className="mt-6 border-t border-line pt-4 text-xs">
                <Definition label="Task" value={activeTask.id} />
                <Definition
                  label="Experiment"
                  value={activeExperiment?.id ?? "None registered"}
                />
                <Definition label="Verifier" value={activeTask.verifier.id} />
              </dl>
              <label
                htmlFor="model"
                className="mt-8 block text-[11px] font-bold uppercase tracking-[0.16em] text-muted"
              >
                Model endpoint
              </label>
              <select
                id="model"
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
                className="mt-2 w-full border border-ink bg-paper px-3 py-2 text-sm"
                disabled={!models.length}
              >
                {models.length ? (
                  models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.model} · {model.provider}
                    </option>
                  ))
                ) : (
                  <option value="">No model endpoint</option>
                )}
              </select>
              <button
                type="button"
                onClick={() => void createRollout()}
                disabled={
                  submitting ||
                  !activeTask ||
                  !activeExperiment ||
                  !modelId
                }
                className="mt-3 w-full bg-swiss-red px-4 py-3 text-left text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
              >
                {submitting ? "Submitting rollout…" : "Run rollout"}
              </button>
            </>
          ) : (
            <EmptyState
              title="No task registered"
              detail="Register a TaskSpec through the Control API before starting a rollout."
            />
          )}
        </aside>

        <div className="col-span-12 md:col-span-6">
          <div className="flex items-end justify-between border-b border-line px-5 py-5 md:px-8">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                Rollout ledger
              </p>
              <h2 className="mt-1 text-3xl font-bold tracking-[-0.045em]">
                Execution records
              </h2>
            </div>
            <p className="text-right text-xs text-muted">
              {rollouts.length} records
              <br />
              newest first
            </p>
          </div>

          {rollouts.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-ink text-[10px] uppercase tracking-[0.14em]">
                    <th className="w-16 px-3 py-3 font-bold md:px-5">No.</th>
                    <th className="px-3 py-3 font-bold">Rollout</th>
                    <th className="px-3 py-3 font-bold">Model</th>
                    <th className="px-3 py-3 font-bold">Status</th>
                    <th className="px-3 py-3 text-right font-bold">Reward</th>
                  </tr>
                </thead>
                <tbody>
                  {rollouts.map((rollout, index) => (
                    <tr
                      key={rollout.id}
                      tabIndex={0}
                      onClick={() => setSelectedId(rollout.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          setSelectedId(rollout.id);
                        }
                      }}
                      className={`row-enter cursor-pointer border-b border-line ${
                        selected?.id === rollout.id
                          ? "bg-neutral"
                          : "bg-paper hover:bg-neutral"
                      }`}
                    >
                      <td className="px-3 py-4 align-top text-lg font-bold md:px-5">
                        {String(rollouts.length - index).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-4 align-top">
                        <span className="block font-bold">
                          {rollout.task.id}
                        </span>
                        <span className="mt-1 block font-mono text-[11px] text-muted">
                          {rollout.id}
                        </span>
                      </td>
                      <td className="px-3 py-4 align-top text-xs">
                        {rollout.modelEndpoint.id}
                      </td>
                      <td className="px-3 py-4 align-top">
                        <span
                          className={`status-rule text-xs font-bold uppercase ${
                            rollout.status === "failed"
                              ? "text-swiss-red"
                              : rollout.status === "succeeded"
                                ? "text-ink"
                                : "text-muted"
                          }`}
                        >
                          {statusLabel[rollout.status]}
                        </span>
                      </td>
                      <td className="px-3 py-4 text-right align-top font-bold">
                        {rollout.reward === undefined
                          ? "—"
                          : rollout.reward.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-16 md:px-8">
              <EmptyState
                title="No rollouts yet"
                detail="Start the seeded calculator rollout to populate the ledger."
              />
            </div>
          )}
        </div>

        <aside className="col-span-12 border-t border-line bg-neutral md:col-span-3 md:border-l md:border-t-0">
          <div className="sticky top-0">
            <div className="flex items-start justify-between border-b border-line p-5 md:p-8">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                  Evidence rail
                </p>
                <h2 className="mt-1 text-2xl font-bold tracking-[-0.04em]">
                  Provenance
                </h2>
              </div>
              <span
                aria-label={
                  selectedIndex ? `Rollout record ${selectedIndex}` : "No rollout selected"
                }
                className="text-[3.6rem] font-bold leading-none tracking-[-0.08em] text-line"
              >
                {selectedIndex ? String(selectedIndex).padStart(2, "0") : "—"}
              </span>
            </div>

            {selected ? (
              <>
                <dl className="space-y-4 border-b border-line p-5 text-xs md:p-8">
                  <Definition label="Rollout ID" value={selected.id} />
                  <Definition
                    label="Episode"
                    value={selected.episodeDigest ?? "Not produced"}
                    wrap
                  />
                  <Definition
                    label="Final state"
                    value={selected.finalStateDigest ?? "Not produced"}
                    wrap
                  />
                  <Definition
                    label="Reward digest"
                    value={selected.rewardDigest ?? "Not verified"}
                    wrap
                  />
                  {selected.failureMessage ? (
                    <div>
                      <dt className="font-bold text-swiss-red">Failure</dt>
                      <dd className="mt-1 leading-5 text-muted">
                        {selected.failureMessage}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <div className="p-5 md:p-8">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                    Event stream
                  </p>
                  {events.length ? (
                    <ol className="mt-4 space-y-3">
                      {events.slice(-8).map((event) => (
                        <li
                          key={event.sequence}
                          className="border-l-2 border-swiss-red pl-3"
                        >
                          <p className="font-mono text-[11px] font-bold">
                            {event.type}
                          </p>
                          <time className="mt-1 block text-[10px] text-muted">
                            {new Date(event.createdAt).toLocaleTimeString()}
                          </time>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-3 text-xs leading-5 text-muted">
                      Events appear when this rollout advances.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="p-5 md:p-8">
                <EmptyState
                  title="Nothing selected"
                  detail="Select a rollout to inspect its immutable references."
                />
              </div>
            )}
          </div>
        </aside>
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="border-t border-ink pt-2">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold tracking-[-0.04em]">{value}</p>
    </div>
  );
}

function Definition({
  label,
  value,
  wrap = false,
}: {
  label: string;
  value: string;
  wrap?: boolean;
}) {
  return (
    <div>
      <dt className="font-bold uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd
        className={`mt-1 font-mono text-[11px] leading-4 ${
          wrap ? "break-all" : "truncate"
        }`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mt-4 border-l-2 border-line pl-4">
      <p className="font-bold">{title}</p>
      <p className="mt-1 text-sm leading-5 text-muted">{detail}</p>
    </div>
  );
}
