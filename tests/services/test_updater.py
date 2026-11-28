"""Tests unitaires pour le versioning automatique et le service de mise à jour Git."""

from __future__ import annotations

import subprocess
from pathlib import Path

from astroplan import __version__, get_app_version
from astroplan.services.updater import (
    UpdateCheckStatus,
    UpdateService,
    _extract_github_slug,
    is_newer_version,
)


def test_version_reads_from_pyproject() -> None:
    assert __version__ == get_app_version()
    parts = __version__.split(".")
    assert len(parts) == 3 and all(p.isdigit() for p in parts)


def test_version_comparison_and_slug_extraction() -> None:
    assert is_newer_version("0.2.0", "0.1.0") is True
    assert is_newer_version("0.1.0", "0.1.0") is False
    assert is_newer_version("0.0.9", "0.1.0") is False
    assert is_newer_version(None, "0.1.0") is False
    assert _extract_github_slug("git@github.com:jpok/AstroPlan.git") == "jpok/AstroPlan"
    assert _extract_github_slug("https://github.com/jpok/AstroPlan.git") == "jpok/AstroPlan"


def test_updater_unconfigured_without_remote(tmp_path: Path) -> None:
    subprocess.run(["git", "init", "-b", "main"], cwd=tmp_path, check=True, capture_output=True)
    svc = UpdateService(project_root=tmp_path)
    info = svc.check_version()
    assert info.status == UpdateCheckStatus.UNCONFIGURED
    assert info.update_available is False


def test_updater_detects_new_version_from_local_bare_remote(tmp_path: Path) -> None:
    bare = tmp_path / "origin.git"
    work = tmp_path / "repo"
    peer = tmp_path / "peer"

    subprocess.run(
        ["git", "init", "--bare", "-b", "main", str(bare)], check=True, capture_output=True
    )
    subprocess.run(["git", "init", "-b", "main", str(work)], check=True, capture_output=True)
    for key, val in [("user.name", "Test"), ("user.email", "test@example.com")]:
        subprocess.run(["git", "config", key, val], cwd=work, check=True)

    (work / "pyproject.toml").write_text('[project]\nname = "astroplan"\nversion = "0.1.0"\n')
    subprocess.run(["git", "add", "."], cwd=work, check=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=work, check=True, capture_output=True)
    subprocess.run(["git", "remote", "add", "origin", str(bare)], cwd=work, check=True)
    subprocess.run(
        ["git", "push", "-u", "origin", "main"], cwd=work, check=True, capture_output=True
    )

    # Un second clone pousse la v0.2.0 sur origin/main
    subprocess.run(["git", "clone", str(bare), str(peer)], check=True, capture_output=True)
    for key, val in [("user.name", "Test"), ("user.email", "test@example.com")]:
        subprocess.run(["git", "config", key, val], cwd=peer, check=True)
    (peer / "pyproject.toml").write_text('[project]\nname = "astroplan"\nversion = "0.2.0"\n')
    subprocess.run(["git", "add", "."], cwd=peer, check=True)
    subprocess.run(
        ["git", "commit", "-m", "chore: bump to 0.2.0"], cwd=peer, check=True, capture_output=True
    )
    subprocess.run(["git", "push", "origin", "main"], cwd=peer, check=True, capture_output=True)

    svc = UpdateService(project_root=work)
    info = svc.check_version()
    assert info.status == UpdateCheckStatus.UPDATE_AVAILABLE
    assert info.update_available is True
    assert info.latest_version == "0.2.0"
    assert info.commits_behind == 1
    assert any("0.2.0" in m for m in info.commit_messages)

    # Arbre sale -> refus propre
    (work / "dirty.txt").write_text("untracked")
    refused = svc.apply_update()
    assert refused.success is False
    assert "non committées" in refused.message_fr
    (work / "dirty.txt").unlink()

    # Arbre propre -> pull --ff-only réussi
    applied = svc.apply_update()
    assert applied.success is True
    assert applied.restart_required is True
