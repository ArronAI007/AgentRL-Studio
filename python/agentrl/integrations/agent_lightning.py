from __future__ import annotations

import json
import os
import urllib.request
from typing import Any


class AgentRLSingleTurnAgent:
    """Minimal non-streaming Agent Lightning agent used by the local controller."""

    def run(self) -> None:
        base_url = os.environ["AGL_OPENAI_BASE_URL"].rstrip("/")
        event_url = os.environ["AGL_EVENT_URL"]
        api_key = os.environ.get("AGL_KEY", "")
        task_input = json.loads(os.environ.get("AGENTRL_TASK_INPUT", "{}"))
        prompt = str(task_input.get("prompt") or "Complete the task.")
        reward = float(task_input.get("reward", 1.0))

        response = _request_json(
            "POST",
            f"{base_url}/chat/completions",
            {
                "model": os.environ.get("AGENTRL_MODEL_NAME", "agentrl"),
                "messages": [
                    {
                        "role": "system",
                        "content": "You are evaluating an AgentRL Studio task.",
                    },
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0,
                "stream": False,
            },
            api_key,
        )
        assistant_text = _assistant_text(response)
        _request_json(
            "POST",
            event_url,
            {
                "event_type": "reward",
                "data": {
                    "value": reward,
                    "message": assistant_text[:500],
                    "source": "agent-lightning-smoke",
                },
            },
            api_key,
        )


def _request_json(
    method: str,
    url: str,
    payload: dict[str, Any],
    api_key: str,
) -> dict[str, Any]:
    headers = {"content-type": "application/json"}
    if api_key:
        headers["authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        method=method,
        headers=headers,
    )
    with urllib.request.urlopen(request, timeout=300) as response:
        body = response.read()
        return json.loads(body) if body else {}


def _assistant_text(response: dict[str, Any]) -> str:
    choices = response.get("choices", [])
    if not choices or not isinstance(choices[0], dict):
        return ""
    message = choices[0].get("message", {})
    if not isinstance(message, dict):
        return ""
    content = message.get("content", "")
    return content if isinstance(content, str) else json.dumps(content)

