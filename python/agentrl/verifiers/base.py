from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from agentrl.contracts import RewardVector


@dataclass(frozen=True)
class VerifierResult:
    reward: RewardVector
    stdout: bytes
    stderr: bytes


class Verifier(Protocol):
    def verify(
        self,
        *,
        rollout_id: str,
        verifier: dict[str, Any],
        workspace: Path,
    ) -> VerifierResult: ...

