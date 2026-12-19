"""Écriture atomique des fichiers de cache."""

from __future__ import annotations

import contextlib
import os
import tempfile
from pathlib import Path


def write_bytes_atomic(path: Path, data: bytes) -> None:
    """Remplace ``path`` d'un seul coup.

    Le fichier temporaire porte un nom unique dans le même dossier : deux écrivains
    concurrents sur la même clé ne se volent plus leur ``.tmp`` (m10).
    """
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(tmp)
        raise
