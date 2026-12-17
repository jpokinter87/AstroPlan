"""Tests unitaires pour le système de versioning automatique (scripts/bump_version.py)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from scripts.bump_version import (
    apply_bump,
    compute_next_version,
    detect_bump_level,
    read_pyproject_version,
)


def test_detect_bump_level_conventional_commits() -> None:
    assert detect_bump_level("feat(planner): add 3-target mode") == (
        "minor",
        "[planner] add 3-target mode",
    )
    assert detect_bump_level("fix: disable flip for smartscopes") == (
        "patch",
        "disable flip for smartscopes",
    )
    assert detect_bump_level("perf(astronomy): vectorize altaz")[0] == "patch"
    assert detect_bump_level("feat!: new API v2")[0] == "major"
    assert detect_bump_level("fix: foo\n\nBREAKING CHANGE: removed bar")[0] == "major"
    assert detect_bump_level("docs: update README")[0] == "none"
    assert detect_bump_level("chore(release): v0.2.0")[0] == "none"
    assert detect_bump_level("test: add unit tests")[0] == "none"


def test_compute_next_version() -> None:
    assert compute_next_version("0.1.0", "patch") == "0.1.1"
    assert compute_next_version("0.1.4", "minor") == "0.2.0"
    assert compute_next_version("0.2.3", "major") == "1.0.0"
    assert compute_next_version("0.2.3", "none") == "0.2.3"


def test_apply_bump_updates_pyproject_package_and_changelog(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        '[project]\nname = "astroplan"\nversion = "0.1.0"\n', encoding="utf-8"
    )
    fe = tmp_path / "frontend"
    fe.mkdir()
    (fe / "package.json").write_text('{"name": "astroplan-frontend", "version": "0.1.0"}\n')
    mob = tmp_path / "mobile"
    mob.mkdir()
    (mob / "package.json").write_text('{"name": "astroplan-mobile", "version": "0.1.0"}\n')

    old_v, new_v = apply_bump(
        tmp_path,
        level="minor",
        summary="Ajout des smartscopes Pro",
        entry_date=date(2026, 11, 28),
    )
    assert (old_v, new_v) == ("0.1.0", "0.2.0")
    assert read_pyproject_version(tmp_path / "pyproject.toml") == "0.2.0"
    assert json.loads((fe / "package.json").read_text())["version"] == "0.2.0"
    assert json.loads((mob / "package.json").read_text())["version"] == "0.2.0"

    changelog = (tmp_path / "CHANGELOG.md").read_text(encoding="utf-8")
    assert "| **0.2.0** | 2026-11-28 | Ajout des smartscopes Pro |" in changelog

    # Second bump (patch) doit s'insérer AU-DESSUS de 0.2.0
    _, new_v2 = apply_bump(
        tmp_path,
        level="patch",
        summary="Correction méridien",
        entry_date=date(2026, 11, 29),
    )
    assert new_v2 == "0.2.1"
    changelog2 = (tmp_path / "CHANGELOG.md").read_text(encoding="utf-8")
    assert changelog2.index("**0.2.1**") < changelog2.index("**0.2.0**")
