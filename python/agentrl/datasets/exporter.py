from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass

from agentrl.contracts import DatasetRecord, Episode
from agentrl.digest import sha256_digest


@dataclass(frozen=True)
class DatasetExport:
    content: bytes
    digest: str
    episode_digests: list[str]
    record_count: int


def export_episodes(episodes: Iterable[Episode]) -> DatasetExport:
    lines: list[bytes] = []
    episode_digests: list[str] = []
    for episode in sorted(episodes, key=lambda item: item.episode_id):
        record = DatasetRecord(
            episode=episode,
            provenance={
                "taskId": episode.task_id,
                "environmentDigest": episode.environment_digest,
                "harness": episode.harness.model_dump(by_alias=True),
                "policyModel": episode.policy_model.model_dump(by_alias=True),
                "finalStateDigest": episode.final_state_digest,
                "reward": (
                    episode.reward.model_dump(by_alias=True)
                    if episode.reward is not None
                    else None
                ),
            },
        )
        line = json.dumps(
            record.model_dump(mode="json", by_alias=True, exclude_none=True),
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        ).encode("utf-8")
        lines.append(line + b"\n")
        episode_digests.append(sha256_digest(line))

    content = b"".join(lines)
    return DatasetExport(
        content=content,
        digest=sha256_digest(content),
        episode_digests=episode_digests,
        record_count=len(lines),
    )
