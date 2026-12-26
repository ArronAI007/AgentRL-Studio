from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict


def _to_camel(value: str) -> str:
    head, *tail = value.split("_")
    return head + "".join(part.capitalize() for part in tail)


class ContractModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=_to_camel,
        populate_by_name=True,
        extra="forbid",
    )


class VersionedRef(ContractModel):
    id: str
    version: str
    digest: str


class TaskSpec(ContractModel):
    id: str
    version: str
    digest: str
    project_id: str
    name: str
    description: str
    environment: VersionedRef
    default_harness: VersionedRef
    verifier: VersionedRef
    input_schema: dict[str, Any]
    metadata: dict[str, Any]
    created_by: str
    created_at: str


class EnvironmentVersion(ContractModel):
    id: str
    version: str
    digest: str
    project_id: str
    provider: Literal["harbor", "nemo_gym"]
    source: str
    spec: dict[str, Any]
    created_by: str


class ArtifactReceipt(ContractModel):
    digest: str
    uri: str
    media_type: str
    size_bytes: int
    created_at: str


class RewardCheck(ContractModel):
    id: str
    kind: str
    passed: bool
    weight: float
    message: str


class RewardVector(ContractModel):
    schema_version: Literal["agentrl.reward/v1"] = "agentrl.reward/v1"
    rollout_id: str
    verifier: VersionedRef
    scalar: float
    passed: bool
    components: dict[str, float]
    checks: list[RewardCheck]
    evidence_refs: list[str]


class PolicyModel(ContractModel):
    endpoint_id: str
    provider: str
    model: str
    revision: str | None = None


class Cost(ContractModel):
    amount: float
    currency: str


class Timing(ContractModel):
    wall_ms: int
    model_ms: int
    tool_ms: int


class Episode(ContractModel):
    schema_version: Literal["agentrl.episode/v1"]
    episode_id: str
    rollout_id: str
    task_id: str
    environment_digest: str
    harness: VersionedRef
    policy_model: PolicyModel
    calls: list[dict[str, Any]]
    actions: list[dict[str, Any]]
    observations: list[dict[str, Any]]
    reward: RewardVector | None = None
    signals: dict[str, float]
    artifacts: list[ArtifactReceipt]
    final_state_digest: str
    cost: Cost
    timing: Timing
    evidence_refs: list[str]
    started_at: str
    completed_at: str


class DatasetRecord(ContractModel):
    schema_version: Literal["agentrl.dataset-record/v1"] = (
        "agentrl.dataset-record/v1"
    )
    episode: Episode
    provenance: dict[str, Any]


class TrainingCapabilities(ContractModel):
    online_rl: bool
    offline_rl: bool
    sft: bool
    token_capture: bool
    multi_turn: bool
    multi_node: bool
    async_training: bool


class BackendDefinition(ContractModel):
    id: str
    config: dict[str, Any]


class TrainingRecipe(ContractModel):
    schema_version: Literal["agentrl.training-recipe/v1"]
    training_run_id: str
    project_id: str
    experiment_id: str
    dataset_version_id: str
    base_model_endpoint_id: str
    backend: BackendDefinition
    hyperparameters: dict[str, Any]


class ValidationIssue(ContractModel):
    path: str
    message: str


class ValidationResult(ContractModel):
    valid: bool
    issues: list[ValidationIssue]


class TrainingJob(ContractModel):
    job_id: str
    external_job_id: str | None = None
    status: Literal["queued", "running"]


class TrainingStatus(ContractModel):
    job_id: str
    status: Literal["queued", "running", "succeeded", "failed", "cancelled"]
    progress: float | None = None
    message: str | None = None


class TrainingResult(ContractModel):
    job_id: str
    status: Literal["queued", "running", "succeeded", "failed", "cancelled"]
    artifact_digest: str | None = None
    metrics: dict[str, float]
