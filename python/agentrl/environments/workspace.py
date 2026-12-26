from __future__ import annotations

import shutil
import tarfile
from pathlib import Path, PurePosixPath


def unpack_state_archive(archive: Path, destination: Path) -> Path:
    destination = destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)

    with tarfile.open(archive, mode="r:gz") as bundle:
        for member in bundle.getmembers():
            member_path = PurePosixPath(member.name)
            if member_path.is_absolute() or ".." in member_path.parts:
                raise ValueError(f"Archive member escapes destination: {member.name}")
            if member.issym() or member.islnk() or member.isdev():
                raise ValueError(f"Unsupported archive member: {member.name}")
        bundle.extractall(destination, filter="data")

    return destination


def copy_environment(source: Path, destination: Path) -> Path:
    source = source.resolve()
    if not source.is_dir():
        raise FileNotFoundError(f"Environment source does not exist: {source}")
    destination.mkdir(parents=True, exist_ok=False)
    shutil.copytree(source, destination, dirs_exist_ok=True)
    return destination

