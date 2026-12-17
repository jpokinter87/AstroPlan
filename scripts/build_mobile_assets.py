"""Prépare `mobile/public/pyodide/` : Pyodide, les paquets utiles et la roue AstroPlan.

Aucun CDN : tout est embarqué dans l'APK. La distribution Pyodide (≈ 340 Mo) est téléchargée
une seule fois dans `~/.cache/astroplan/`, vérifiée par SHA-256, puis seuls les fichiers utiles
sont copiés.

    uv run python scripts/build_mobile_assets.py
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "mobile" / "public" / "pyodide"
CACHE_DIR = Path.home() / ".cache" / "astroplan"

PYODIDE_VERSION = "314.0.8"
PYODIDE_URL = (
    f"https://github.com/pyodide/pyodide/releases/download/{PYODIDE_VERSION}/"
    f"pyodide-{PYODIDE_VERSION}.tar.bz2"
)
PYODIDE_SHA256 = "ce4ac9b450c22b1cee278ddda7c12ee5b83acb1f967d0675fff189be6739e574"
CORE_FILES = (
    "pyodide.mjs",
    "pyodide.asm.mjs",
    "pyodide.asm.wasm",
    "python_stdlib.zip",
    "pyodide-lock.json",
)
# Dépendances d'AstroPlan fournies par Pyodide (compilées pour WebAssembly).
# Absentes volontairement : uvicorn (serveur PC), timezonefinder (remplacé côté JS).
PYODIDE_PACKAGES = ("astropy", "fastapi", "httpx", "numpy", "packaging", "pillow", "pydantic")
# Roues pures Python hors dépôt Pyodide, aux versions figées dans uv.lock.
PYPI_WHEELS = ("reportlab",)
# Chargées seulement au premier import d'horizon (.xlsx), pour ne pas allonger le démarrage.
ON_DEMAND_WHEELS = ("openpyxl", "et-xmlfile")


def _normalize(name: str) -> str:
    """Nom de paquet normalisé (PEP 503), comme les clés de pyodide-lock.json."""
    return re.sub(r"[-_.]+", "-", name).lower()


def resolve_packages(lock: dict[str, object], roots: tuple[str, ...]) -> list[str]:
    """Paquets du lock Pyodide nécessaires à `roots`, dépendances comprises, triés."""
    packages = lock["packages"]
    assert isinstance(packages, dict)
    seen: set[str] = set()
    todo = [_normalize(r) for r in roots]
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        if name not in packages:
            raise SystemExit(f"Paquet absent de Pyodide {PYODIDE_VERSION} : {name}")
        seen.add(name)
        todo.extend(_normalize(d) for d in packages[name].get("depends", []))
    return sorted(seen)


def locked_wheel(uv_lock: str, name: str) -> tuple[str, str]:
    """URL et SHA-256 de la roue pure Python (`py3-none-any`) de `name` figée dans uv.lock."""
    stem = re.sub(r"[-_.]+", "[-_.]", name)
    m = re.search(
        rf'url = "(https://[^"]+/{stem}-[0-9.]+-(?:py2\.)?py3-none-any\.whl)", '
        r'hash = "sha256:([0-9a-f]+)"',
        uv_lock,
        re.IGNORECASE,
    )
    if m is None:
        raise SystemExit(f"Roue {name} introuvable dans uv.lock")
    return m.group(1), m.group(2)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _download(url: str, dest: Path, sha256: str) -> Path:
    if dest.exists() and _sha256(dest) == sha256:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Téléchargement de {url}")
    tmp = dest.with_suffix(dest.suffix + ".part")
    urllib.request.urlretrieve(url, tmp)  # noqa: S310 (URL https figée ci-dessus)
    if _sha256(tmp) != sha256:
        tmp.unlink()
        raise SystemExit(f"Somme SHA-256 inattendue pour {url}")
    tmp.rename(dest)
    return dest


def _pyodide_dir() -> Path:
    extracted = CACHE_DIR / f"pyodide-{PYODIDE_VERSION}"
    if (extracted / "pyodide-lock.json").exists():
        return extracted
    archive = _download(
        PYODIDE_URL, CACHE_DIR / f"pyodide-{PYODIDE_VERSION}.tar.bz2", PYODIDE_SHA256
    )
    print("Décompression de Pyodide (une seule fois)…")
    with tarfile.open(archive) as tar:
        tar.extractall(CACHE_DIR / "tmp-extract", filter="data")
    shutil.move(CACHE_DIR / "tmp-extract" / "pyodide", extracted)
    shutil.rmtree(CACHE_DIR / "tmp-extract")
    return extracted


def _build_astroplan_wheel(dest: Path) -> str:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            ["uv", "build", "--wheel", "--out-dir", tmp], cwd=ROOT, check=True, capture_output=True
        )
        wheel = next(Path(tmp).glob("astroplan-*.whl"))
        shutil.copy2(wheel, dest / wheel.name)
        return wheel.name


def _copy_locked_wheel(uv_lock: str, name: str) -> str:
    url, sha = locked_wheel(uv_lock, name)
    filename = url.rsplit("/", 1)[1]
    _download(url, CACHE_DIR / "wheels" / filename, sha)
    shutil.copy2(CACHE_DIR / "wheels" / filename, OUT_DIR / filename)
    return filename


def main() -> int:
    src = _pyodide_dir()
    lock = json.loads((src / "pyodide-lock.json").read_text(encoding="utf-8"))
    packages = resolve_packages(lock, PYODIDE_PACKAGES)

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True)
    for name in CORE_FILES:
        shutil.copy2(src / name, OUT_DIR / name)
    for name in packages:
        shutil.copy2(src / lock["packages"][name]["file_name"], OUT_DIR)

    wheels = [_build_astroplan_wheel(OUT_DIR)]
    uv_lock = (ROOT / "uv.lock").read_text(encoding="utf-8")
    wheels += [_copy_locked_wheel(uv_lock, name) for name in PYPI_WHEELS]
    on_demand = [_copy_locked_wheel(uv_lock, name) for name in ON_DEMAND_WHEELS]

    manifest = {
        "pyodide": PYODIDE_VERSION,
        "packages": packages,
        "wheels": wheels,
        "onDemand": on_demand,
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    size_mb = sum(f.stat().st_size for f in OUT_DIR.iterdir()) / 1e6
    print(
        f"{OUT_DIR.relative_to(ROOT)} : {len(packages)} paquets, "
        f"{len(wheels) + len(on_demand)} roues, "
        f"{size_mb:.1f} Mo"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
