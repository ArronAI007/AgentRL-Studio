from __future__ import annotations

from agentrl.adapters.framework import FrameworkAdapter, require_native_config
from agentrl.contracts import TrainingCapabilities, TrainingRecipe, ValidationIssue


class VerlAdapter(FrameworkAdapter):
    id = "verl"
    version = "0.10.0"
    package_name = "verl"
    bridge_label = "verl"
    capabilities = TrainingCapabilities(
        online_rl=True,
        offline_rl=False,
        sft=True,
        token_capture=True,
        multi_turn=True,
        multi_node=True,
        async_training=True,
    )

    def validate_config(self, recipe: TrainingRecipe) -> list[ValidationIssue]:
        return require_native_config(recipe.backend.config)
