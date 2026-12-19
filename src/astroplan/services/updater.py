"""Vérification de version (Git origin/main & GitHub) et mise à jour locale sécurisée."""

from __future__ import annotations

import os
import re
import subprocess
import threading
import time
import tomllib
from enum import StrEnum
from pathlib import Path

from packaging.version import InvalidVersion, Version
from pydantic import BaseModel, Field

from astroplan import get_app_version


class UpdateCheckStatus(StrEnum):
    UP_TO_DATE = "up_to_date"
    UPDATE_AVAILABLE = "update_available"
    OFFLINE = "offline"
    UNCONFIGURED = "unconfigured"


class VersionInfo(BaseModel):
    current_version: str
    local_commit: str | None = None
    latest_version: str | None = None
    remote_commit: str | None = None
    commits_behind: int = 0
    commit_messages: list[str] = Field(default_factory=list)
    update_available: bool = False
    status: UpdateCheckStatus = UpdateCheckStatus.UNCONFIGURED
    repo_slug: str | None = None
    release_url: str | None = None
    message_fr: str = ""
    from_cache: bool = False


class UpdateApplyResult(BaseModel):
    success: bool
    old_version: str
    new_version: str
    steps: list[str] = Field(default_factory=list)
    restart_required: bool = False
    auto_restart: bool = False
    message_fr: str


def _parse_version_from_toml(text: str) -> str | None:
    try:
        data = tomllib.loads(text)
        ver = data.get("project", {}).get("version")
        return str(ver).strip() if ver else None
    except tomllib.TOMLDecodeError:
        return None


def _extract_github_slug(remote_url: str) -> str | None:
    """Extrait `owner/repo` depuis une URL SSH ou HTTPS GitHub."""
    url = remote_url.strip()
    match = re.search(r"github\.com[:/]([^/\s]+/[^/\s]+?)(?:\.git)?$", url)
    return match.group(1) if match else None


def is_newer_version(candidate: str | None, current: str) -> bool:
    if not candidate:
        return False
    try:
        return Version(candidate) > Version(current)
    except InvalidVersion:
        return False


class UpdateService:
    """Compare la version locale (pyproject.toml) avec origin/main (style DriftApp)."""

    def __init__(self, project_root: Path | None = None, cache_ttl_sec: float = 3600.0) -> None:
        self.project_root = (project_root or Path(__file__).resolve().parents[3]).resolve()
        self.cache_ttl_sec = cache_ttl_sec
        self._cached: tuple[float, VersionInfo] | None = None
        self._apply_lock = threading.Lock()

    def _run_git(self, args: list[str], timeout: float = 10.0) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", *args],
            cwd=self.project_root,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )

    def _get_origin_url(self) -> str | None:
        env_repo = os.environ.get("ASTROPLAN_GITHUB_REPO", "").strip()
        if env_repo:
            return f"https://github.com/{env_repo}.git"
        try:
            res = self._run_git(["remote", "get-url", "origin"], timeout=5.0)
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
        except (subprocess.SubprocessError, OSError):
            pass
        return None

    def _get_local_version(self) -> str:
        pyproject = self.project_root / "pyproject.toml"
        if pyproject.is_file():
            try:
                parsed = _parse_version_from_toml(pyproject.read_text(encoding="utf-8"))
                if parsed:
                    return parsed
            except OSError:
                pass
        return get_app_version()

    def _get_local_commit(self) -> str | None:
        try:
            res = self._run_git(["rev-parse", "--short", "HEAD"], timeout=5.0)
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
        except (subprocess.SubprocessError, OSError):
            pass
        return None

    def check_version(self, force_refresh: bool = False) -> VersionInfo:
        """Vérifie si une mise à jour est disponible (avec cache TTL et résilience hors-ligne)."""
        now = time.time()
        if (
            not force_refresh
            and self._cached is not None
            and (now - self._cached[0]) < self.cache_ttl_sec
        ):
            return self._cached[1].model_copy(update={"from_cache": True})

        current_ver = self._get_local_version()
        local_commit = self._get_local_commit()
        origin_url = self._get_origin_url()

        if not origin_url:
            info = VersionInfo(
                current_version=current_ver,
                local_commit=local_commit,
                status=UpdateCheckStatus.UNCONFIGURED,
                message_fr="Aucun dépôt distant (remote origin) configuré.",
            )
            self._cached = (now, info)
            return info

        slug = _extract_github_slug(origin_url)
        release_url = f"https://github.com/{slug}" if slug else None

        # Fetch origin/main avec timeout court pour ne jamais bloquer hors-ligne
        try:
            fetch = self._run_git(["fetch", "origin", "main"], timeout=10.0)
            fetch_ok = fetch.returncode == 0
        except (subprocess.SubprocessError, OSError):
            fetch_ok = False

        if not fetch_ok:
            info = VersionInfo(
                current_version=current_ver,
                local_commit=local_commit,
                status=UpdateCheckStatus.OFFLINE,
                repo_slug=slug,
                release_url=release_url,
                message_fr="Vérification impossible (hors-ligne ou dépôt distant injoignable).",
            )
            self._cached = (now, info)
            return info

        remote_commit: str | None = None
        commits_behind = 0
        remote_ver: str | None = None
        commit_messages: list[str] = []

        try:
            rc = self._run_git(["rev-parse", "--short", "origin/main"], timeout=5.0)
            if rc.returncode == 0 and rc.stdout.strip():
                remote_commit = rc.stdout.strip()

            cnt = self._run_git(["rev-list", "--count", "HEAD..origin/main"], timeout=5.0)
            if cnt.returncode == 0 and cnt.stdout.strip().isdigit():
                commits_behind = int(cnt.stdout.strip())

            show = self._run_git(["show", "origin/main:pyproject.toml"], timeout=5.0)
            if show.returncode == 0:
                remote_ver = _parse_version_from_toml(show.stdout)

            if commits_behind > 0:
                log = self._run_git(
                    ["log", "--oneline", f"-{min(commits_behind, 10)}", "HEAD..origin/main"],
                    timeout=5.0,
                )
                if log.returncode == 0 and log.stdout.strip():
                    commit_messages = log.stdout.strip().splitlines()
        except (subprocess.SubprocessError, OSError):
            pass

        update_available = commits_behind > 0 and is_newer_version(remote_ver, current_ver)
        if update_available:
            status = UpdateCheckStatus.UPDATE_AVAILABLE
            msg = (
                f"Nouvelle version v{remote_ver} disponible ({commits_behind} commit(s) en avance)."
            )
        else:
            status = UpdateCheckStatus.UP_TO_DATE
            msg = f"AstroPlan est à jour (v{current_ver})."

        info = VersionInfo(
            current_version=current_ver,
            local_commit=local_commit,
            latest_version=remote_ver or current_ver,
            remote_commit=remote_commit,
            commits_behind=commits_behind,
            commit_messages=commit_messages,
            update_available=update_available,
            status=status,
            repo_slug=slug,
            release_url=release_url,
            message_fr=msg,
        )
        self._cached = (now, info)
        return info

    def apply_update(self) -> UpdateApplyResult:
        """Applique une mise à jour locale propre (git pull --ff-only + uv sync + build UI).

        Une seule à la fois (m11) : un second appel pendant la première est refusé.
        """
        if not self._apply_lock.acquire(blocking=False):
            ver = self._get_local_version()
            return UpdateApplyResult(
                success=False,
                old_version=ver,
                new_version=ver,
                message_fr="Une mise à jour est déjà en cours : patientez quelques instants.",
            )
        try:
            return self._apply_update_locked()
        finally:
            self._apply_lock.release()

    def _apply_update_locked(self) -> UpdateApplyResult:
        old_ver = self._get_local_version()
        steps: list[str] = []

        # 1. Vérifier que le dépôt est propre
        status_proc = self._run_git(["status", "--porcelain"], timeout=5.0)
        if status_proc.returncode != 0:
            return UpdateApplyResult(
                success=False,
                old_version=old_ver,
                new_version=old_ver,
                message_fr="Impossible de lire l'état Git du dépôt.",
            )
        if status_proc.stdout.strip():
            return UpdateApplyResult(
                success=False,
                old_version=old_ver,
                new_version=old_ver,
                message_fr=(
                    "Modifications locales non committées détectées : "
                    "mise à jour annulée pour ne rien écraser."
                ),
            )
        steps.append("Arbre Git propre vérifié.")

        # 2. Mémoriser le SHA courant avant le pull
        old_sha_proc = self._run_git(["rev-parse", "HEAD"], timeout=5.0)
        old_sha = old_sha_proc.stdout.strip() if old_sha_proc.returncode == 0 else ""

        # 3. git pull --ff-only
        pull = self._run_git(["pull", "--ff-only", "origin", "main"], timeout=30.0)
        if pull.returncode != 0:
            err = pull.stderr.strip() or pull.stdout.strip() or "Échec git pull --ff-only"
            return UpdateApplyResult(
                success=False,
                old_version=old_ver,
                new_version=old_ver,
                steps=steps,
                message_fr=f"Échec de la mise à jour Git : {err}",
            )
        steps.append("Code mis à jour depuis origin/main.")

        # 4. Liste exacte des fichiers modifiés entre OLD_HEAD et NEW_HEAD après le pull
        new_sha_proc = self._run_git(["rev-parse", "HEAD"], timeout=5.0)
        new_sha = new_sha_proc.stdout.strip() if new_sha_proc.returncode == 0 else ""
        changed_files: list[str] = []
        if old_sha and new_sha and old_sha != new_sha:
            diff_proc = self._run_git(
                ["diff", "--name-only", f"{old_sha}..{new_sha}"], timeout=10.0
            )
            if diff_proc.returncode == 0:
                changed_files = diff_proc.stdout.strip().splitlines()

        new_ver = self._get_local_version()

        def _fail(msg: str) -> UpdateApplyResult:
            # m11 : sans retour arrière, HEAD resterait sur la nouvelle version et la
            # mise à jour inachevée (dépendances, interface) ne serait plus proposée.
            self._cached = None
            version_after = new_ver
            if old_sha and new_sha and old_sha != new_sha:
                reset = self._run_git(["reset", "--hard", old_sha], timeout=30.0)
                if reset.returncode == 0:
                    version_after = old_ver
                    msg += " Version précédente rétablie : la mise à jour peut être relancée."
                else:
                    err = reset.stderr.strip() or f"code {reset.returncode}"
                    msg += f" Retour à la version précédente impossible : {err}"
            return UpdateApplyResult(
                success=False,
                old_version=old_ver,
                new_version=version_after,
                steps=steps,
                message_fr=msg,
            )

        # 5. Synchroniser les dépendances Python si pyproject/uv.lock ont changé
        if any(f in ("pyproject.toml", "uv.lock") for f in changed_files):
            try:
                sync = subprocess.run(
                    ["uv", "sync"],
                    cwd=self.project_root,
                    capture_output=True,
                    text=True,
                    timeout=120,
                    check=False,
                )
            except (subprocess.SubprocessError, OSError) as exc:
                return _fail(f"Échec de `uv sync` : {exc}")
            if sync.returncode != 0:
                err = sync.stderr.strip() or sync.stdout.strip() or f"code {sync.returncode}"
                return _fail(f"Échec de `uv sync` : {err}")
            steps.append("Dépendances Python synchronisées (uv sync).")

        # 6. Installer les dépendances npm (si lockfile/package.json modifié) puis recompiler l'UI
        if any(f.startswith("frontend/") for f in changed_files):
            frontend_dir = self.project_root / "frontend"
            if frontend_dir.is_dir():
                if any(
                    f in ("frontend/package-lock.json", "frontend/package.json")
                    for f in changed_files
                ):
                    try:
                        ci_proc = subprocess.run(
                            ["npm", "ci"],
                            cwd=frontend_dir,
                            capture_output=True,
                            text=True,
                            timeout=180,
                            check=False,
                        )
                    except (subprocess.SubprocessError, OSError) as exc:
                        return _fail(f"Échec de `npm ci` : {exc}")
                    if ci_proc.returncode != 0:
                        err = (
                            ci_proc.stderr.strip()
                            or ci_proc.stdout.strip()
                            or f"code {ci_proc.returncode}"
                        )
                        return _fail(f"Échec de `npm ci` : {err}")
                    steps.append("Dépendances frontend installées (npm ci).")

                try:
                    build = subprocess.run(
                        ["npm", "run", "build"],
                        cwd=frontend_dir,
                        capture_output=True,
                        text=True,
                        timeout=120,
                        check=False,
                    )
                except (subprocess.SubprocessError, OSError) as exc:
                    return _fail(f"Échec de `npm run build` : {exc}")
                if build.returncode != 0:
                    err = build.stderr.strip() or build.stdout.strip() or f"code {build.returncode}"
                    return _fail(f"Échec de `npm run build` : {err}")
                steps.append("Interface web recompilée (npm run build).")

        self._cached = None
        return UpdateApplyResult(
            success=True,
            old_version=old_ver,
            new_version=new_ver,
            steps=steps,
            restart_required=True,
            message_fr=(
                f"Mise à jour terminée (v{old_ver} → v{new_ver}). "
                "Relance `uv run astroplan` pour activer la nouvelle version."
            ),
        )
