# Stage 2: Agent Lightning

## Implemented foundation

- Dataset export from finalized, reward-bearing `Episode` artifacts
- Content-addressed JSONL dataset artifacts with rollout provenance
- `TrainingRun` recipe, lease, progress, metrics and result artifact
- Agent Lightning 1.0.4 Gateway, Local Controller and independent Training Worker services
- Official `AgentLightningSyncClient` and schema usage
- Model registration, Rollout queuing, Local Controller execution and event collection
- Gateway credentials are injected through `AGL_KEY`, never persisted in `TrainingRun.recipe`
- `EvaluationRun` before/after batches with immutable Rollout membership
- Experiment comparison with mean reward and pass-rate deltas

The CPU `agent-lightning` profile is an integration and rollout-capture profile.
It does not claim to update model weights.

## GPU training boundary

Native policy optimization runs through Agent Lightning's
`agentlightning.verl.entrypoint.run_ppo`, which requires the `verl`/Ray/vLLM CUDA
stack. It must run in the separate backend image/container rather than in the
Control Plane or a shared Python environment.

```text
PostgreSQL/DatasetVersion
    -> TrainingRun API lease
    -> Independent Training Worker
    -> Agent Lightning Gateway / Controller / Proxy
    -> verl + vLLM GPU trainer
    -> metrics/result artifact + trained ModelEndpoint
    -> EvaluationRun before/after
```
