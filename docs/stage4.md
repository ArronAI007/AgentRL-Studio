# Stage 4: Platform controls

## Teams and private resources

Projects can contain teams with `member` or `admin` memberships. Environment
and Verifier versions have `project` or `private` visibility:

- `project` resources are available to all authenticated principals.
- `private` resources require an `ownerTeamId`; only owner-team members and
  platform admins can list or use them.
- Creating a Task, Rollout or EvaluationRun validates access to every
  referenced private Environment and Verifier.

Configure an operator bearer token with `AGENTRL_OPERATOR_TOKEN`. It maps to
principal `api-operator` and can create resources, tasks, rollouts and
experiments, but cannot manage teams, policies, plugins or internal leases.

```bash
pnpm agentrl team create --id team_alpha --project prj_local --name Alpha
pnpm agentrl team add-member team_alpha --principal api-operator
pnpm agentrl verifier create --id ver_private --project prj_local \
  --kind command --visibility private --owner-team team_alpha \
  --config '{"command":["true"]}'
```

## Managed execution

Each project has an execution policy:

- `runtime`: `docker`, `kubernetes` or `slurm`
- `sandboxNetwork`: `none` or `bridge`
- `maxActiveRollouts`: project concurrency quota
- `requireRewardIntegrity`
- arbitrary string labels for deployment integration

```bash
pnpm agentrl policy set --project prj_local --runtime kubernetes \
  --network none --max-active 32 --require-integrity true
```

Rollout jobs are routed to `rollout`, `rollout.kubernetes` or
`rollout.slurm`. Workers claim only their configured runtime queue. A Docker
worker applies the policy network mode; Kubernetes and Slurm workers must run
`AGENTRL_SANDBOX_MODE=local` inside their managed pod or allocation.

Deployment manifests are provided in `deployments/kubernetes/` and
`deployments/slurm/pi-worker.sbatch`. They are deployment templates, not a
claim that a Kubernetes or Slurm cluster is bundled with local Compose.

## Reward integrity

The Verifier Worker runs deterministic integrity checks before finalizing a
Reward:

- protected test/verifier files are compared with Environment manifest hashes;
- symlinks in the extracted workspace are rejected;
- Python module shadow files such as `unittest.py`, `pytest.py`,
  `sitecustomize.py` and `conftest.py` are rejected;
- a positive Reward must contain a positive passed RewardCheck.

The report is uploaded as an artifact, added to Reward evidence, and stored on
the Rollout. When `requireRewardIntegrity` is enabled, the Control API enforces
the result again: missing or failed checks force `reward=0`,
`passed=false`, and `failureCode=reward_integrity_violation`.

## Environment packages and plugins

Plugin manifests are project-scoped, content-addressed declarations for
`environment`, `verifier`, `trainer`, `harness` or `policy` extensions. A
manifest can include a package digest and a file-level SHA-256 inventory.

```bash
pnpm agentrl plugin register \
  --id calculator-environment \
  --project prj_local \
  --kind environment \
  --entrypoint agentrl.environments.nemo_gym:import_nemo_gym_environment \
  --config-schema '{"type":"object"}' \
  --capabilities '{"manifestValidation":true}'
pnpm agentrl plugin list --project prj_local
```

New registrations have status `declared`. Loading or executing third-party
plugin code is deliberately not automatic; trusted deployments promote plugins
through their signed package verification process.

## Verification

```bash
pnpm smoke:stage1
pnpm smoke:stage2
pnpm smoke:stage3
pnpm smoke:stage4
```

Stage-four smoke verifies team membership, private-resource filtering, managed
execution policy storage, plugin declaration and a passed Reward integrity
report produced by a real Verifier Worker.
