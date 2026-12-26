from __future__ import annotations

from agentrl.adapters.framework import FrameworkAdapter, require_native_config
from agentrl.contracts import TrainingCapabilities, TrainingRecipe, ValidationIssue


class SkyRLAdapter(FrameworkAdapter):
    id = "skyrl"
    version = "0.3.1"
    package_name = "skyrl_train"
    bridge_label = "SkyRL"
    capabilities = TrainingCapabilities(
        online_rl=True,
        offline_rl=False,
        sft=False,
        token_capture=True,
        multi_turn=True,
        multi_node=True,
        async_training=True,
    )

    def validate_config(self, recipe: TrainingRecipe) -> list[ValidationIssue]:
        return require_native_config(recipe.backend.config)
