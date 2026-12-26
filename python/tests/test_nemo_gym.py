from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agentrl.environments.nemo_gym import import_nemo_gym_environment


class NeMoGymEnvironmentTests(unittest.TestCase):
    def test_imports_manifest_with_file_provenance(self) -> None:
        repository = Path(__file__).resolve().parents[2]
        environment = import_nemo_gym_environment(
            repository / "examples/nemo-gym/calculator",
            project_id="prj_local",
            created_by="operator",
            source="examples/nemo-gym/calculator",
        )

        self.assertEqual(environment.id, "env_nemo_gym_calculator_0_1_0")
        self.assertEqual(environment.provider, "nemo_gym")
        self.assertEqual(environment.spec["integrationProfile"], "custom-gym-verifier")
        self.assertEqual(environment.spec["datasets"][0]["name"], "calculator")
        self.assertTrue(
            any(
                item["path"] == "datasets/train.jsonl"
                for item in environment.spec["files"]
            )
        )

    def test_rejects_missing_dataset_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "manifest.yaml").write_text(
                _manifest('jsonl_fpath: missing.jsonl'),
                encoding="utf-8",
            )

            with self.assertRaises(FileNotFoundError):
                import_nemo_gym_environment(
                    root,
                    project_id="project",
                    created_by="operator",
                )

    def test_rejects_symlinked_dataset(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            outside = root.parent / "outside-agentrl-nemo.jsonl"
            outside.write_text("{}\n", encoding="utf-8")
            dataset = root / "train.jsonl"
            dataset.symlink_to(outside)
            (root / "manifest.yaml").write_text(
                _manifest("jsonl_fpath: train.jsonl"),
                encoding="utf-8",
            )

            with self.assertRaises(ValueError):
                import_nemo_gym_environment(
                    root,
                    project_id="project",
                    created_by="operator",
                )

    def test_resolves_repository_relative_dataset_path(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            repository = Path(directory)
            (repository / ".git").mkdir()
            manifest_root = repository / "benchmarks/demo"
            data_root = manifest_root / "data"
            data_root.mkdir(parents=True)
            (data_root / "train.jsonl").write_text("{}\n", encoding="utf-8")
            (manifest_root / "manifest.yaml").write_text(
                _manifest("jsonl_fpath: benchmarks/demo/data/train.jsonl"),
                encoding="utf-8",
            )

            environment = import_nemo_gym_environment(
                manifest_root,
                project_id="project",
                created_by="operator",
            )

        self.assertIn(
            "benchmarks/demo/data/train.jsonl",
            [item["path"] for item in environment.spec["files"]],
        )


def _manifest(dataset_path: str) -> str:
    return f"""name: fixture
version: 0.1.0
kind: environment
integration_profile: external-agent-loop
description: fixture
capabilities:
  - reasoning
domains:
  - mathematics
requirements:
  gpu: false
  network: no-network
reward:
  range: [0, 1]
  higher_is_better: true
datasets:
  - name: fixture
    type: train
    {dataset_path}
"""


if __name__ == "__main__":
    unittest.main()
