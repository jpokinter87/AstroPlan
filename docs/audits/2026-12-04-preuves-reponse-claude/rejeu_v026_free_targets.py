"""Rejeu des scénarios de verify_v026_free_targets.py (Gemini) après correctifs — round 2.

Le script d'origine suppose des réponses 200 avec plan ; plusieurs scénarios sont désormais
refusés (422/400) : ce rejeu affiche le statut et le détail au lieu de lever une exception.
Lecture seule : base SQLite temporaire.
Exécution : uv run --extra dev python docs/audits/2026-12-04-preuves-reponse-claude/rejeu_v026_free_targets.py
"""

from __future__ import annotations

import csv
import io
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def _client(tmp: Path) -> TestClient:
    cfg = AppConfig(
        data_dir=tmp,
        db_path=tmp / "astroplan.db",
        sky_cache_dir=tmp / "sky",
        weather_cache_dir=tmp / "weather",
        logs_dir=tmp / "logs",
        frontend_dist_dir=tmp / "dist",
    )
    return TestClient(create_app(cfg), raise_server_exceptions=False)


def _detail(r: object) -> str:
    body = r.json()  # type: ignore[attr-defined]
    d = body.get("detail")
    return d if isinstance(d, str) else str(d[0]["type"])


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        c = _client(Path(td))
        site_id = c.get("/api/sites").json()[0]["id"]
        rig_id = c.get("/api/rigs").json()[0]["rig"]["id"]
        base = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-03"}
        mwp1 = {"name": "PN MWP 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}
        plan = "/api/planner/plan"

        r = c.post(plan, json={**base, "pinned_free_targets": [{**mwp1, "major_axis_arcmin": 1e4}]})
        print(f"[M1a] major_axis_arcmin=10000 -> {r.status_code} {_detail(r)}")
        raw = (
            f'{{"site_id":"{site_id}","rig_id":"{rig_id}","night_date":"2026-12-03",'
            '"pinned_free_targets":[{"name":"X","ra_deg":10,"dec_deg":10,"major_axis_arcmin":1e309}]}'
        )
        r = c.post(plan, content=raw, headers={"Content-Type": "application/json"})
        print(f"[M1b] major_axis_arcmin=1e309 -> {r.status_code} {_detail(r)}")

        c1 = {"name": "C 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}
        t = c.post(plan, json={**base, "pinned_free_targets": [c1]}).json()["plans"][0]["slots"][0][
            "target"
        ]
        print(f"[M2] 'C 1' -> id={t['id']!r} RA={t['ra_deg']} type={t['object_type']!r}")
        r = c.post(
            plan,
            json={**base, "pinned_free_targets": [{"name": "M31", "ra_deg": 200, "dec_deg": -30}]},
        )
        print(f"[M2'] 'M31' loin de M31 -> {r.status_code} {_detail(r)}")
        t = c.post(
            plan,
            json={
                **base,
                "pinned_free_targets": [{"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}],
            },
        ).json()["plans"][0]["slots"][0]["target"]
        print(
            f"[M2''] 'M31' à sa position -> fiche catalogue id={t['id']!r} grand axe={t['major_axis_arcmin']}"
        )

        d = c.post(
            plan,
            json={
                **base,
                "target_count": 2,
                "pinned_target_ids": ["M31"],
                "pinned_free_targets": [{"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}, mwp1],
            },
        ).json()
        ids = [s["target"]["id"] for s in d["plans"][0]["slots"]]
        print(f"[M3a] doublon M31 + PN MWP 1 -> ids={ids} warnings={d['warnings_fr']}")
        r = c.post(
            plan,
            json={
                **base,
                "target_count": 2,
                "pinned_free_targets": [
                    {"name": "Cible A", "ra_deg": 10.68, "dec_deg": 41.27},
                    {"name": " Cible A ", "ra_deg": 83.82, "dec_deg": -5.39},
                ],
            },
        )
        print(f"[M3b] 'Cible A' / ' Cible A ' -> {r.status_code} {_detail(r)}")

        slot = c.post(plan, json={**base, "pinned_free_targets": [mwp1]}).json()["plans"][0][
            "slots"
        ][0]
        start = datetime.fromisoformat(slot["start_utc"]) + timedelta(minutes=15)
        r = c.post(
            "/api/planner/evaluate",
            json={
                **base,
                "slots": [
                    {
                        "target_id": "PN MWP 1",
                        "start_utc": start.isoformat(),
                        "end_utc": slot["end_utc"],
                    }
                ],
                "free_targets": [mwp1],
            },
        )
        print(f"[m1] /evaluate PN MWP 1 décalé de 15 min (free_targets) -> {r.status_code}")

        r = c.post(
            plan, json={**base, "pinned_free_targets": [{"name": "   ", "ra_deg": 1, "dec_deg": 1}]}
        )
        print(f"[m2] name='   ' -> {r.status_code} {_detail(r)}")

        evil = {
            "name": "=CMD|'/C calc'!A0 <x>&",
            "ra_deg": 319.283,
            "dec_deg": 46.717,
            "object_type": "PN",
        }
        p = c.post(plan, json={**base, "pinned_free_targets": [evil]}).json()["plans"][0]
        r_pdf = c.post("/api/exports/pdf", json={**base, "plan": p})
        r_csv = c.post("/api/exports/csv", json={**base, "plan": p})
        row = next(csv.DictReader(io.StringIO(r_csv.text)))
        print(
            f"[m3] PDF={r_pdf.status_code} CSV={r_csv.status_code} target_id={row['target_id']!r}"
        )


if __name__ == "__main__":
    main()
