from __future__ import annotations

import shutil
import sys
import tempfile
import unittest
from pathlib import Path

from agentrl.verifiers.command import CommandVerifier


def verifier() -> dict[str, object]:
    return {
        "id": "verifier",
        "version": "1",
        "digest": "sha256:" + "a" * 64,
        "config": {
            "command": [sys.executable, "-c", "raise SystemExit(0)"],
            "timeoutSeconds": 5,
            "rewardIfPassed": 1.0,
            "rewardIfFailed": 0.0,
        },
    }


class CommandVerifierTests(unittest.TestCase):
    def test_success_is_deterministic_reward(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            result = CommandVerifier().verify(
                rollout_id="rol_1",
                verifier=verifier(),
                workspace=Path(directory),
            )
        self.assertTrue(result.reward.passed)
        self.assertEqual(result.reward.scalar, 1.0)
        self.assertEqual(result.reward.checks[0].kind, "command")

    def test_non_zero_exit_fails_without_raising(self) -> None:
        definition = verifier()
        definition["config"] = {
            "command": [sys.executable, "-c", "raise SystemExit(7)"],
            "timeoutSeconds": 5,
        }
        with tempfile.TemporaryDirectory() as directory:
            result = CommandVerifier().verify(
                rollout_id="rol_1",
                verifier=definition,
                workspace=Path(directory),
            )
        self.assertFalse(result.reward.passed)
        self.assertEqual(result.reward.scalar, 0.0)
        self.assertIn("code 7", result.reward.checks[0].message)

    def test_repository_calculator_task_passes_after_repair(self) -> None:
        repository = Path(__file__).resolve().parents[2]
        source = repository / "examples/tasks/calculator/workspace"
        definition = {
            "id": "verifier",
            "version": "1",
            "digest": "sha256:" + "b" * 64,
            "config": {
                "command": [
                    sys.executable,
                    "-m",
                    "unittest",
                    "discover",
                    "-s",
                    "tests",
                    "-p",
                    "test_*.py",
                ],
                "timeoutSeconds": 10,
            },
        }

        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory) / "workspace"
            shutil.copytree(source, workspace)
            calculator = workspace / "calculator.py"
            calculator.write_text(
                calculator.read_text(encoding="utf-8").replace(
                    "return left // right", "return left / right"
                ),
                encoding="utf-8",
            )
            result = CommandVerifier().verify(
                rollout_id="rol_calculator",
                verifier=definition,
                workspace=workspace,
            )

        self.assertTrue(result.reward.passed, result.reward.checks[0].message)
        self.assertEqual(result.reward.scalar, 1.0)


if __name__ == "__main__":
    unittest.main()
