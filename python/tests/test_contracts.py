from __future__ import annotations

import unittest

from agentrl.contracts import Episode
from agentrl.digest import canonical_json, content_digest


def episode() -> Episode:
    return Episode.model_validate(
        {
            "schemaVersion": "agentrl.episode/v1",
            "episodeId": "ep_1",
            "rolloutId": "rol_1",
            "taskId": "task_1",
            "environmentDigest": "sha256:" + "1" * 64,
            "harness": {
                "id": "harness",
                "version": "1",
                "digest": "sha256:" + "2" * 64,
            },
            "policyModel": {
                "endpointId": "model",
                "provider": "openai-compatible",
                "model": "test-model",
            },
            "calls": [],
            "actions": [],
            "observations": [],
            "signals": {},
            "artifacts": [],
            "finalStateDigest": "sha256:" + "3" * 64,
            "cost": {"amount": 0, "currency": "USD"},
            "timing": {"wallMs": 1, "modelMs": 0, "toolMs": 0},
            "evidenceRefs": [],
            "startedAt": "2026-01-01T00:00:00Z",
            "completedAt": "2026-01-01T00:00:01Z",
        }
    )


class ContractTests(unittest.TestCase):
    def test_episode_uses_platform_schema(self) -> None:
        value = episode()
        self.assertEqual(value.schema_version, "agentrl.episode/v1")
        self.assertEqual(value.policy_model.model, "test-model")

    def test_digest_is_independent_of_key_order(self) -> None:
        self.assertEqual(
            content_digest({"b": 1, "a": 2}),
            content_digest({"a": 2, "b": 1}),
        )
        self.assertEqual(canonical_json({"b": 1, "a": 2}), '{"a":2,"b":1}')
        self.assertEqual(canonical_json({"value": 1.0}), '{"value":1}')
        self.assertEqual(
            content_digest({"a": 2, "nested": {"z": True}, "list": [1.0]}),
            "sha256:6241d4a65794ba88ffaaa948204b6b40cd828ad73f4ab51eb1ea28fb98754ec8",
        )


if __name__ == "__main__":
    unittest.main()
