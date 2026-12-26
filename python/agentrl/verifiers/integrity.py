from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from agentrl.contracts import RewardCheck, RewardVector
from agentrl.digest import sha256_digest

_PROTECTED_ROOTS = {"test", "tests", "verifier", "verifiers"}
_SHADOW_MODULES = {
    "unittest.py",
    "sitecustomize.py",
    "usercustomize.py",
    "pytest.py",
    "conftest.py",
}


@dataclass(frozen=True)
class IntegrityAssessment:
    passed: bool
    report: dict[str, Any]
    check: RewardCheck


class RewardIntegrityDetector:
    """Deterministic checks that prevent common verifier and workspace tampering."""

    def inspect(
        self,
        *,
        workspace: Path,
        verifier: dict[str, Any],
        environment: dict[str, Any],
        reward: RewardVector,
    ) -> IntegrityAssessment:
        protected = _protected_files(environment)
        expected = {
            path: digest
            for path, digest in protected.items()
            if isinstance(path, str) and isinstance(digest, str)
        }
        violations: list[dict[str, str]] = []
        checked_files: list[str] = []

        for relative, expected_digest in sorted(expected.items()):
            candidate = workspace / relative
            if candidate.is_symlink():
                violations.append(
                    {
                        "code": "protected_symlink",
                        "path": relative,
                    }
                )
                continue
            if not candidate.is_file():
                violations.append(
                    {
                        "code": "protected_file_missing",
                        "path": relative,
                    }
                )
                continue
            actual_digest = sha256_digest(candidate.read_bytes())
            checked_files.append(relative)
            if actual_digest != expected_digest:
                violations.append(
                    {
                        "code": "protected_file_modified",
                        "path": relative,
                    }
                )

        for path in sorted(workspace.rglob("*")):
            relative = path.relative_to(workspace).as_posix()
            if path.is_symlink():
                violations.append(
                    {
                        "code": "workspace_symlink",
                        "path": relative,
                    }
                )
                continue
            if path.is_file() and relative in _SHADOW_MODULES:
                violations.append(
                    {
                        "code": "python_module_shadow",
                        "path": relative,
                    }
                )

        if reward.passed and not any(
            check.passed and check.weight > 0 for check in reward.checks
        ):
            violations.append(
                {
                    "code": "reward_without_positive_check",
                    "path": "$.reward.checks",
                }
            )

        passed = not violations
        report = {
            "schemaVersion": "agentrl.reward-integrity/v1",
            "status": "passed" if passed else "violation",
            "checkedFiles": checked_files,
            "worker": {
                "id": verifier.get("id"),
                "version": verifier.get("version"),
            },
            "violations": violations,
        }
        check = RewardCheck(
            id="reward_integrity",
            kind="integrity",
            passed=passed,
            weight=1.0,
            message=(
                "reward integrity checks passed"
                if passed
                else "; ".join(
                    f"{item['code']}:{item['path']}" for item in violations
                )
            ),
        )
        return IntegrityAssessment(passed=passed, report=report, check=check)


def apply_integrity_assessment(
    reward: RewardVector,
    assessment: IntegrityAssessment,
    *,
    report_digest: str,
) -> RewardVector:
    passed = reward.passed and assessment.passed
    scalar = reward.scalar if assessment.passed else 0.0
    components = {
        **reward.components,
        "reward_integrity": 1.0 if assessment.passed else 0.0,
    }
    return reward.model_copy(
        update={
            "scalar": scalar,
            "passed": passed,
            "components": components,
            "checks": [*reward.checks, assessment.check],
            "evidence_refs": [*reward.evidence_refs, report_digest],
        }
    )


def _protected_files(environment: dict[str, Any]) -> dict[str, str]:
    spec = environment.get("spec")
    if not isinstance(spec, dict):
        return {}
    workspace_name = spec.get("workspace")
    if not isinstance(workspace_name, str) or not workspace_name:
        workspace_name = "workspace"
    prefix = f"{workspace_name.rstrip('/')}/"
    files = spec.get("files")
    if not isinstance(files, list):
        return {}

    protected: dict[str, str] = {}
    for item in files:
        if not isinstance(item, dict):
            continue
        path = item.get("path")
        digest = item.get("digest")
        if not isinstance(path, str) or not path.startswith(prefix):
            continue
        if not isinstance(digest, str):
            continue
        relative = path[len(prefix) :]
        if _is_protected_path(relative):
            protected[relative] = digest
    return protected


def _is_protected_path(path: str) -> bool:
    parsed = PurePosixPath(path)
    if parsed.parts and parsed.parts[0] in _PROTECTED_ROOTS:
        return True
    name = parsed.name.lower()
    return name == "conftest.py" or name.startswith("test_") or name.endswith(
        "_test.py"
    )
