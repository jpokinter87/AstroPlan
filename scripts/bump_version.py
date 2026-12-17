"""Incrémentation SemVer automatique (pyproject.toml, package.json, CHANGELOG.md).

Convention (Conventional Commits) :
- `feat!:` / `fix!:` / `BREAKING CHANGE` -> major (X+1.0.0)
- `feat`                                 -> minor (x.Y+1.0)
- `fix`, `perf`, `refactor`              -> patch (x.y.Z+1)
- autres (`docs`, `chore`, `test`, `ci`) -> aucun bump automatique

Exemples :
    uv run python scripts/bump_version.py --from-message "fix(planner): ..."
    uv run python scripts/bump_version.py --level minor --summary "Ajout smartscopes Pro"
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tomllib
from datetime import date
from pathlib import Path
from typing import Literal

BumpLevel = Literal["major", "minor", "patch", "none"]

CONVENTIONAL_RE = re.compile(
    r"^(?P<type>[a-z]+)(?:\((?P<scope>[^)]+)\))?(?P<breaking>!)?:\s*(?P<desc>.+)$"
)

PATCH_TYPES = {"fix", "perf", "refactor"}
MINOR_TYPES = {"feat"}


def detect_bump_level(commit_message: str) -> tuple[BumpLevel, str]:
    """Détermine le niveau SemVer et le résumé propre depuis un message Conventional Commits."""
    lines = [ln.strip() for ln in commit_message.strip().splitlines() if ln.strip()]
    if not lines:
        return "none", ""
    subject = lines[0]

    # Ne jamais re-bumper sur un commit de release ou de merge
    if subject.startswith(("chore(release):", "Merge ", "Revert ")):
        return "none", subject

    has_breaking_footer = any(
        ln.startswith("BREAKING CHANGE:") or ln.startswith("BREAKING-CHANGE:") for ln in lines[1:]
    )

    match = CONVENTIONAL_RE.match(subject)
    if not match:
        return "none", subject

    ctype = match.group("type")
    scope = match.group("scope")
    breaking = bool(match.group("breaking")) or has_breaking_footer
    desc = match.group("desc").strip()
    summary = f"[{scope}] {desc}" if scope else desc

    if breaking:
        return "major", summary
    if ctype in MINOR_TYPES:
        return "minor", summary
    if ctype in PATCH_TYPES:
        return "patch", summary
    return "none", summary


def compute_next_version(current: str, level: BumpLevel) -> str:
    """Calcule la version SemVer suivante."""
    parts = current.strip().split(".")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError(f"Version SemVer invalide : {current!r}")
    major, minor, patch = int(parts[0]), int(parts[1]), int(parts[2])
    if level == "major":
        return f"{major + 1}.0.0"
    if level == "minor":
        return f"{major}.{minor + 1}.0"
    if level == "patch":
        return f"{major}.{minor}.{patch + 1}"
    return current


def read_pyproject_version(pyproject_path: Path) -> str:
    data = tomllib.loads(pyproject_path.read_text(encoding="utf-8"))
    ver = data.get("project", {}).get("version")
    if not isinstance(ver, str) or not ver.strip():
        raise ValueError(f"Champ project.version introuvable dans {pyproject_path}")
    return ver.strip()


def write_pyproject_version(pyproject_path: Path, old_ver: str, new_ver: str) -> None:
    content = pyproject_path.read_text(encoding="utf-8")
    pattern = re.compile(rf'^(version\s*=\s*"){re.escape(old_ver)}(")', re.MULTILINE)
    updated, count = pattern.subn(rf"\g<1>{new_ver}\g<2>", content, count=1)
    if count != 1:
        raise ValueError(f'Impossible de remplacer version = "{old_ver}" dans {pyproject_path}')
    pyproject_path.write_text(updated, encoding="utf-8")


def write_package_json_version(pkg_path: Path, new_ver: str) -> None:
    if not pkg_path.is_file():
        return
    data = json.loads(pkg_path.read_text(encoding="utf-8"))
    data["version"] = new_ver
    pkg_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def prepend_changelog_entry(
    changelog_path: Path,
    new_ver: str,
    summary: str,
    entry_date: date | None = None,
) -> None:
    """Insère la nouvelle version en haut du tableau CHANGELOG.md."""
    day_str = (entry_date or date.today()).isoformat()
    safe_summary = summary.replace("|", "\\|").strip() or "Mise à jour"
    new_row = f"| **{new_ver}** | {day_str} | {safe_summary} |"

    if not changelog_path.is_file():
        header = (
            "# Changelog AstroPlan\n\n"
            "Toutes les modifications notables du projet sont documentées ici "
            "(versioning sémantique automatique).\n\n"
            "| Version | Date | Changements |\n"
            "| :--- | :--- | :--- |\n"
            f"{new_row}\n"
        )
        changelog_path.write_text(header, encoding="utf-8")
        return

    lines = changelog_path.read_text(encoding="utf-8").splitlines()
    insert_idx: int | None = None
    for idx, line in enumerate(lines):
        if line.strip().startswith("| :---") or line.strip().startswith("|---"):
            insert_idx = idx + 1
            break

    if insert_idx is None:
        lines.extend(["", "| Version | Date | Changements |", "| :--- | :--- | :--- |", new_row])
    else:
        lines.insert(insert_idx, new_row)
    changelog_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def apply_bump(
    project_root: Path,
    level: BumpLevel,
    summary: str,
    entry_date: date | None = None,
) -> tuple[str, str]:
    """Applique le bump sur pyproject.toml, les package.json frontend/mobile et CHANGELOG.md."""
    pyproject = project_root / "pyproject.toml"
    old_ver = read_pyproject_version(pyproject)
    if level == "none":
        return old_ver, old_ver
    new_ver = compute_next_version(old_ver, level)
    write_pyproject_version(pyproject, old_ver, new_ver)
    for app in ("frontend", "mobile"):
        write_package_json_version(project_root / app / "package.json", new_ver)
    prepend_changelog_entry(project_root / "CHANGELOG.md", new_ver, summary, entry_date=entry_date)
    return old_ver, new_ver


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bump SemVer automatique pour AstroPlan.")
    parser.add_argument(
        "--project-root",
        type=Path,
        default=Path(__file__).resolve().parents[1],
        help="Racine du projet",
    )
    parser.add_argument(
        "--level",
        choices=["major", "minor", "patch"],
        default=None,
        help="Forcer le niveau de bump",
    )
    parser.add_argument(
        "--from-message",
        default=None,
        help="Détecter le niveau et le résumé depuis un message Conventional Commits",
    )
    parser.add_argument("--summary", default="", help="Résumé pour CHANGELOG.md")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Affiche la version cible sans modifier les fichiers",
    )
    args = parser.parse_args(argv)

    summary = args.summary
    level: BumpLevel
    if args.level:
        level = args.level
    elif args.from_message is not None:
        level, detected_summary = detect_bump_level(args.from_message)
        if not summary:
            summary = detected_summary
    else:
        parser.error("Spécifier --level ou --from-message.")

    old_ver = read_pyproject_version(args.project_root / "pyproject.toml")
    if level == "none":
        return 0

    new_ver = compute_next_version(old_ver, level)
    if args.dry_run:
        print(new_ver)
        return 0

    apply_bump(args.project_root, level, summary)
    print(new_ver)
    return 0


if __name__ == "__main__":
    sys.exit(main())
