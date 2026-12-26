from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class InternalApiError(RuntimeError):
    status: int
    path: str
    body: str

    def __str__(self) -> str:
        return f"Internal API {self.path} returned {self.status}: {self.body}"


class InternalApiClient:
    def __init__(
        self,
        api_url: str,
        token: str,
        worker_id: str,
        timeout_seconds: int = 30,
    ) -> None:
        self.api_url = api_url.rstrip("/")
        self.token = token
        self.worker_id = worker_id
        self.timeout_seconds = timeout_seconds

    def claim(self, kind: str) -> dict[str, Any] | None:
        response = self._json(
            "POST",
            "/v1/internal/jobs/claim",
            {
                "kind": kind,
                "workerId": self.worker_id,
                "leaseSeconds": 900,
            },
        )
        lease = response["lease"]
        return lease if lease is not None else None

    def reward_context(self, rollout_id: str) -> dict[str, Any]:
        return self._json(
            "GET",
            f"/v1/internal/rollouts/{urllib.parse.quote(rollout_id)}/reward",
        )

    def training_context(self, training_run_id: str) -> dict[str, Any]:
        return self._json(
            "GET",
            "/v1/internal/training-runs/"
            f"{urllib.parse.quote(training_run_id)}/execution",
        )

    def upload_artifact(self, content: bytes, media_type: str) -> dict[str, Any]:
        from agentrl.digest import sha256_digest

        digest = sha256_digest(content)
        request = urllib.request.Request(
            f"{self.api_url}/v1/artifacts",
            data=content,
            method="PUT",
            headers=self._headers(
                {
                    "Content-Type": media_type,
                    "X-AgentRL-Digest": digest,
                }
            ),
        )
        with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
            return json.loads(response.read())

    def download_artifact(self, digest: str) -> bytes:
        request = urllib.request.Request(
            f"{self.api_url}/v1/artifacts/{urllib.parse.quote(digest, safe=':')}",
            headers=self._headers(),
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            raise InternalApiError(
                error.code,
                f"/v1/artifacts/{digest}",
                error.read().decode("utf-8", errors="replace"),
            ) from error

    def complete(self, lease: dict[str, Any], result: dict[str, Any]) -> None:
        self._json(
            "POST",
            "/v1/internal/jobs/complete",
            {
                "kind": lease["kind"],
                "leaseId": lease["leaseId"],
                "result": result,
            },
        )

    def fail(
        self,
        lease: dict[str, Any],
        *,
        code: str,
        message: str,
        retryable: bool,
    ) -> None:
        payload: dict[str, Any] = {
            "kind": lease["kind"],
            "leaseId": lease["leaseId"],
            "code": code,
            "message": message,
            "retryable": retryable,
        }
        if lease.get("rolloutId"):
            payload["rolloutId"] = lease["rolloutId"]
        training_run_id = lease.get("trainingRunId") or lease.get("payload", {}).get(
            "trainingRunId"
        )
        if training_run_id:
            payload["trainingRunId"] = training_run_id
        self._json("POST", "/v1/internal/jobs/fail", payload)

    def heartbeat(self, lease: dict[str, Any]) -> None:
        payload: dict[str, Any] = {
            "kind": lease["kind"],
            "leaseId": lease["leaseId"],
            "leaseSeconds": 900,
        }
        if lease.get("rolloutId"):
            payload["rolloutId"] = lease["rolloutId"]
        training_run_id = lease.get("trainingRunId") or lease.get("payload", {}).get(
            "trainingRunId"
        )
        if training_run_id:
            payload["trainingRunId"] = training_run_id
        self._json(
            "POST",
            "/v1/internal/jobs/heartbeat",
            payload,
        )

    def _json(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
    ) -> Any:
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            f"{self.api_url}{path}",
            data=body,
            method=method,
            headers=self._headers(
                {"Content-Type": "application/json"} if body is not None else {}
            ),
        )
        try:
            with urllib.request.urlopen(
                request, timeout=self.timeout_seconds
            ) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            raise InternalApiError(
                error.code,
                path,
                error.read().decode("utf-8", errors="replace"),
            ) from error

    def _headers(
        self, additional: dict[str, str] | None = None
    ) -> dict[str, str]:
        headers = {"X-AgentRL-Internal-Token": self.token}
        if additional:
            headers.update(additional)
        return headers
