from __future__ import annotations

from agentrl.adapters.framework import FrameworkAdapter, require_native_config
from agentrl.contracts import TrainingCapabilities, TrainingRecipe, ValidationIssue


class AReaLAdapter(FrameworkAdapter):
    id = "areal"
    version = "1.0.4"
    package_name = "areal"
    bridge_label = "AReaL"
    capabilities = TrainingCapabilities(
        online_rl=True,
        offline_rl=True,
        sft=True,
        token_capture=True,
        multi_turn=True,
        multi_node=True,
        async_training=True,
    )

    def validate_config(self, recipe: TrainingRecipe) -> list[ValidationIssue]:
        return require_native_config(recipe.backend.config)
