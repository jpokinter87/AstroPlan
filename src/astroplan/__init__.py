"""AstroPlan — Planificateur de sessions d'astrophotographie."""

from __future__ import annotations

import tomllib
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path


def get_app_version() -> str:
    """Lit la version depuis pyproject.toml (source unique), avec repli sur importlib.metadata."""
    pyproject = Path(__file__).resolve().parents[2] / "pyproject.toml"
    if pyproject.is_file():
        try:
            data = tomllib.loads(pyproject.read_text(encoding="utf-8"))
            project_ver = data.get("project", {}).get("version")
            if isinstance(project_ver, str) and project_ver.strip():
                return project_ver.strip()
        except (OSError, tomllib.TOMLDecodeError):
            pass
    try:
        return version("astroplan")
    except PackageNotFoundError:
        return "0.0.0-dev"


__version__ = get_app_version()
