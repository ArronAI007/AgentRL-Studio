from __future__ import annotations

import argparse
import json
from pathlib import Path

from agentrl.adapters import (
    AdapterRegistry,
    AgentLightningAdapter,
    AReaLAdapter,
    RLLMAdapter,
    SkyRLAdapter,
    VerlAdapter,
)
from agentrl.contracts import Episode
from agentrl.datasets import export_episodes
from agentrl.environments.harbor import import_harbor_environment
from agentrl.environments.nemo_gym import import_nemo_gym_environment


def main() -> None:
    parser = argparse.ArgumentParser(prog="agentrl")
    subcommands = parser.add_subparsers(dest="command", required=True)

    validate = subcommands.add_parser("validate-episode")
    validate.add_argument("path", type=Path)

    export = subcommands.add_parser("export-episodes")
    export.add_argument("--output", required=True, type=Path)
    export.add_argument("paths", nargs="+", type=Path)

    subcommands.add_parser("adapters")

    harbor = subcommands.add_parser("import-harbor")
    harbor.add_argument("path", type=Path)
    harbor.add_argument("--project-id", required=True)
    harbor.add_argument("--id", dest="environment_id")
    harbor.add_argument("--version", required=True)
    harbor.add_argument("--created-by", required=True)
    harbor.add_argument("--source")
    harbor.add_argument("--output", type=Path)

    nemo_gym = subcommands.add_parser("inspect-nemo-gym")
    nemo_gym.add_argument("path", type=Path)
    nemo_gym.add_argument("--project-id", required=True)
    nemo_gym.add_argument("--id", dest="environment_id")
    nemo_gym.add_argument("--version")
    nemo_gym.add_argument("--created-by", required=True)
    nemo_gym.add_argument("--source")

    arguments = parser.parse_args()
    if arguments.command == "validate-episode":
        episode = Episode.model_validate_json(
            arguments.path.read_text(encoding="utf-8")
        )
        print(
            json.dumps(
                {
                    "valid": True,
                    "episodeId": episode.episode_id,
                    "rolloutId": episode.rollout_id,
                    "actions": len(episode.actions),
                    "observations": len(episode.observations),
                },
                indent=2,
            )
        )
        return

    if arguments.command == "export-episodes":
        episodes = [
            Episode.model_validate_json(path.read_text(encoding="utf-8"))
            for path in arguments.paths
        ]
        export = export_episodes(episodes)
        arguments.output.write_bytes(export.content)
        print(
            json.dumps(
                {
                    "output": str(arguments.output),
                    "digest": export.digest,
                    "records": export.record_count,
                },
                indent=2,
            )
        )
        return

    if arguments.command == "import-harbor":
        environment = import_harbor_environment(
            arguments.path,
            project_id=arguments.project_id,
            environment_id=arguments.environment_id,
            version=arguments.version,
            created_by=arguments.created_by,
            source=arguments.source,
        )
        rendered = json.dumps(
            environment.model_dump(mode="json", by_alias=True),
            indent=2,
        )
        if arguments.output:
            arguments.output.write_text(rendered + "\n", encoding="utf-8")
        else:
            print(rendered)
        return

    if arguments.command == "inspect-nemo-gym":
        environment = import_nemo_gym_environment(
            arguments.path,
            project_id=arguments.project_id,
            environment_id=arguments.environment_id,
            version=arguments.version,
            created_by=arguments.created_by,
            source=arguments.source,
        )
        print(
            json.dumps(
                environment.model_dump(mode="json", by_alias=True),
                indent=2,
            )
        )
        return

    registry = AdapterRegistry()
    registry.register(AgentLightningAdapter())
    registry.register(RLLMAdapter())
    registry.register(VerlAdapter())
    registry.register(SkyRLAdapter())
    registry.register(AReaLAdapter())
    print(json.dumps(registry.descriptors(), indent=2))


if __name__ == "__main__":
    main()
