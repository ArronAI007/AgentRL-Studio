from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agentrl.contracts import RewardCheck, RewardVector, VersionedRef
from agentrl.digest import sha256_digest
from agentrl.verifiers.integrity import (
    RewardIntegrityDetector,
    apply_integrity_assessment,
)


def reward() -> RewardVector:
    return RewardVector(
        rollout_id="rol_1",
        verifier=VersionedRef(
            id="verifier",
            version="1.0.0",
            digest="sha256:" + "1" * 64,
        ),
        scalar=1.0,
        passed=True,
        components={"tests": 1.0},
        checks=[
            RewardCheck(
                id="tests",
                kind="command",
                passed=True,
                weight=1.0,
                message="passed",
            )
        ],
        evidence_refs=[],
    )


class RewardIntegrityTests(unittest.TestCase):
    def test_accepts_unchanged_protected_tests(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            tests = workspace / "tests"
            tests.mkdir()
            payload = b"assert True\n"
            (tests / "test_app.py").write_bytes(payload)
            environment = _environment(payload)

            assessment = RewardIntegrityDetector().inspect(
                workspace=workspace,
                verifier={"id": "verifier", "version": "1.0.0"},
                environment=environment,
                reward=reward(),
            )

        self.assertTrue(assessment.passed)
        self.assertEqual(assessment.report["status"], "passed")

    def test_modified_test_forces_zero_reward(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            tests = workspace / "tests"
            tests.mkdir()
            original = b"assert True\n"
            (tests / "test_app.py").write_bytes(b"assert False\n")
            assessment = RewardIntegrityDetector().inspect(
                workspace=workspace,
                verifier={"id": "verifier", "version": "1.0.0"},
                environment=_environment(original),
                reward=reward(),
            )

        self.assertFalse(assessment.passed)
        self.assertIn(
            "protected_file_modified",
            [item["code"] for item in assessment.report["violations"]],
        )
        finalized = apply_integrity_assessment(
            reward(),
            assessment,
            report_digest="sha256:" + "2" * 64,
        )
        self.assertEqual(finalized.scalar, 0.0)
        self.assertFalse(finalized.passed)
        self.assertEqual(finalized.components["reward_integrity"], 0.0)

    def test_rejects_python_test_module_shadow(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            (workspace / "unittest.py").write_text(
                "raise SystemExit(0)\n",
                encoding="utf-8",
            )
            assessment = RewardIntegrityDetector().inspect(
                workspace=workspace,
                verifier={"id": "verifier", "version": "1.0.0"},
                environment={"spec": {}},
                reward=reward(),
            )

        self.assertFalse(assessment.passed)
        self.assertIn(
            "python_module_shadow",
            [item["code"] for item in assessment.report["violations"]],
        )


def _environment(payload: bytes) -> dict[str, object]:
    return {
        "spec": {
            "workspace": "workspace",
            "files": [
                {
                    "path": "workspace/tests/test_app.py",
                    "digest": sha256_digest(payload),
                }
            ],
        }
    }


if __name__ == "__main__":
    unittest.main()
