"""Test croisé : le moteur Pyodide (application Android) répond comme le PC.

Lancé seulement si les fichiers Pyodide sont prêts (`scripts/build_mobile_assets.py`) et si
Node et les dépendances de `mobile/` sont installés (job CI `mobile`).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from astroplan.api.app import create_app
from astroplan.config import AppConfig

from .scenario import run

ROOT = Path(__file__).resolve().parents[2]
MOBILE = ROOT / "mobile"
NODE = os.environ.get("ASTROPLAN_NODE") or shutil.which("node")

# Écarts admis (lot 0) : astropy 7.2 dans Pyodide contre 8.x sur PC.
TIME_TOLERANCE_S = 2.0
NUMBER_TOLERANCE = 0.15
# Bornes du créneau de pose : franchissements d'horizon, à la même tolérance que les durées (min)
SLOT_TOLERANCE_S = NUMBER_TOLERANCE * 60


def differences(pc: Any, mobile: Any, path: str = "") -> list[str]:
    """Écarts entre deux réponses JSON, aux tolérances près."""
    if isinstance(pc, dict) and isinstance(mobile, dict):
        if pc.keys() != mobile.keys():
            return [f"{path}: clés {sorted(pc.keys() ^ mobile.keys())}"]
        return [d for k in pc for d in differences(pc[k], mobile[k], f"{path}.{k}")]
    if isinstance(pc, list) and isinstance(mobile, list):
        if len(pc) != len(mobile):
            return [f"{path}: {len(pc)} éléments contre {len(mobile)}"]
        return [
            d
            for i, (a, b) in enumerate(zip(pc, mobile, strict=True))
            for d in differences(a, b, f"{path}[{i}]")
        ]
    if isinstance(pc, bool) or isinstance(mobile, bool):
        return [] if pc == mobile else [f"{path}: {pc!r} contre {mobile!r}"]
    if isinstance(pc, int | float) and isinstance(mobile, int | float):
        ok = abs(pc - mobile) <= max(NUMBER_TOLERANCE, abs(pc) * 1e-3)
        return [] if ok else [f"{path}: {pc!r} contre {mobile!r}"]
    if isinstance(pc, str) and isinstance(mobile, str) and pc != mobile:
        try:
            gap = abs((datetime.fromisoformat(pc) - datetime.fromisoformat(mobile)).total_seconds())
        except ValueError:
            return [f"{path}: {pc!r} contre {mobile!r}"]
        limit = SLOT_TOLERANCE_S if ".exposure.slot_" in path else TIME_TOLERANCE_S
        return [] if gap <= limit else [f"{path}: {pc} contre {mobile}"]
    return [] if pc == mobile else [f"{path}: {pc!r} contre {mobile!r}"]


def test_differences_tolerates_small_gaps_only() -> None:
    assert (
        differences(
            {"t": "2026-11-28T20:00:00+00:00", "x": 1.0},
            {"t": "2026-11-28T20:00:01+00:00", "x": 1.1},
        )
        == []
    )
    assert differences({"x": 1.0}, {"x": 2.0}) == [".x: 1.0 contre 2.0"]
    assert differences({"t": "2026-11-28T20:00:00+00:00"}, {"t": "2026-11-28T20:05:00+00:00"})
    assert differences([1, 2], [1]) == [": 2 éléments contre 1"]


@pytest.mark.skipif(
    NODE is None
    or not (MOBILE / "public" / "pyodide" / "manifest.json").exists()
    or not (MOBILE / "node_modules").exists(),
    reason="moteur Pyodide non préparé (scripts/build_mobile_assets.py, npm ci dans mobile/)",
)
async def test_pyodide_engine_answers_like_the_pc(tmp_path: Path) -> None:
    assert NODE is not None
    pc = await run(create_app(AppConfig.for_mobile(tmp_path / "pc"), seed_starter=True))

    proc = subprocess.run(
        [NODE, "scripts/run-python.ts", str(Path(__file__).with_name("scenario.py"))],
        cwd=MOBILE,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr[-2000:]
    mobile = json.loads(proc.stdout.strip().splitlines()[-1])

    gaps = differences(pc, mobile)
    assert not gaps, f"{len(gaps)} écarts, dont : " + " | ".join(gaps[:10])
