from __future__ import annotations

import io
import tarfile
import tempfile
import unittest
from pathlib import Path

from agentrl.environments.workspace import unpack_state_archive


class WorkspaceTests(unittest.TestCase):
    def test_rejects_archive_path_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / "bad.tar.gz"
            with tarfile.open(archive, "w:gz") as bundle:
                info = tarfile.TarInfo("../escape.txt")
                payload = b"unsafe"
                info.size = len(payload)
                bundle.addfile(info, io.BytesIO(payload))

            with self.assertRaises(ValueError):
                unpack_state_archive(archive, root / "workspace")


if __name__ == "__main__":
    unittest.main()

