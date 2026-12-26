from __future__ import annotations

from agentrl.adapters.framework import FrameworkAdapter, require_string
from agentrl.contracts import TrainingCapabilities, TrainingRecipe, ValidationIssue


class RLLMAdapter(FrameworkAdapter):
    id = "rllm"
    version = "0.3.0.pre"
    package_name = "rllm"
    bridge_label = "rLLM"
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
        config = recipe.backend.config
        issues = require_string(config, field="workflowClass")
        native = config.get("config")
        if native is not None and not (
            isinstance(native, dict)
            or (
                isinstance(native, list)
                and all(isinstance(item, str) for item in native)
            )
        ):
            issues.append(
                ValidationIssue(
                    path="backend.config.config",
                    message="config must be an object or a list of Hydra-style strings",
                )
            )
        return issues
