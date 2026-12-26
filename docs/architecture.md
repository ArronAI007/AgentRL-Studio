# Architecture decisions

## Control and training boundary

The Control API owns all task, rollout, artifact and experiment state. Workers
receive signed-scoped internal HTTP leases and never open the Control DB.
Control Worker may access PostgreSQL because it belongs to the control plane and
publishes transactional outbox rows into pg-boss.

## Standard trajectory

`agentrl.episode/v1` records calls, actions, observations, reward, cost, timing,
evidence references and final-state digest. Pi JSONL and future Codex/Claude
event streams are adapters into this schema. Raw harness output is retained as
an artifact and is never treated as portable training data.

## Reward policy

The MVP computes reward only from deterministic commands or state checks.
Model-as-judge output may be stored as a signal in a later phase, but cannot be
the sole reward for a rollout.

Before finalization, Verifier Worker checks protected test files against
Environment hashes and rejects symlinks and Python module shadowing. The
Control API re-applies the project integrity policy, so a missing or failed
report forces reward to zero.

## Sandbox policy

Each Pi rollout copies a symlink-free environment into a fresh run directory,
then starts a disposable Docker container with:

- only that run directory mounted;
- a read-only root filesystem and writable `/tmp`;
- all Linux capabilities dropped and `no-new-privileges`;
- explicitly configured network mode;
- no Docker socket and no internal worker credentials.

The trusted Pi Worker owns the Docker socket. The harness child never receives
it.

Managed Kubernetes and Slurm workers run local sandbox mode inside the pod or
allocation and claim runtime-specific rollout queues. Project execution policy
controls runtime selection, sandbox network and the active-rollout quota.

## Adapter isolation

Each RL backend must run in its own virtual environment or container. The
platform shares `Episode`, `RewardVector`, `DatasetVersion`, and experiment
objects, not framework Python objects. Backend-specific configuration remains
native and is validated by that backend.
