"""Tests unitaires pour le versioning automatique et le service de mise à jour Git."""

from __future__ import annotations

import subprocess
import threading
from pathlib import Path
from typing import Any

import pytest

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

    # Arbre propre -> pull --ff-only réussi (sans dépendances cassées dans le dépôt factice)
    applied = svc.apply_update()
    assert applied.success is True
    assert applied.restart_required is True


def test_updater_diff_after_pull_npm_ci_and_build_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """M4 : diff calculé après pull, npm ci si lockfile modifié, échec npm -> success=False."""
    bare = tmp_path / "origin.git"
    work = tmp_path / "repo"
    peer = tmp_path / "peer"

    subprocess.run(
        ["git", "init", "--bare", "-b", "main", str(bare)], check=True, capture_output=True
    )
    subprocess.run(["git", "init", "-b", "main", str(work)], check=True, capture_output=True)
    for key, val in [("user.name", "Test"), ("user.email", "test@example.com")]:
        subprocess.run(["git", "config", key, val], cwd=work, check=True)

    (work / "frontend").mkdir()
    (work / "frontend" / "package-lock.json").write_text("{}\n")
    (work / "frontend" / "app.ts").write_text("export const v = 1;\n")
    subprocess.run(["git", "add", "."], cwd=work, check=True)
    subprocess.run(["git", "commit", "-m", "init"], cwd=work, check=True, capture_output=True)
    subprocess.run(["git", "remote", "add", "origin", str(bare)], cwd=work, check=True)
    subprocess.run(
        ["git", "push", "-u", "origin", "main"], cwd=work, check=True, capture_output=True
    )

    # Peer pousse un changement frontend sans que work n'ait fait `git fetch`
    subprocess.run(["git", "clone", str(bare), str(peer)], check=True, capture_output=True)
    for key, val in [("user.name", "Test"), ("user.email", "test@example.com")]:
        subprocess.run(["git", "config", key, val], cwd=peer, check=True)
    (peer / "frontend" / "package-lock.json").write_text('{"lockfileVersion": 3}\n')
    (peer / "frontend" / "app.ts").write_text("export const v = 2;\n")
    subprocess.run(["git", "add", "."], cwd=peer, check=True)
    subprocess.run(["git", "commit", "-m", "feat: ui"], cwd=peer, check=True, capture_output=True)
    subprocess.run(["git", "push", "origin", "main"], cwd=peer, check=True, capture_output=True)

    real_run = subprocess.run
    npm_calls: list[list[str]] = []

    def fake_run(cmd: list[str], *args: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        if cmd and cmd[0] == "npm":
            npm_calls.append(list(cmd))
            if cmd[:3] == ["npm", "run", "build"]:
                return subprocess.CompletedProcess(cmd, 1, "", "vite build failed")
            return subprocess.CompletedProcess(cmd, 0, "ok", "")
        return real_run(cmd, *args, **kwargs)

    old_head = real_run(
        ["git", "rev-parse", "HEAD"], cwd=work, capture_output=True, text=True, check=True
    ).stdout.strip()
    monkeypatch.setattr("astroplan.services.updater.subprocess.run", fake_run)
    svc = UpdateService(project_root=work)
    res = svc.apply_update()
    assert ["npm", "ci"] in npm_calls
    assert ["npm", "run", "build"] in npm_calls
    assert res.success is False
    assert "vite build failed" in res.message_fr or "build" in res.message_fr.lower()

    # m11 : le dépôt revient sur l'ancien commit, la mise à jour reste donc proposée et rejouable.
    head = real_run(
        ["git", "rev-parse", "HEAD"], cwd=work, capture_output=True, text=True, check=True
    ).stdout.strip()
    assert head == old_head
    assert (work / "frontend" / "app.ts").read_text() == "export const v = 1;\n"
    assert "rétabli" in res.message_fr


def test_updater_refuses_a_second_update_while_one_is_running(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """m11 : deux clics sur MAJ ne lancent pas deux git pull / npm build en parallèle."""
    svc = UpdateService(project_root=tmp_path)
    entered = threading.Event()
    release = threading.Event()

    def slow_git(args: list[str], timeout: float = 10.0) -> subprocess.CompletedProcess[str]:
        entered.set()
        release.wait(5)
        return subprocess.CompletedProcess(["git", *args], 1, "", "stop")

    monkeypatch.setattr(svc, "_run_git", slow_git)
    first = threading.Thread(target=svc.apply_update)
    first.start()
    assert entered.wait(5)
    try:
        second = svc.apply_update()
    finally:
        release.set()
        first.join(5)
    assert second.success is False
    assert "déjà en cours" in second.message_fr
