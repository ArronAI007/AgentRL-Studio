from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

from agentrl.contracts import RewardCheck, RewardVector, VersionedRef
from agentrl.verifiers.base import VerifierResult


class CommandVerifier:
    def verify(
        self,
        *,
        rollout_id: str,
        verifier: dict[str, Any],
        workspace: Path,
    ) -> VerifierResult:
        config = verifier["config"]
        command = config.get("command")
        if (
            not isinstance(command, list)
            or not command
            or not all(isinstance(part, str) and part for part in command)
        ):
            raise ValueError("verifier.config.command must be a non-empty string list")

        timeout = int(config.get("timeoutSeconds", 120))
        if timeout <= 0 or timeout > 3600:
            raise ValueError("verifier.config.timeoutSeconds must be 1..3600")

        reward_if_passed = float(config.get("rewardIfPassed", 1.0))
        reward_if_failed = float(config.get("rewardIfFailed", 0.0))
        environment = {
            "PATH": os.environ.get("PATH", ""),
            "HOME": str(workspace),
            "PYTHONUNBUFFERED": "1",
            "AGENTRL_VERIFIER": "1",
        }

        try:
            completed = subprocess.run(
                command,
                cwd=workspace,
                env=environment,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=timeout,
                check=False,
                text=False,
            )
            passed = completed.returncode == 0
            message = (
                "deterministic verifier passed"
                if passed
                else f"command exited with code {completed.returncode}"
            )
            stdout = completed.stdout
            stderr = completed.stderr
        except subprocess.TimeoutExpired as error:
            passed = False
            message = f"command timed out after {timeout}s"
            stdout = error.stdout or b""
            stderr = error.stderr or b""

        scalar = reward_if_passed if passed else reward_if_failed
        check = RewardCheck(
            id="deterministic_tests",
            kind="command",
            passed=passed,
            weight=1.0,
            message=message,
        )
        reward = RewardVector(
            rollout_id=rollout_id,
            verifier=VersionedRef(
                id=verifier["id"],
                version=verifier["version"],
                digest=verifier["digest"],
            ),
            scalar=scalar,
            passed=passed,
            components={"deterministic_tests": scalar},
            checks=[check],
            evidence_refs=[],
        )
        return VerifierResult(reward=reward, stdout=stdout, stderr=stderr)

