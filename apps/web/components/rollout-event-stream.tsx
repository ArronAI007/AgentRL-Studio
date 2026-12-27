"use client";

import { useEffect, useState } from "react";
import { rolloutEventTypes } from "@/lib/rollout-events";
import type { RolloutEvent } from "@/lib/types";

export function RolloutEventStream({ rolloutId }: { rolloutId: string }) {
  const [events, setEvents] = useState<RolloutEvent[]>([]);
  const [connection, setConnection] = useState<"connecting" | "live" | "retrying">(
    "connecting",
  );

  useEffect(() => {
    const source = new EventSource(
      `/api/rollouts/${encodeURIComponent(rolloutId)}/events`,
    );
    source.onopen = () => setConnection("live");
    source.onerror = () => setConnection("retrying");
    const onEvent = (message: MessageEvent<string>) => {
      try {
        const event = JSON.parse(message.data) as RolloutEvent;
        setEvents((current) =>
          current.some((item) => item.sequence === event.sequence)
            ? current
            : [...current, event],
        );
      } catch {
        setConnection("retrying");
      }
    };
    for (const type of rolloutEventTypes) {
      source.addEventListener(type, onEvent as EventListener);
    }
    return () => source.close();
  }, [rolloutId]);

  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Event stream
        </p>
        <p className="text-xs font-bold">
          {connection === "live"
            ? "Live"
            : connection === "retrying"
              ? "Reconnecting"
              : "Connecting"}
        </p>
      </div>
      {events.length ? (
        <ol className="mt-4 space-y-3">
          {events.slice(-12).map((event) => (
            <li
              key={event.sequence}
              className="border-l-2 border-swiss-red pl-3"
            >
              <p className="font-mono text-[11px] font-bold">{event.type}</p>
              <time className="mt-1 block text-[10px] text-muted">
                {String(event.sequence).padStart(3, "0")} ·{" "}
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
  );
}
