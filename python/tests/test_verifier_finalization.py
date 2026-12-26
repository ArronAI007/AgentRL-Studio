from __future__ import annotations

import unittest

from agentrl.contracts import RewardCheck, RewardVector, VersionedRef
from agentrl.jobs.verifier import attach_reward
from tests.test_contracts import episode


class VerifierFinalizationTests(unittest.TestCase):
    def test_attaches_reward_to_standard_episode(self) -> None:
        source = episode()
        reward = RewardVector(
            rollout_id=source.rollout_id,
            verifier=VersionedRef(
                id="verifier",
                version="1",
                digest="sha256:" + "a" * 64,
            ),
            scalar=1.0,
            passed=True,
            components={"deterministic_tests": 1.0},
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

        finalized = attach_reward(source, reward)

        self.assertIs(finalized.reward, reward)
        self.assertEqual(finalized.episode_id, source.episode_id)

    def test_rejects_cross_rollout_reward(self) -> None:
        source = episode()
        reward = RewardVector(
            rollout_id="rol_other",
            verifier=VersionedRef(
                id="verifier",
                version="1",
                digest="sha256:" + "a" * 64,
            ),
            scalar=1.0,
            passed=True,
            components={},
            checks=[],
            evidence_refs=[],
        )

        with self.assertRaises(ValueError):
            attach_reward(source, reward)


if __name__ == "__main__":
    unittest.main()

