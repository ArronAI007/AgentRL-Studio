from __future__ import annotations

from importlib.util import find_spec
from typing import Any, Protocol

from agentrl.adapters.base import BackendUnavailable, TrainerBackend
from agentrl.contracts import (
    TrainingJob,
    TrainingRecipe,
    TrainingResult,
    TrainingStatus,
    ValidationIssue,
    ValidationResult,
)


class FrameworkBridge(Protocol):
    """Library-level boundary for a trainer running in its isolated Python environment."""

    async def validate(self, recipe: TrainingRecipe) -> ValidationResult: ...

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob: ...

    async def status(self, job_id: str) -> TrainingStatus: ...

    async def cancel(self, job_id: str) -> None: ...

    async def collect(self, job_id: str) -> TrainingResult: ...


class FrameworkAdapter(TrainerBackend):
    package_name: str
    bridge_label: str

    def __init__(self, bridge: FrameworkBridge | None = None) -> None:
        self._bridge = bridge

    def is_available(self) -> bool:
        return find_spec(self.package_name) is not None

    def availability_reason(self) -> str | None:
        if self.is_available():
            return None
        return (
            f"{self.bridge_label} ({self.package_name}) is not installed in this "
            "isolated adapter environment"
        )

    def validate_config(self, recipe: TrainingRecipe) -> list[ValidationIssue]:
        return []

    async def validate(self, recipe: TrainingRecipe) -> ValidationResult:
        issues = self.validate_config(recipe)
        if issues:
            return ValidationResult(valid=False, issues=issues)
        return await self._available().validate(recipe)

    async def submit(self, recipe: TrainingRecipe) -> TrainingJob:
        return await self._available().submit(recipe)

    async def status(self, job_id: str) -> TrainingStatus:
        return await self._available().status(job_id)

    async def cancel(self, job_id: str) -> None:
        await self._available().cancel(job_id)

    async def collect(self, job_id: str) -> TrainingResult:
        return await self._available().collect(job_id)

    def _available(self) -> FrameworkBridge:
        if self._bridge is None:
            raise BackendUnavailable(
                f"{self.bridge_label} bridge is not configured. Install the pinned "
                "framework package in its isolated worker and provide a library bridge."
            )
        return self._bridge


def require_native_config(
    config: dict[str, Any],
    *,
    field: str = "config",
) -> list[ValidationIssue]:
    value = config.get(field)
    if not isinstance(value, dict) or not value:
        return [
            ValidationIssue(
                path=f"backend.config.{field}",
                message=f"{field} must be a non-empty framework-native object",
            )
        ]
    return []


def require_string(
    config: dict[str, Any],
    *,
    field: str,
) -> list[ValidationIssue]:
    value = config.get(field)
    if not isinstance(value, str) or not value.strip():
        return [
            ValidationIssue(
                path=f"backend.config.{field}",
                message=f"{field} must be a non-empty string",
            )
        ]
    return []
