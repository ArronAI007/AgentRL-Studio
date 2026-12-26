from __future__ import annotations

import json
import os
import signal
import socket
import time
from typing import Any

from agentrl.adapters import AgentLightningAdapter, AgentLightningHttpBridge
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
    ) -> None:
        self.api = api
        self.worker_id = worker_id
        self.poll_seconds = poll_seconds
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
                f"/tmp/agentrl-agent-lightning/{training_run_id}",
            )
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
            if backend["id"] != "agent-lightning":
                raise ValueError(f"Unsupported trainer backend: {backend['id']}")

            adapter = AgentLightningAdapter(
                bridge=AgentLightningHttpBridge(records),
            )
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
                code="agent_lightning_run_failed",
                message=str(error),
                retryable=_is_retryable_error(error),
            )
        return True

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
