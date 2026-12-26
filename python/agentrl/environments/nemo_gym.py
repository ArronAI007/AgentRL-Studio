from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import yaml

from agentrl.contracts import EnvironmentVersion
from agentrl.digest import content_digest, sha256_digest

_KINDS = {"environment", "benchmark"}
_PROFILES = {
    "custom-gym-verifier": ("model_server", "resources_server"),
    "custom-gym-agent-loop": ("model_server",),
    "external-agent-loop": (),
    "external-rollout-driver": ("rollout_driver",),
}
_DATASET_TYPES = {"train", "validation", "example", "benchmark"}
_NETWORK_MODES = {"no-network", "allowlist", "public", "unknown"}


def import_nemo_gym_environment(
    path: Path,
    *,
    project_id: str,
    created_by: str,
    version: str | None = None,
    environment_id: str | None = None,
    source: str | None = None,
) -> EnvironmentVersion:
    manifest_path = _manifest_path(path)
    raw = yaml.safe_load(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("NeMo Gym manifest.yaml must contain a mapping")
    manifest = _json_object(raw)

    name = _required_string(manifest, "name")
    manifest_version = _required_string(manifest, "version")
    resolved_version = version or manifest_version
    kind = _required_string(manifest, "kind")
    if kind not in _KINDS:
        raise ValueError(f"NeMo Gym manifest kind must be one of {sorted(_KINDS)}")
    integration_profile = _required_string(manifest, "integration_profile")
    if integration_profile not in _PROFILES:
        raise ValueError(
            "NeMo Gym integration_profile must be one of "
            f"{sorted(_PROFILES)}"
        )
    description = string_field(manifest, "description")

    for field in _PROFILES[integration_profile]:
        if field not in manifest:
            raise ValueError(
                f"NeMo Gym profile {integration_profile} requires {field}"
            )

    capabilities = _string_list(manifest, "capabilities")
    domains = _string_list(manifest, "domains")
    modality = _string_list(manifest, "modality", required=False)
    requirements = _requirements(manifest.get("requirements"))
    reward = _reward(manifest.get("reward"))

    datasets = _datasets(manifest.get("datasets"))
    harbor_target = manifest.get("harbor_target")
    if harbor_target is None and not datasets:
        raise ValueError("NeMo Gym manifest requires datasets")
    if harbor_target is not None and datasets:
        raise ValueError("NeMo Gym harbor_target manifests must declare no datasets")

    referenced_paths = _referenced_paths(manifest, datasets)
    files = _file_inventory(manifest_path, referenced_paths)
    resolved_source = source or path.as_posix()
    spec: dict[str, Any] = {
        "taskId": f"nemo_gym:{name}",
        "taskName": name,
        "taskDescription": description,
        "manifestVersion": manifest_version,
        "kind": kind,
        "integrationProfile": integration_profile,
        "capabilities": capabilities,
        "domains": domains,
        "modality": modality,
        "requirements": requirements,
        "reward": reward,
        "datasets": datasets,
        "resourcesServer": manifest.get("resources_server"),
        "agentServer": manifest.get("agent_server"),
        "modelServer": manifest.get("model_server"),
        "rolloutDriver": manifest.get("rollout_driver"),
        "harborTarget": harbor_target,
        "files": files,
        "manifest": manifest,
    }
    digest = content_digest(
        {
            "provider": "nemo_gym",
            "source": resolved_source,
            "spec": spec,
        }
    )
    resolved_environment_id = environment_id or (
        f"env_nemo_gym_{_resource_slug(name)}_{_resource_slug(resolved_version)}"
    )
    return EnvironmentVersion(
        id=resolved_environment_id,
        version=resolved_version,
        digest=digest,
        project_id=project_id,
        provider="nemo_gym",
        source=resolved_source,
        spec=spec,
        created_by=created_by,
    )


def string_field(manifest: dict[str, Any], field: str, *, default: str = "") -> str:
    value = manifest.get(field, default)
    if not isinstance(value, str):
        raise ValueError(f"NeMo Gym manifest {field} must be a string")
    return value


def _manifest_path(path: Path) -> Path:
    candidate = path.resolve()
    if candidate.is_file():
        return candidate
    manifest = candidate / "manifest.yaml"
    if not manifest.is_file():
        raise FileNotFoundError(
            "NeMo Gym path must be manifest.yaml or a directory containing it"
        )
    return manifest


def _required_string(manifest: dict[str, Any], field: str) -> str:
    value = manifest.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"NeMo Gym manifest requires string field: {field}")
    return value.strip()


def _string_list(
    manifest: dict[str, Any],
    field: str,
    *,
    required: bool = True,
) -> list[str]:
    value = manifest.get(field)
    if value is None and not required:
        return []
    if not isinstance(value, list) or not all(
        isinstance(item, str) and item.strip() for item in value
    ):
        raise ValueError(f"NeMo Gym manifest {field} must be a string list")
    return list(value)


def _requirements(value: Any) -> dict[str, Any]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValueError("NeMo Gym manifest requirements must be a mapping")
    gpu = value.get("gpu")
    if gpu is not None and not isinstance(gpu, bool) and gpu != "unknown":
        raise ValueError("NeMo Gym requirements.gpu must be boolean or 'unknown'")
    network = value.get("network")
    if network is not None and network not in _NETWORK_MODES:
        raise ValueError(
            f"NeMo Gym requirements.network must be one of {sorted(_NETWORK_MODES)}"
        )
    return dict(value)


def _reward(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("NeMo Gym manifest reward must be a mapping")
    reward_range = value.get("range")
    if (
        not isinstance(reward_range, list)
        or len(reward_range) != 2
        or any(
            isinstance(item, bool) or not isinstance(item, int | float)
            for item in reward_range
        )
        or reward_range[0] > reward_range[1]
    ):
        raise ValueError(
            "NeMo Gym reward.range must be an ordered pair of numbers"
        )
    if not isinstance(value.get("higher_is_better"), bool):
        raise ValueError("NeMo Gym reward.higher_is_better must be a boolean")
    return dict(value)


def _datasets(value: Any) -> list[dict[str, Any]]:
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError("NeMo Gym manifest datasets must be a list")
    datasets: list[dict[str, Any]] = []
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            raise ValueError(f"datasets[{index}] must be a mapping")
        dataset = dict(item)
        _required_string(dataset, "name")
        dataset_type = _required_string(dataset, "type")
        if dataset_type not in _DATASET_TYPES:
            raise ValueError(
                f"datasets[{index}].type must be one of {sorted(_DATASET_TYPES)}"
            )
        _required_string(dataset, "jsonl_fpath")
        if dataset_type == "benchmark" and not _required_string(
            dataset, "prepare_script"
        ):
            raise ValueError(
                f"datasets[{index}] benchmark requires prepare_script"
            )
        datasets.append(dataset)
    return datasets


def _referenced_paths(
    manifest: dict[str, Any],
    datasets: list[dict[str, Any]],
) -> set[str]:
    paths: set[str] = set()
    for dataset in datasets:
        for field in ("jsonl_fpath", "prepare_script", "prompt_config"):
            value = dataset.get(field)
            if isinstance(value, str) and value:
                paths.add(value)
    standard_prompt = manifest.get("standard_prompt_config")
    if isinstance(standard_prompt, str) and standard_prompt:
        paths.add(standard_prompt)
    return paths


def _file_inventory(
    manifest_path: Path,
    referenced_paths: set[str],
) -> list[dict[str, Any]]:
    manifest_root = manifest_path.parent
    repository_root = _repository_root(manifest_root)
    inventory: list[dict[str, Any]] = [
        _file_record(manifest_path, "manifest.yaml")
    ]
    seen = {"manifest.yaml"}
    for value in sorted(referenced_paths):
        relative = Path(value)
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError(f"Unsafe NeMo Gym manifest path: {value}")
        candidates = [manifest_root / relative]
        if repository_root is not None:
            candidates.append(repository_root / relative)
        selected = next(
            (
                candidate
                for candidate in candidates
                if candidate.is_file()
            ),
            None,
        )
        if selected is None:
            raise FileNotFoundError(
                f"NeMo Gym referenced file does not exist: {value}"
            )
        if selected.is_symlink():
            raise ValueError(
                f"NeMo Gym manifest contains unsupported symlink: {value}"
            )
        resolved = selected.resolve()
        allowed_roots = [
            root
            for root in (manifest_root, repository_root)
            if root is not None
        ]
        if not any(resolved.is_relative_to(root.resolve()) for root in allowed_roots):
            raise ValueError(f"NeMo Gym path escapes its source root: {value}")
        normalized = relative.as_posix()
        if normalized not in seen:
            inventory.append(_file_record(resolved, normalized))
            seen.add(normalized)
    return sorted(inventory, key=lambda item: item["path"])


def _file_record(path: Path, relative: str) -> dict[str, Any]:
    if path.is_symlink():
        raise ValueError(f"NeMo Gym manifest contains unsupported symlink: {relative}")
    payload = path.read_bytes()
    return {
        "path": relative,
        "digest": sha256_digest(payload),
        "sizeBytes": len(payload),
    }


def _repository_root(start: Path) -> Path | None:
    for candidate in (start, *start.parents):
        if (candidate / ".git").exists():
            return candidate
    return None


def _json_object(value: Any) -> dict[str, Any]:
    return json.loads(json.dumps(value, default=str))


def _resource_slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")
