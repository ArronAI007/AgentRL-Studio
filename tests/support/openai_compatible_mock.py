from __future__ import annotations

import argparse
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any


class Handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        length = int(self.headers.get("content-length", "0"))
        payload = json.loads(self.rfile.read(length) or b"{}")
        messages = payload.get("messages", [])
        has_tool_result = any(message.get("role") == "tool" for message in messages)
        if not payload.get("stream", False):
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(
                json.dumps(
                    {
                        "id": "chatcmpl-agentrl-mock",
                        "object": "chat.completion",
                        "created": int(time.time()),
                        "model": payload.get("model", "qwen2.5-coder"),
                        "choices": [
                            {
                                "index": 0,
                                "message": {
                                    "role": "assistant",
                                    "content": "AgentRL mock response.",
                                },
                                "finish_reason": "stop",
                            }
                        ],
                        "usage": {
                            "prompt_tokens": 40,
                            "completion_tokens": 8,
                            "total_tokens": 48,
                        },
                    }
                ).encode()
            )
            return

        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("cache-control", "no-cache")
        self.end_headers()

        if has_tool_result:
            self._text_response("Calculator division repaired and verified.")
        else:
            command = (
                "python3 -c \"from pathlib import Path; "
                "p=Path('calculator.py'); "
                "s=p.read_text(); "
                "p.write_text(s.replace('return left // right','return left / right'))\""
            )
            self._tool_call_response(command)
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()

    def log_message(self, format: str, *args: object) -> None:
        print(f"[mock-openai] {format % args}", flush=True)

    def _base_chunk(self, delta: dict[str, Any] | None) -> dict[str, Any]:
        return {
            "id": "chatcmpl-agentrl-mock",
            "object": "chat.completion.chunk",
            "created": int(time.time()),
            "model": "qwen2.5-coder",
            "choices": (
                []
                if delta is None
                else [
                    {
                        "index": 0,
                        "delta": delta,
                        "finish_reason": None,
                    }
                ]
            ),
        }

    def _write_chunk(self, chunk: dict[str, Any]) -> None:
        self.wfile.write(
            f"data: {json.dumps(chunk, separators=(',', ':'))}\n\n".encode()
        )
        self.wfile.flush()

    def _tool_call_response(self, command: str) -> None:
        self._write_chunk(
            {
                **self._base_chunk(
                    {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [
                            {
                                "index": 0,
                                "id": "call_agentrl_calculator",
                                "type": "function",
                                "function": {"name": "bash", "arguments": ""},
                            }
                        ],
                    }
                )
            }
        )
        self._write_chunk(
            self._base_chunk(
                {
                    "tool_calls": [
                        {
                            "index": 0,
                            "function": {
                                "arguments": json.dumps(
                                    {"command": command},
                                    separators=(",", ":"),
                                )
                            },
                        }
                    ]
                }
            )
        )
        finish = self._base_chunk(None)
        finish["choices"] = [
            {"index": 0, "delta": {}, "finish_reason": "tool_calls"}
        ]
        self._write_chunk(finish)
        self._write_usage()

    def _text_response(self, text: str) -> None:
        self._write_chunk(
            self._base_chunk({"role": "assistant", "content": ""})
        )
        self._write_chunk(self._base_chunk({"content": text}))
        finish = self._base_chunk(None)
        finish["choices"] = [
            {"index": 0, "delta": {}, "finish_reason": "stop"}
        ]
        self._write_chunk(finish)
        self._write_usage()

    def _write_usage(self) -> None:
        usage = self._base_chunk(None)
        usage["usage"] = {
            "prompt_tokens": 40,
            "completion_tokens": 12,
            "total_tokens": 52,
        }
        self._write_chunk(usage)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    print(f"[mock-openai] listening on 0.0.0.0:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
