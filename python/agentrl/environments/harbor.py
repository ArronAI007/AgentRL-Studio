from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Any

from agentrl.contracts import EnvironmentVersion
from agentrl.digest import content_digest, sha256_digest


def import_harbor_environment(
    path: Path,
    *,
    project_id: str,
    environment_id: str,
    version: str,
    created_by: str,
    source: str | None = None,
) -> EnvironmentVersion:
    root = path.resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Harbor task directory does not exist: {root}")

    task_file = root / "task.toml"
    if not task_file.is_file():
        raise ValueError("Harbor task directory must contain task.toml")
    metadata = tomllib.loads(task_file.read_text(encoding="utf-8"))

    task_id = metadata.get("id")
    name = metadata.get("name")
    description = metadata.get("description")
    workspace = metadata.get("workspace")
    command = metadata.get("test_command", metadata.get("testCommand"))
    required_text = (task_id, name, description, workspace)
    if not all(isinstance(value, str) and value for value in required_text):
        raise ValueError("task.toml requires string fields: id, name, description, workspace")
    if (
        not isinstance(command, list)
        or not command
        or not all(isinstance(part, str) and part for part in command)
    ):
        raise ValueError("task.toml test_command must be a non-empty string list")

    files: list[dict[str, Any]] = []
    for file_path in sorted(root.rglob("*")):
        relative = file_path.relative_to(root).as_posix()
        if any(part == ".git" for part in file_path.relative_to(root).parts):
            continue
        if file_path.is_symlink():
            raise ValueError(f"Harbor task contains unsupported symlink: {relative}")
        if file_path.is_dir():
            continue
        if not file_path.is_file():
            raise ValueError(f"Harbor task contains unsupported entry: {relative}")
        payload = file_path.read_bytes()
        files.append(
            {
                "path": relative,
                "digest": sha256_digest(payload),
                "sizeBytes": len(payload),
            }
        )

    spec: dict[str, Any] = {
        "taskId": task_id,
        "taskFile": "task.toml",
        "workspace": workspace,
        "testCommand": command,
        "files": files,
    }
    resolved_source = source or path.as_posix()
    digest = content_digest(
        {
            "provider": "harbor",
            "source": resolved_source,
            "spec": spec,
        }
    )
    return EnvironmentVersion(
        id=environment_id,
        version=version,
        digest=digest,
        project_id=project_id,
        provider="harbor",
        source=resolved_source,
        spec=spec,
        created_by=created_by,
    )
