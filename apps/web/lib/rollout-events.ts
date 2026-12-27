export const rolloutEventTypes = [
  "rollout.queued",
  "rollout.running",
  "rollout.verifying",
  "rollout.succeeded",
  "rollout.failed",
  "rollout.cancelled",
  "rollout.retry_scheduled",
] as const;
