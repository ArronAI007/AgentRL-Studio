from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agentrl.environments.harbor import import_harbor_environment


class HarborEnvironmentTests(unittest.TestCase):
    def test_import_is_content_addressed_and_readable_by_control_api(self) -> None:
        repository = Path(__file__).resolve().parents[2]
        environment = import_harbor_environment(
            repository / "examples/tasks/calculator",
            project_id="prj_local",
            environment_id="env_calculator",
            version="1.0.0",
            created_by="operator",
            source="examples/tasks/calculator",
        )

        self.assertEqual(environment.provider, "harbor")
        self.assertEqual(environment.spec["taskName"], "Fix calculator edge cases")
        self.assertEqual(
            environment.spec["taskDescription"],
            "Repair the calculator implementation until the deterministic tests pass.",
        )
        self.assertEqual(environment.spec["workspace"], "workspace")
        self.assertTrue(environment.digest.startswith("sha256:"))
        self.assertTrue(
            any(
                item["path"] == "workspace/calculator.py"
                for item in environment.spec["files"]
            )
        )

    def test_derives_environment_id_and_test_timeout(self) -> None:
        repository = Path(__file__).resolve().parents[2]
        environment = import_harbor_environment(
            repository / "examples/harbor-tasks/fix-calculator",
            project_id="prj_local",
            version="1.0.0",
            created_by="operator",
            source="examples/harbor-tasks/fix-calculator",
        )

        self.assertEqual(environment.id, "env_tsk_harbor_calculator_v1_1_0_0")
        self.assertEqual(environment.spec["testTimeoutSeconds"], 120)

    def test_import_rejects_symlinks(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "task.toml").write_text(
                'id="x"\nname="x"\ndescription="x"\nworkspace="workspace"\n'
                'test_command=["true"]\n',
                encoding="utf-8",
            )
            outside = root.parent / "outside-agentrl"
            outside.write_text("secret", encoding="utf-8")
            (root / "workspace").symlink_to(outside, target_is_directory=False)

            with self.assertRaises(ValueError):
                import_harbor_environment(
                    root,
                    project_id="p",
                    environment_id="e",
                    version="1",
                    created_by="operator",
                    source="fixture",
                )


if __name__ == "__main__":
    unittest.main()
