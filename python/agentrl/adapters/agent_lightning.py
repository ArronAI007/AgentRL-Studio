from __future__ import annotations

from typing import Protocol

from agentrl.adapters.base import BackendUnavailable, TrainerBackend
from agentrl.contracts import (
    TrainingCapabilities,
    TrainingJob,
    TrainingRecipe,
    TrainingResult,
    TrainingStatus,
    ValidationResult,
)


class AgentLightningBridge(Protocol):
    """Library-level boundary to an Agent Lightning installation in its own environment."""

    async def validate(self, recipe: TrainingRecipe) -> ValidationResult: ...

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob: ...

    async def status(self, job_id: str) -> TrainingStatus: ...

    async def cancel(self, job_id: str) -> None: ...

    async def collect(self, job_id: str) -> TrainingResult: ...


class AgentLightningAdapter(TrainerBackend):
    id = "agent-lightning"
    version = "0.1.0"
    capabilities = TrainingCapabilities(
        online_rl=True,
        offline_rl=True,
        sft=True,
        token_capture=True,
        multi_turn=True,
        multi_node=False,
        async_training=True,
    )

    def __init__(self, bridge: AgentLightningBridge | None = None) -> None:
        self._bridge = bridge

    async def validate(self, recipe: TrainingRecipe) -> ValidationResult:
        return await self._available().validate(recipe)

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob:
        return await self._available().submit(recipe)

    async def status(self, job_id: str) -> TrainingStatus:
        return await self._available().status(job_id)

    async def cancel(self, job_id: str) -> None:
        await self._available().cancel(job_id)

    async def collect(self, job_id: str) -> TrainingResult:
        return await self._available().collect(job_id)

    def _available(self) -> AgentLightningBridge:
        if self._bridge is None:
            raise BackendUnavailable(
                "Agent Lightning is not installed in this adapter environment; "
                "install it in an isolated venv or container and provide its library bridge."
            )
        return self._bridge

