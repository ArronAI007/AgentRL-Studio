# Stage 3: Multi-backend adapters

## Implemented boundaries

- Pinned library-level adapters for rLLM, verl, SkyRL Train and AReaL
- Fail-closed bridge injection for heavy CUDA/Ray frameworks in isolated workers
- Backend capability matrix available through the Control API and CLI
- NeMo Gym `manifest.yaml` import with dataset, reward, requirement and file provenance checks
- Cross-framework comparison over the intersection of evaluated task versions

The default Compose stack includes Agent Lightning. The other trainer adapters
do not claim that a framework is runnable until its pinned package and bridge
are installed in an isolated environment.

## Capability matrix

```text
adapter          version     online offline sft token multi-turn multi-node async
agent-lightning  1.0.4       yes    yes     yes yes   yes        yes        yes
rllm             0.3.0.pre   yes    no      yes yes   yes        yes        yes
verl             0.10.0      yes    no      yes yes   yes        yes        yes
skyrl            0.3.1       yes    no      no  yes   yes        yes        yes
areal            1.0.4       yes    yes     yes yes   yes        yes        yes
```

`agentrl adapters` returns the same matrix, including whether each package is
installed in the current isolated environment.

## Isolated trainer bridge

Each framework adapter accepts a `FrameworkBridge` containing `validate`,
`submit`, `status`, `cancel` and `collect`. A dedicated worker image can inject
its bridge without sharing Python dependencies with the Control API or other
backends:

```python
worker = TrainingWorker(
    api,
    worker_id="rllm-gpu",
    poll_seconds=0.5,
    backend_bridges={"rllm": RLLMBridge()},
)
```

The Training Worker writes the immutable dataset to `datasetPath` and supplies
framework-native configuration through `backend.config.config`. Missing
packages or bridges fail the TrainingRun; they never produce a fabricated
success or metric.

## NeMo Gym environments

```bash
pnpm agentrl nemo-gym import examples/nemo-gym/calculator \
  --project prj_local
```

The importer follows NeMo Gym's manifest shape, including `integration_profile`,
`capabilities`, `domains`, `requirements`, `reward` and `datasets`. Relative
paths are resolved from the manifest or repository root, symlinks and traversal
are rejected, and referenced files are recorded by SHA-256 and size.

Manifest import is complete; executing a NeMo Gym environment server remains a
separate runtime supplied by NVIDIA NeMo Gym.

## Cross-framework comparison

```bash
pnpm agentrl experiment compare-frameworks exp_harbor_smoke \
  --training-runs trn_agent,trn_rllm
```

For each succeeded TrainingRun the API selects the latest successful before
and after EvaluationRuns. Rankings use only the intersection of evaluated
`taskVersionId` values, recompute mean reward and pass rate on that common set,
record a content-addressed task-set digest, and leave failed or incomplete
runs unranked.

## Verification

```bash
pnpm smoke:stage1
pnpm smoke:stage2
pnpm smoke:stage3
```

Stage-three smoke asserts the capability matrix, imports the NeMo Gym example,
verifies that rLLM fails closed without a bridge, and confirms that the
cross-framework comparison ranks only the valid Agent Lightning run.
