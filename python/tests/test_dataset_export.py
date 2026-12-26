from __future__ import annotations

import json
import unittest

from agentrl.datasets import export_episodes
from tests.test_contracts import episode


class DatasetExportTests(unittest.TestCase):
    def test_export_is_sorted_and_carries_provenance(self) -> None:
        first = episode()
        second = first.model_copy(update={"episode_id": "ep_0"})
        export = export_episodes([first, second])

        self.assertEqual(export.record_count, 2)
        self.assertEqual(len(export.episode_digests), 2)
        records = [
            json.loads(line)
            for line in export.content.decode("utf-8").splitlines()
        ]
        self.assertEqual(
            [record["episode"]["episodeId"] for record in records],
            ["ep_0", "ep_1"],
        )
        self.assertEqual(
            records[0]["provenance"]["finalStateDigest"],
            first.final_state_digest,
        )


if __name__ == "__main__":
    unittest.main()

