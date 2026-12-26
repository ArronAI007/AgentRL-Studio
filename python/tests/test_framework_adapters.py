from __future__ import annotations

import asyncio
import unittest

from agentrl.adapters import (
    AdapterRegistry,
    AgentLightningAdapter,
    AReaLAdapter,
    BackendUnavailable,
    RLLMAdapter,
    SkyRLAdapter,
    VerlAdapter,
)
from agentrl.contracts import (
    BackendDefinition,
    TrainingJob,
    TrainingRecipe,
    TrainingResult,
    TrainingStatus,
    ValidationResult,
)


def recipe(backend_id: str, config: dict[str, object]) -> TrainingRecipe:
    return TrainingRecipe(
        schema_version="agentrl.training-recipe/v1",
        training_run_id="train_1",
        project_id="project",
        experiment_id="experiment",
        dataset_version_id="dataset",
        base_model_endpoint_id="model",
        backend=BackendDefinition(id=backend_id, config=config),
        hyperparameters={"epochs": 1},
    )


class FakeBridge:
    async def validate(self, recipe: TrainingRecipe) -> ValidationResult:
        return ValidationResult(valid=True, issues=[])

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob:
        return TrainingJob(job_id="train_1", status="running")

    async def status(self, job_id: str) -> TrainingStatus:
        return TrainingStatus(job_id=job_id, status="succeeded", progress=1.0)

    async def cancel(self, job_id: str) -> None:
        return None

    async def collect(self, job_id: str) -> TrainingResult:
        return TrainingResult(job_id=job_id, status="succeeded", metrics={"ok": 1.0})


class FrameworkAdapterTests(unittest.TestCase):
    def test_framework_adapters_delegate_to_isolated_bridge(self) -> None:
        cases = [
            (
                RLLMAdapter(FakeBridge()),
                recipe("rllm", {"workflowClass": "example.Workflow"}),
            ),
            (
                VerlAdapter(FakeBridge()),
                recipe("verl", {"config": {"trainer.n_gpus_per_node": 8}}),
            ),
            (
                SkyRLAdapter(FakeBridge()),
                recipe("skyrl", {"config": {"trainer.train_batch_size": 8}}),
            ),
            (
                AReaLAdapter(FakeBridge()),
                recipe("areal", {"config": {"actor.backend": "fsdp:d8"}}),
            ),
        ]

        for adapter, value in cases:
            with self.subTest(adapter=adapter.id):
                validation = asyncio.run(adapter.validate(value))
                job = asyncio.run(adapter.submit(value))
                self.assertTrue(validation.valid)
                self.assertEqual(job.job_id, "train_1")

    def test_native_config_validation_happens_before_bridge_lookup(self) -> None:
        cases = [
            (RLLMAdapter(), recipe("rllm", {}), "backend.config.workflowClass"),
            (VerlAdapter(), recipe("verl", {}), "backend.config.config"),
            (SkyRLAdapter(), recipe("skyrl", {}), "backend.config.config"),
            (AReaLAdapter(), recipe("areal", {}), "backend.config.config"),
        ]

        for adapter, value, expected_path in cases:
            with self.subTest(adapter=adapter.id):
                validation = asyncio.run(adapter.validate(value))
                self.assertFalse(validation.valid)
                self.assertEqual(validation.issues[0].path, expected_path)

    def test_bridge_is_required_in_isolated_adapter(self) -> None:
        cases = [
            (RLLMAdapter(), {"workflowClass": "example.Workflow"}),
            (VerlAdapter(), {"config": {"trainer.n_gpus_per_node": 8}}),
            (SkyRLAdapter(), {"config": {"trainer.train_batch_size": 8}}),
            (AReaLAdapter(), {"config": {"actor.backend": "fsdp:d8"}}),
        ]

        for adapter, config in cases:
            with (
                self.subTest(adapter=adapter.id),
                self.assertRaises(BackendUnavailable),
            ):
                asyncio.run(adapter.validate(recipe(adapter.id, config)))

    def test_registry_exposes_complete_backend_matrix(self) -> None:
        registry = AdapterRegistry()
        for adapter in [
            AgentLightningAdapter(),
            RLLMAdapter(),
            VerlAdapter(),
            SkyRLAdapter(),
            AReaLAdapter(),
        ]:
            registry.register(adapter)

        descriptors = registry.descriptors()
        self.assertEqual(
            [item["id"] for item in descriptors],
            ["agent-lightning", "areal", "rllm", "skyrl", "verl"],
        )
        self.assertTrue(all(isinstance(item["available"], bool) for item in descriptors))
        self.assertEqual(
            descriptors[1]["capabilities"]["multiNode"],
            True,
        )


if __name__ == "__main__":
    unittest.main()
