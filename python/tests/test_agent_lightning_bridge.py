from __future__ import annotations

import unittest

from agentrl.adapters.agent_lightning_http import (
    _prompt,
    _validate_config,
)


class AgentLightningBridgeTests(unittest.TestCase):
    def test_validates_required_gateway_configuration(self) -> None:
        issues = _validate_config(
            {
                "serverUrl": "http://agent-lightning:8080",
                "modelName": "qwen2.5-coder",
                "upstreamEndpoint": "http://vllm:8000/v1",
            }
        )

        self.assertEqual(issues, [])

    def test_rejects_credentials_embedded_in_urls(self) -> None:
        issues = _validate_config(
            {
                "serverUrl": "http://user:secret@agent-lightning:8080",
                "modelName": "qwen2.5-coder",
                "upstreamEndpoint": "not-a-url",
            }
        )

        self.assertTrue(any("embedded credentials" in issue.message for issue in issues))
        self.assertTrue(any("HTTP(S) URL" in issue.message for issue in issues))

    def test_builds_prompt_from_dataset_provenance(self) -> None:
        prompt = _prompt(
            {
                "episode": {"episodeId": "ep_1", "taskId": "task_1"},
                "provenance": {"rolloutInput": {"number": 7}},
            }
        )

        self.assertIn("task_1", prompt)
        self.assertIn('"number": 7', prompt)

    def test_rejects_persisted_gateway_credentials(self) -> None:
        issues = _validate_config(
            {
                "serverUrl": "http://agent-lightning:8080",
                "serverKey": "should-not-be-in-recipe",
                "modelName": "qwen2.5-coder",
                "upstreamEndpoint": "http://vllm:8000/v1",
            }
        )

        self.assertEqual(
            [issue.path for issue in issues],
            ["backend.config.serverKey"],
        )


if __name__ == "__main__":
    unittest.main()
