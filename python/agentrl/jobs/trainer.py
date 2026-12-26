from __future__ import annotations

import json
import os
import signal
import socket
import time
from pathlib import Path
from typing import Any

from agentrl.adapters import (
    AgentLightningAdapter,
    AgentLightningHttpBridge,
    AReaLAdapter,
    FrameworkAdapter,
    FrameworkBridge,
    RLLMAdapter,
    SkyRLAdapter,
    TrainerBackend,
    VerlAdapter,
)
from agentrl.contracts import (
    BackendDefinition,
    TrainingRecipe,
)
from agentrl.jobs.api_client import InternalApiClient


class TrainingWorker:
    def __init__(
        self,
        api: InternalApiClient,
        worker_id: str,
        poll_seconds: float,
        backend_bridges: dict[str, FrameworkBridge] | None = None,
    ) -> None:
        self.api = api
        self.worker_id = worker_id
        self.poll_seconds = poll_seconds
        self.backend_bridges = backend_bridges or {}
        self._running = True

    def stop(self, *_args: object) -> None:
        self._running = False

    def run_forever(self) -> None:
        while self._running:
            processed = self.run_once()
            if not processed and self._running:
                time.sleep(self.poll_seconds)

    def run_once(self) -> bool:
        lease = self.api.claim("training")
        if lease is None:
            return False
        payload = lease.get("payload", {})
        training_run_id = lease.get("trainingRunId") or (
            payload.get("trainingRunId") if isinstance(payload, dict) else None
        )
        if not isinstance(training_run_id, str):
            self.api.fail(
                lease,
                code="missing_training_run_id",
                message="Training lease did not contain trainingRunId",
                retryable=False,
            )
            return True

        self.api.heartbeat(lease)
        try:
            context = self.api.training_context(training_run_id)
            dataset = context["dataset"]
            dataset_bytes = self.api.download_artifact(dataset["artifactDigest"])
            records = [
                json.loads(line)
                for line in dataset_bytes.decode("utf-8").splitlines()
                if line.strip()
            ]
            recipe_payload = context["trainingRun"]["recipe"]
            trained_model_endpoint_id = recipe_payload.get("trainedModelEndpointId")
            backend = recipe_payload["backend"]
            config = dict(backend["config"])
            config.setdefault(
                "stateDirectory",
                f"/tmp/agentrl-training/{training_run_id}",
            )
            state_directory = Path(str(config["stateDirectory"]))
            state_directory.mkdir(parents=True, exist_ok=True)
            dataset_path = state_directory / "dataset.jsonl"
            dataset_path.write_bytes(dataset_bytes)
            config.setdefault("datasetPath", str(dataset_path))
            recipe = TrainingRecipe(
                schema_version="agentrl.training-recipe/v1",
                training_run_id=training_run_id,
                project_id=recipe_payload["projectId"],
                experiment_id=recipe_payload["experimentId"],
                dataset_version_id=dataset["id"],
                base_model_endpoint_id=recipe_payload["baseModelEndpointId"],
                backend=BackendDefinition(
                    id=backend["id"],
                    config=config,
                ),
                hyperparameters=recipe_payload.get("hyperparameters", {}),
            )
            adapter = self._adapter_for(backend["id"], records)
            validation = self._run(adapter.validate(recipe))
            if not validation.valid:
                raise ValueError(
                    "; ".join(
                        f"{issue.path}: {issue.message}"
                        for issue in validation.issues
                    )
                )
            job = self._run(adapter.submit(recipe))
            while True:
                status = self._run(adapter.status(job.job_id))
                self.api.heartbeat(lease)
                if status.status in {"succeeded", "failed", "cancelled"}:
                    break
                time.sleep(float(config.get("pollIntervalSeconds", 1.0)))
            if status.status == "cancelled":
                raise RuntimeError("Agent Lightning job was cancelled")
            result = self._run(adapter.collect(job.job_id))
            metrics_bytes = json.dumps(
                {
                    "metrics": result.metrics,
                    "externalJobId": job.external_job_id,
                    "agentLightningStatus": status.model_dump(
                        by_alias=True,
                        exclude_none=True,
                    ),
                },
                sort_keys=True,
                separators=(",", ":"),
            ).encode("utf-8")
            metrics_receipt = self.api.upload_artifact(
                metrics_bytes,
                "application/vnd.agentrl.training-metrics+json",
            )
            self.api.complete(
                lease,
                {
                    "trainingRunId": training_run_id,
                    "status": "succeeded" if result.status == "succeeded" else "failed",
                    "metrics": result.metrics,
                    "progress": 1.0,
                    "message": status.message or "Agent Lightning rollouts completed",
                    "resultArtifactDigest": metrics_receipt["digest"],
                    "externalJobId": job.external_job_id,
                    **({
                        "trainedModelEndpointId": trained_model_endpoint_id
                    } if isinstance(trained_model_endpoint_id, str) else {}),
                },
            )
        except Exception as error:
            self.api.fail(
                lease,
                code="training_backend_failed",
                message=str(error),
                retryable=_is_retryable_error(error),
            )
        return True

    def _adapter_for(self, backend_id: str, records: list[dict[str, Any]]) -> TrainerBackend:
        if backend_id == "agent-lightning":
            return AgentLightningAdapter(
                bridge=AgentLightningHttpBridge(records),
            )
        adapters: dict[str, type[FrameworkAdapter]] = {
            "rllm": RLLMAdapter,
            "verl": VerlAdapter,
            "skyrl": SkyRLAdapter,
            "areal": AReaLAdapter,
        }
        adapter_type = adapters.get(backend_id)
        if adapter_type is None:
            raise ValueError(f"Unsupported trainer backend: {backend_id}")
        return adapter_type(self.backend_bridges.get(backend_id))

    @staticmethod
    def _run(awaitable: Any) -> Any:
        import asyncio

        return asyncio.run(awaitable)


def _is_retryable_error(error: Exception) -> bool:
    if isinstance(error, OSError | TimeoutError):
        return True
    if not any(
        base.__module__.split(".", 1)[0] in {"httpx", "httpcore"}
        for base in type(error).__mro__
    ):
        return False
    response = getattr(error, "response", None)
    status_code = getattr(response, "status_code", None)
    return (
        status_code is None
        or status_code in {404, 408, 409, 429}
        or status_code >= 500
    )


def main() -> None:
    api_url = os.environ.get("AGENTRL_API_URL")
    token = os.environ.get("AGENTRL_INTERNAL_TOKEN")
    if not api_url or not token:
        raise SystemExit("AGENTRL_API_URL and AGENTRL_INTERNAL_TOKEN are required")
    worker_id = os.environ.get(
        "AGENTRL_WORKER_ID",
        f"trainer-{socket.gethostname()}-{os.getpid()}",
    )
    poll_ms = max(250, int(os.environ.get("AGENTRL_WORKER_POLL_MS", "1000")))
    worker = TrainingWorker(
        InternalApiClient(api_url, token, worker_id),
        worker_id,
        poll_ms / 1000,
    )
    signal.signal(signal.SIGINT, worker.stop)
    signal.signal(signal.SIGTERM, worker.stop)
    worker.run_forever()
