from __future__ import annotations

import asyncio
import json
import os
import urllib.parse
from pathlib import Path
from typing import Any

from agentrl.adapters.agent_lightning import AgentLightningBridge
from agentrl.adapters.base import BackendUnavailable
from agentrl.contracts import (
    TrainingJob,
    TrainingRecipe,
    TrainingResult,
    TrainingStatus,
    ValidationIssue,
    ValidationResult,
)


class AgentLightningHttpBridge(AgentLightningBridge):
    """Library-level Agent Lightning 1.x gateway bridge."""

    def __init__(self, dataset_records: list[dict[str, Any]]) -> None:
        self.dataset_records = dataset_records
        self._client: Any | None = None
        self._schemas: Any | None = None
        self._state_dir: Path | None = None
        self._config: dict[str, Any] = {}
        self._job_rollouts: dict[str, list[str]] = {}

    async def validate(self, recipe: TrainingRecipe) -> ValidationResult:
        config = recipe.backend.config
        issues = _validate_config(config)
        if issues:
            return ValidationResult(valid=False, issues=issues)
        try:
            client = self._ensure_client(config)
            response = await asyncio.to_thread(client.get, "/healthz")
            if response.status_code != 200:
                issues.append(
                    ValidationIssue(
                        path="backend.config.serverUrl",
                        message=f"Agent Lightning health returned {response.status_code}",
                    )
                )
        except Exception as error:
            issues.append(
                ValidationIssue(
                    path="backend.config.serverUrl",
                    message=f"Agent Lightning is unavailable: {error}",
                )
            )
        return ValidationResult(valid=not issues, issues=issues)

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob:
        self._configure(recipe)
        config = self._config
        client = self._ensure_client(config)
        schemas = self._ensure_schemas()
        model_name = str(config["modelName"])
        upstream_endpoint = str(config["upstreamEndpoint"])
        await asyncio.to_thread(
            client.post_with_retry,
            "/api/models",
            json=[
                schemas.Model(
                    model=model_name,
                    endpoint=upstream_endpoint,
                    version=0,
                ).model_dump()
            ],
        )

        max_examples = int(config.get("maxExamples", len(self.dataset_records)))
        records = self.dataset_records[:max_examples]
        if not records:
            raise ValueError("Agent Lightning bridge requires at least one dataset record")
        agent_class = str(
            config.get(
                "agentClass",
                "agentrl.integrations.agent_lightning:AgentRLSingleTurnAgent",
            )
        )
        rollout_ids: list[str] = []
        requests: list[dict[str, Any]] = []
        for index, record in enumerate(records):
            rollout_id = f"{recipe.training_run_id}-{index}"
            rollout_ids.append(rollout_id)
            requests.append(
                schemas.RolloutCreate(
                    rollout_id=rollout_id,
                    input={
                        "data_id": _data_id(record),
                        "prompt": _prompt(record),
                        "reward": float(config.get("defaultReward", 1.0)),
                    },
                    is_train=True,
                    metadata={"training_run_id": recipe.training_run_id},
                    config=schemas.RolloutConfig(
                        timeout_seconds=int(config.get("timeoutSeconds", 1800)),
                        local=schemas.RolloutLocalConfig(
                            agent_class=agent_class,
                            env_map={"AGENTRL_TASK_INPUT": "input"},
                        ),
                    ),
                ).model_dump(mode="json", exclude_none=True)
            )
        response = await asyncio.to_thread(
            client.post_with_retry,
            "/api/rollouts",
            json=requests,
        )
        response_payload = response.json()
        if not isinstance(response_payload, list) or len(response_payload) != len(
            records
        ):
            raise RuntimeError("Agent Lightning did not enqueue all rollouts")

        self._job_rollouts[recipe.training_run_id] = rollout_ids
        self._write_state(recipe.training_run_id, rollout_ids)
        return TrainingJob(
            job_id=recipe.training_run_id,
            external_job_id=f"agl-{recipe.training_run_id}",
            status="running",
        )

    async def status(self, job_id: str) -> TrainingStatus:
        rollout_ids = self._rollout_ids(job_id)
        client = self._ensure_client(self._config)
        states: list[str] = []
        for rollout_id in rollout_ids:
            response = await asyncio.to_thread(
                client.get,
                f"/api/rollouts/{urllib.parse.quote(rollout_id)}",
            )
            response.raise_for_status()
            states.append(str(response.json()["rollout"]["status"]["state"]))
        succeeded = sum(state == "succeeded" for state in states)
        failed = sum(state == "failed" for state in states)
        terminal = succeeded + failed
        if terminal == len(states):
            status = "succeeded" if succeeded > 0 else "failed"
        elif terminal > 0 or any(state == "running" for state in states):
            status = "running"
        else:
            status = "queued"
        return TrainingStatus(
            job_id=job_id,
            status=status,
            progress=terminal / len(states) if states else 0.0,
            message=f"{terminal}/{len(states)} rollouts terminal",
        )

    async def cancel(self, job_id: str) -> None:
        client = self._ensure_client(self._config)
        schemas = self._ensure_schemas()
        for rollout_id in self._rollout_ids(job_id):
            response = await asyncio.to_thread(
                client.get,
                f"/api/rollouts/{urllib.parse.quote(rollout_id)}",
            )
            if response.status_code != 200:
                continue
            state = response.json()["rollout"]["status"]["state"]
            if state not in {"queuing", "running"}:
                continue
            await asyncio.to_thread(
                client.patch,
                f"/api/rollouts/{urllib.parse.quote(rollout_id)}",
                json=schemas.RolloutPatch(
                    status=schemas.RolloutStatusPatch(
                        state=schemas.RolloutState.FAILED,
                        error_message="cancelled by AgentRL Studio",
                    )
                ).model_dump(mode="json", exclude_none=True),
            )

    async def collect(self, job_id: str) -> TrainingResult:
        rollout_ids = self._rollout_ids(job_id)
        client = self._ensure_client(self._config)
        rewards: list[float] = []
        model_calls = 0
        for rollout_id in rollout_ids:
            response = await asyncio.to_thread(
                client.get,
                f"/api/rollouts/{urllib.parse.quote(rollout_id)}/events",
                params={"format": "triplet"},
            )
            response.raise_for_status()
            events = response.json()
            model_calls += sum(
                event.get("event_type") == "model_request" for event in events
            )
            for event in events:
                if event.get("event_type") == "reward":
                    value = event.get("data", {}).get("value")
                    if isinstance(value, int | float):
                        rewards.append(float(value))
        status = await self.status(job_id)
        mean_reward = sum(rewards) / len(rewards) if rewards else 0.0
        pass_rate = (
            sum(reward > 0 for reward in rewards) / len(rewards)
            if rewards
            else 0.0
        )
        return TrainingResult(
            job_id=job_id,
            status=status.status,
            metrics={
                "rollouts": float(len(rollout_ids)),
                "model_calls": float(model_calls),
                "mean_reward": mean_reward,
                "pass_rate": pass_rate,
            },
        )

    def _configure(self, recipe: TrainingRecipe) -> None:
        self._config = recipe.backend.config
        state_directory = Path(
            str(self._config.get("stateDirectory", "/tmp/agentrl-agent-lightning"))
        )
        state_directory.mkdir(parents=True, exist_ok=True)
        self._state_dir = state_directory

    def _ensure_client(self, config: dict[str, Any]) -> Any:
        if self._client is None:
            try:
                from agentlightning.client import AgentLightningSyncClient
            except ImportError as error:
                raise BackendUnavailable(
                    "agentlightning==1.0.4 is required in the Agent Lightning worker environment"
                ) from error
            self._client = AgentLightningSyncClient(
                base_url=str(config["serverUrl"]),
                key=os.environ.get("AGL_KEY", ""),
                timeout=float(config.get("requestTimeoutSeconds", 120)),
            )
        return self._client

    def _ensure_schemas(self) -> Any:
        if self._schemas is None:
            try:
                from agentlightning import schemas
            except ImportError as error:
                raise BackendUnavailable(
                    "agentlightning==1.0.4 is required in the Agent Lightning worker environment"
                ) from error
            self._schemas = schemas
        return self._schemas

    def _write_state(self, job_id: str, rollout_ids: list[str]) -> None:
        assert self._state_dir is not None
        (self._state_dir / f"{job_id}.json").write_text(
            json.dumps({"rolloutIds": rollout_ids, "config": self._config}),
            encoding="utf-8",
        )

    def _rollout_ids(self, job_id: str) -> list[str]:
        if job_id in self._job_rollouts:
            return self._job_rollouts[job_id]
        if self._state_dir is not None:
            state_path = self._state_dir / f"{job_id}.json"
            if state_path.is_file():
                state = json.loads(state_path.read_text(encoding="utf-8"))
                self._config = state["config"]
                rollout_ids = [str(item) for item in state["rolloutIds"]]
                self._job_rollouts[job_id] = rollout_ids
                return rollout_ids
        raise ValueError(f"Agent Lightning rollout state not found for job {job_id}")


def _validate_config(config: dict[str, Any]) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    if config.get("serverKey"):
        issues.append(
            ValidationIssue(
                path="backend.config.serverKey",
                message=(
                    "serverKey must be supplied by the Training Worker "
                    "AGL_KEY environment variable"
                ),
            )
        )
    required = {
        "serverUrl": "serverUrl",
        "modelName": "modelName",
        "upstreamEndpoint": "upstreamEndpoint",
    }
    for key, path in required.items():
        value = config.get(key)
        if not isinstance(value, str) or not value:
            issues.append(
                ValidationIssue(
                    path=f"backend.config.{path}",
                    message=f"{key} is required",
                )
            )
    for key in ("serverUrl", "upstreamEndpoint"):
        value = config.get(key)
        if isinstance(value, str):
            parsed = urllib.parse.urlparse(value)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                issues.append(
                    ValidationIssue(
                        path=f"backend.config.{key}",
                        message=f"{key} must be an HTTP(S) URL",
                    )
                )
            if parsed.username or parsed.password:
                issues.append(
                    ValidationIssue(
                        path=f"backend.config.{key}",
                        message=f"{key} must not contain embedded credentials",
                    )
                )
    return issues


def _data_id(record: dict[str, Any]) -> str:
    episode = record.get("episode", {})
    return str(episode.get("episodeId") or record.get("data_id") or "task")


def _prompt(record: dict[str, Any]) -> str:
    episode = record.get("episode", {})
    provenance = record.get("provenance", {})
    task_id = episode.get("taskId") or provenance.get("taskId") or "unknown"
    rollout_input = provenance.get("rolloutInput", {})
    return (
        f"Complete AgentRL task {task_id}. "
        f"Input: {json.dumps(rollout_input, sort_keys=True)}"
    )
