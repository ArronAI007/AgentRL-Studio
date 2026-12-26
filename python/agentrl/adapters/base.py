from __future__ import annotations

from abc import ABC, abstractmethod

from agentrl.contracts import (
    TrainingCapabilities,
    TrainingJob,
    TrainingRecipe,
    TrainingResult,
    TrainingStatus,
    ValidationResult,
)


class BackendUnavailable(RuntimeError):
    """Raised when a framework adapter is not installed in its isolated environment."""


class TrainerBackend(ABC):
    id: str
    version: str
    capabilities: TrainingCapabilities

    def is_available(self) -> bool:
        return True

    def availability_reason(self) -> str | None:
        return None

    @abstractmethod
    async def validate(self, recipe: TrainingRecipe) -> ValidationResult: ...

    @abstractmethod
    async def submit(self, recipe: TrainingRecipe) -> TrainingJob: ...

    @abstractmethod
    async def status(self, job_id: str) -> TrainingStatus: ...

    @abstractmethod
    async def cancel(self, job_id: str) -> None: ...

    @abstractmethod
    async def collect(self, job_id: str) -> TrainingResult: ...


class AdapterRegistry:
    def __init__(self) -> None:
        self._backends: dict[str, TrainerBackend] = {}

    def register(self, backend: TrainerBackend) -> None:
        if backend.id in self._backends:
            raise ValueError(f"Backend already registered: {backend.id}")
        self._backends[backend.id] = backend

    def get(self, backend_id: str) -> TrainerBackend:
        try:
            return self._backends[backend_id]
        except KeyError as error:
            raise KeyError(f"Unknown trainer backend: {backend_id}") from error

    def descriptors(self) -> list[dict[str, object]]:
        return [
            {
                "id": backend.id,
                "version": backend.version,
                "capabilities": backend.capabilities.model_dump(
                    by_alias=True,
                    exclude_none=True,
                ),
                "available": backend.is_available(),
                **(
                    {"reason": backend.availability_reason()}
                    if backend.availability_reason()
                    else {}
                ),
            }
            for backend in sorted(self._backends.values(), key=lambda item: item.id)
        ]
