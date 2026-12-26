from __future__ import annotations

import json
import tempfile
import unittest
from unittest.mock import patch

from agentrl.contracts import (
    TrainingJob,
    TrainingResult,
    TrainingStatus,
    ValidationResult,
)
from agentrl.jobs.trainer import TrainingWorker


class FakeApi:
    def __init__(self) -> None:
        self.completed: dict[str, object] | None = None
        self.failed: dict[str, object] | None = None

    def claim(self, kind: str) -> dict[str, object]:
        self.assert_kind = kind
        return {
            "leaseId": "lease_1",
            "kind": "training",
            "payload": {"trainingRunId": "train_1"},
        }

    def heartbeat(self, lease: dict[str, object]) -> None:
        self.lease = lease

    def training_context(self, training_run_id: str) -> dict[str, object]:
        return {
            "trainingRun": {
                "id": training_run_id,
                "recipe": {
                    "projectId": "project",
                    "experimentId": "experiment",
                    "baseModelEndpointId": "model",
                    "trainedModelEndpointId": "trained-model",
                    "backend": {
                        "id": "agent-lightning",
                        "version": "1.0.4",
                        "config": {
                            "serverUrl": "http://agent-lightning:8080",
                            "modelName": "qwen2.5-coder",
                            "upstreamEndpoint": "http://vllm:8000/v1",
                        },
                    },
                    "hyperparameters": {"epochs": 1},
                },
            },
            "dataset": {"id": "dataset", "artifactDigest": "sha256:" + "a" * 64},
        }

    def download_artifact(self, digest: str) -> bytes:
        return (
            json.dumps(
                {
                    "episode": {"episodeId": "ep_1", "taskId": "task_1"},
                    "provenance": {"rolloutInput": {}},
                }
            )
            + "\n"
        ).encode()

    def upload_artifact(self, content: bytes, media_type: str) -> dict[str, str]:
        return {"digest": "sha256:" + "b" * 64}

    def complete(self, lease: dict[str, object], result: dict[str, object]) -> None:
        self.completed = {"lease": lease, "result": result}

    def fail(self, lease: dict[str, object], **failure: object) -> None:
        self.failed = {"lease": lease, "failure": failure}


class FakeAdapter:
    def __init__(self, bridge: object) -> None:
        self.bridge = bridge

    async def validate(self, recipe: object) -> ValidationResult:
        return ValidationResult(valid=True, issues=[])

    async def submit(self, recipe: object) -> TrainingJob:
        return TrainingJob(job_id="train_1", status="running")

    async def status(self, job_id: str) -> TrainingStatus:
        return TrainingStatus(job_id=job_id, status="succeeded", progress=1.0)

    async def collect(self, job_id: str) -> TrainingResult:
        return TrainingResult(
            job_id=job_id,
            status="succeeded",
            metrics={"model_calls": 1.0, "mean_reward": 1.0},
        )


class TrainingWorkerTests(unittest.TestCase):
    def test_runs_agent_lightning_bridge_and_completes_run(self) -> None:
        api = FakeApi()
        worker = TrainingWorker(api, "trainer-1", 0.1)  # type: ignore[arg-type]

        with patch("agentrl.jobs.trainer.AgentLightningAdapter", FakeAdapter):
            self.assertTrue(worker.run_once())

        self.assertEqual(api.completed["result"]["metrics"]["mean_reward"], 1.0)
        self.assertEqual(api.completed["result"]["status"], "succeeded")
        self.assertEqual(
            api.completed["result"]["trainedModelEndpointId"],
            "trained-model",
        )
        self.assertIsNone(api.failed)

    def test_dispatches_isolated_framework_bridge(self) -> None:
        class RLLMApi(FakeApi):
            def training_context(self, training_run_id: str) -> dict[str, object]:
                context = super().training_context(training_run_id)
                recipe = context["trainingRun"]["recipe"]  # type: ignore[index]
                recipe["backend"] = {
                    "id": "rllm",
                    "version": "0.3.0.pre",
                    "config": {
                        "workflowClass": "example.Workflow",
                        "stateDirectory": directory,
                    },
                }
                return context

        with tempfile.TemporaryDirectory() as directory:
            api = RLLMApi()
            worker = TrainingWorker(
                api,
                "trainer-1",
                0.1,  # type: ignore[arg-type]
                backend_bridges={"rllm": FakeAdapter(None)},
            )
            self.assertTrue(worker.run_once())

        self.assertEqual(api.completed["result"]["status"], "succeeded")
        self.assertEqual(api.completed["result"]["metrics"]["model_calls"], 1.0)
        self.assertIsNone(api.failed)

    def test_marks_gateway_transport_failures_retryable(self) -> None:
        class TransportFailure(Exception):
            pass

        TransportFailure.__module__ = "httpx"

        class FailingApi(FakeApi):
            def training_context(self, training_run_id: str) -> dict[str, object]:
                raise TransportFailure("gateway restarted")

        api = FailingApi()
        worker = TrainingWorker(api, "trainer-1", 0.1)  # type: ignore[arg-type]

        self.assertTrue(worker.run_once())
        self.assertTrue(api.failed["failure"]["retryable"])  # type: ignore[index]


if __name__ == "__main__":
    unittest.main()
