from __future__ import annotations

import asyncio
import unittest

from agentrl.adapters import (
    AdapterRegistry,
    AgentLightningAdapter,
    BackendUnavailable,
)
from agentrl.contracts import BackendDefinition, TrainingRecipe


def recipe() -> TrainingRecipe:
    return TrainingRecipe(
        schema_version="agentrl.training-recipe/v1",
        training_run_id="train_1",
        project_id="project",
        experiment_id="experiment",
        dataset_version_id="dataset",
        base_model_endpoint_id="model",
        backend=BackendDefinition(
            id="agent-lightning",
            config={"algorithm": "ppo"},
        ),
        hyperparameters={"epochs": 1},
    )


class AdapterTests(unittest.TestCase):
    def test_registry_lists_sorted_capabilities(self) -> None:
        registry = AdapterRegistry()
        registry.register(AgentLightningAdapter())
        self.assertEqual(registry.descriptors()[0]["id"], "agent-lightning")

    def test_isolated_adapter_fails_closed_when_absent(self) -> None:
        adapter = AgentLightningAdapter()
        with self.assertRaises(BackendUnavailable):
            asyncio.run(adapter.validate(recipe()))


if __name__ == "__main__":
    unittest.main()
