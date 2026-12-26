from __future__ import annotations

import json
import os
import signal
import socket
import tempfile
import time
from pathlib import Path
from typing import Any

from agentrl.contracts import Episode, RewardVector
from agentrl.digest import sha256_digest
from agentrl.environments.workspace import unpack_state_archive
from agentrl.jobs.api_client import InternalApiClient
from agentrl.verifiers.command import CommandVerifier
from agentrl.verifiers.integrity import (
    RewardIntegrityDetector,
    apply_integrity_assessment,
)


def attach_reward(episode: Episode, reward: RewardVector) -> Episode:
    if episode.rollout_id != reward.rollout_id:
        raise ValueError("Episode and RewardVector belong to different rollouts")
    return episode.model_copy(update={"reward": reward})


class VerifierWorker:
    def __init__(
        self,
        api: InternalApiClient,
        worker_id: str,
        poll_seconds: float,
    ) -> None:
        self.api = api
        self.worker_id = worker_id
        self.poll_seconds = poll_seconds
        self._running = True

    def stop(self, *_args: object) -> None:
        self._running = False

    def run_forever(self) -> None:
        while self._running:
            processed = self.run_once()
            if not processed and self._running:
                time.sleep(self.poll_seconds)

    def run_once(self) -> bool:
        lease = self.api.claim("verification")
        if lease is None:
            return False

        rollout_id = lease.get("rolloutId")
        if not isinstance(rollout_id, str):
            self.api.fail(
                lease,
                code="missing_rollout_id",
                message="Verification lease did not contain rolloutId",
                retryable=False,
            )
            return True

        self.api.heartbeat(lease)
        completion: dict[str, Any]
        try:
            context = self.api.reward_context(rollout_id)
            episode_digest = context["rollout"].get("episodeDigest")
            if not isinstance(episode_digest, str):
                raise ValueError("Rollout has no episode artifact")
            artifact_digest = context["rollout"].get(
                "finalStateArtifactDigest"
            )
            if not isinstance(artifact_digest, str):
                raise ValueError("Rollout has no final state artifact")
            episode_bytes = self.api.download_artifact(episode_digest)
            if sha256_digest(episode_bytes) != episode_digest:
                raise ValueError("Downloaded episode digest does not match its reference")
            episode = Episode.model_validate_json(episode_bytes)
            if episode.rollout_id != rollout_id:
                raise ValueError("Episode rollout id does not match rollout")
            if not any(
                artifact.digest == artifact_digest
                for artifact in episode.artifacts
            ):
                raise ValueError("Episode does not reference the final state artifact")
            archive = self.api.download_artifact(artifact_digest)
            if sha256_digest(archive) != artifact_digest:
                raise ValueError("Downloaded state digest does not match its reference")
            with tempfile.TemporaryDirectory(prefix="agentrl-verifier-") as raw_root:
                root = Path(raw_root)
                archive_path = root / "state.tar.gz"
                archive_path.write_bytes(archive)
                workspace = root / "workspace"
                unpack_state_archive(archive_path, workspace)
                result = CommandVerifier().verify(
                    rollout_id=rollout_id,
                    verifier=context["verifier"],
                    workspace=workspace,
                )
                assessment = RewardIntegrityDetector().inspect(
                    workspace=workspace,
                    verifier=context["verifier"],
                    environment=context["environment"],
                    reward=result.reward,
                )
                integrity_bytes = json.dumps(
                    assessment.report,
                    sort_keys=True,
                    separators=(",", ":"),
                ).encode("utf-8")
                integrity_receipt = self.api.upload_artifact(
                    integrity_bytes,
                    "application/vnd.agentrl.reward-integrity+json",
                )
                stdout_receipt = self.api.upload_artifact(
                    result.stdout, "text/plain"
                )
                stderr_receipt = self.api.upload_artifact(
                    result.stderr, "text/plain"
                )
                reward = result.reward.model_copy(
                    update={
                        "evidence_refs": [
                            stdout_receipt["digest"],
                            stderr_receipt["digest"],
                            episode_digest,
                            artifact_digest,
                        ]
                    }
                )
                reward = apply_integrity_assessment(
                    reward,
                    assessment,
                    report_digest=integrity_receipt["digest"],
                )
                finalized_episode = attach_reward(episode, reward)
                finalized_episode_bytes = json.dumps(
                    finalized_episode.model_dump(
                        mode="json",
                        by_alias=True,
                        exclude_none=True,
                    ),
                    sort_keys=True,
                    separators=(",", ":"),
                ).encode("utf-8")
                finalized_episode_receipt = self.api.upload_artifact(
                    finalized_episode_bytes,
                    "application/vnd.agentrl.episode+json",
                )
                reward_bytes = json.dumps(
                    reward.model_dump(
                        mode="json",
                        by_alias=True,
                        exclude_none=True,
                    ),
                    sort_keys=True,
                    separators=(",", ":"),
                ).encode("utf-8")
                reward_receipt = self.api.upload_artifact(
                    reward_bytes, "application/vnd.agentrl.reward+json"
                )
                completion = {
                    "rolloutId": rollout_id,
                    "episodeArtifactDigest": finalized_episode_receipt["digest"],
                    "rewardArtifactDigest": reward_receipt["digest"],
                    "reward": reward.scalar,
                    "passed": reward.passed,
                    "integrityStatus": (
                        "passed" if assessment.passed else "violation"
                    ),
                    "integrityReport": assessment.report,
                    "integrityArtifactDigest": integrity_receipt["digest"],
                }
        except Exception as error:
            self.api.fail(
                lease,
                code="verifier_execution_failed",
                message=str(error),
                retryable=isinstance(error, OSError | TimeoutError),
            )
            return True

        try:
            self.api.complete(lease, completion)
        except Exception as error:
            # Leave the lease unacknowledged so pg-boss can redeliver the report.
            print(
                f"[verifier-worker:{self.worker_id}] completion report failed: {error}",
                flush=True,
            )
        return True


def main() -> None:
    api_url = os.environ.get("AGENTRL_API_URL")
    token = os.environ.get("AGENTRL_INTERNAL_TOKEN")
    if not api_url or not token:
        raise SystemExit("AGENTRL_API_URL and AGENTRL_INTERNAL_TOKEN are required")

    worker_id = os.environ.get(
        "AGENTRL_WORKER_ID",
        f"verifier-{socket.gethostname()}-{os.getpid()}",
    )
    poll_ms = max(250, int(os.environ.get("AGENTRL_WORKER_POLL_MS", "1000")))
    worker = VerifierWorker(
        InternalApiClient(api_url, token, worker_id),
        worker_id,
        poll_ms / 1000,
    )
    signal.signal(signal.SIGINT, worker.stop)
    signal.signal(signal.SIGTERM, worker.stop)
    worker.run_forever()
