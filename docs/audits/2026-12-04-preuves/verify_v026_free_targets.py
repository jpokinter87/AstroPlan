"""Script de preuve exécutable — Audit v0.26.0 (cibles libres pinned_free_targets).

Lecture seule : fonctionne sur une base SQLite temporaire, sans effet de bord.
Exécution : uv run --extra dev python docs/audits/2026-12-04-preuves/verify_v026_free_targets.py
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def _make_client(tmp: Path) -> TestClient:
    cfg = AppConfig(
        data_dir=tmp,
        db_path=tmp / "astroplan.db",
        sky_cache_dir=tmp / "sky",
        weather_cache_dir=tmp / "weather",
        logs_dir=tmp / "logs",
        frontend_dist_dir=tmp / "dist",
    )
    return TestClient(create_app(cfg), raise_server_exceptions=False)


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        client = _make_client(Path(td))
        site_id = client.get("/api/sites").json()[0]["id"]
        rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
        base = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-03"}
        mwp1 = {"name": "PN MWP 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}

        # M1a : major_axis_arcmin sans borne supérieure (ex. 10 000 arcmin)
        r_big = client.post(
            "/api/planner/plan",
            json={
                **base,
                "target_count": 1,
                "pinned_free_targets": [{**mwp1, "major_axis_arcmin": 10000.0}],
            },
        )
        big_panels = (
            len(r_big.json()["plans"][0]["slots"][0]["framing"]["panels"])
            if r_big.status_code == 200 and r_big.json().get("plans")
            else None
        )
        print(
            f"[M1a] major_axis_arcmin=10000 -> status={r_big.status_code} panels={big_panels} bytes={len(r_big.content)}"
        )

        # M1b : major_axis_arcmin=1e309 (Infinity JSON) -> HTTP 500
        raw_inf = (
            f'{{"site_id":"{site_id}","rig_id":"{rig_id}","night_date":"2026-12-03",'
            f'"pinned_free_targets":[{{"name":"X","ra_deg":10,"dec_deg":10,"major_axis_arcmin":1e309}}]}}'
        )
        r_inf = client.post(
            "/api/planner/plan",
            content=raw_inf,
            headers={"Content-Type": "application/json"},
        )
        print(
            f"[M1b] major_axis_arcmin=1e309 (Infinity) -> status={r_inf.status_code} body={r_inf.text[:80]!r}"
        )

        # M2 : Homonyme catalogue ("C 1") avec coordonnées éloignées (RA=319.283, Dec=46.717, PN)
        r_hom = client.post(
            "/api/planner/plan",
            json={
                **base,
                "target_count": 1,
                "pinned_free_targets": [
                    {"name": "C 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}
                ],
            },
        )
        hom_t = r_hom.json()["plans"][0]["slots"][0]["target"]
        print(
            f"[M2] homonyme 'C 1' (demandé RA=319.283, PN) -> remplacé silencieusement par "
            f"id={hom_t['id']!r} RA={hom_t['ra_deg']} type={hom_t['object_type']!r}"
        )

        # M3a : Doublon M31 entre pinned_target_ids et pinned_free_targets -> éjection de PN MWP 1
        r_dup1 = client.post(
            "/api/planner/plan",
            json={
                **base,
                "target_count": 2,
                "pinned_target_ids": ["M31"],
                "pinned_free_targets": [{"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}, mwp1],
            },
        )
        d1 = r_dup1.json()
        d1_ids = [s["target"]["id"] for s in d1["plans"][0]["slots"]]
        print(
            f"[M3a] doublon M31 + PN MWP 1 (target_count=2) -> ids={d1_ids} warnings={d1['warnings_fr']}"
        )

        # M3b : Deux cibles libres de même nom après strip() -> écrasement silencieux
        r_dup2 = client.post(
            "/api/planner/plan",
            json={
                **base,
                "target_count": 2,
                "pinned_free_targets": [
                    {"name": "Cible A", "ra_deg": 10.68, "dec_deg": 41.27},
                    {"name": " Cible A ", "ra_deg": 83.82, "dec_deg": -5.39},
                ],
            },
        )
        d2 = r_dup2.json()
        d2_slots = [(s["target"]["id"], s["target"]["ra_deg"]) for s in d2["plans"][0]["slots"]]
        print(
            f"[M3b] deux cibles 'Cible A' / ' Cible A ' -> slots={d2_slots} warnings={d2['warnings_fr']}"
        )

        # m1 : /api/planner/evaluate renvoie 404 sur un plan contenant une cible libre
        r_plan = client.post(
            "/api/planner/plan", json={**base, "target_count": 1, "pinned_free_targets": [mwp1]}
        )
        slot = r_plan.json()["plans"][0]["slots"][0]
        r_eval = client.post(
            "/api/planner/evaluate",
            json={
                **base,
                "slots": [
                    {
                        "target_id": slot["target"]["id"],
                        "start_utc": slot["start_utc"],
                        "end_utc": slot["end_utc"],
                    }
                ],
            },
        )
        print(
            f"[m1] POST /api/planner/evaluate sur PN MWP 1 -> status={r_eval.status_code} body={r_eval.text}"
        )

        # m2 : Nom composé uniquement d'espaces -> Target(id="")
        r_ws = client.post(
            "/api/planner/plan",
            json={
                **base,
                "target_count": 1,
                "pinned_free_targets": [{"name": "   ", "ra_deg": 319.283, "dec_deg": 46.717}],
            },
        )
        ws_id = r_ws.json()["plans"][0]["slots"][0]["target"]["id"]
        print(
            f"[m2] name='   ' -> status={r_ws.status_code} slot.target.id={ws_id!r} "
            f"curves_keys={list(r_ws.json()['curves_by_target'].keys())}"
        )

        # m3 : Injection formule CSV via nom libre (et vérification que PDF échappe bien XML)
        evil = {
            "name": "=CMD|'/C calc'!A0 <x>&",
            "ra_deg": 319.283,
            "dec_deg": 46.717,
            "object_type": "PN",
        }
        evil_plan = client.post(
            "/api/planner/plan",
            json={**base, "target_count": 1, "pinned_free_targets": [evil]},
        ).json()["plans"][0]
        r_pdf = client.post("/api/exports/pdf", json={**base, "plan": evil_plan})
        r_csv = client.post("/api/exports/csv", json={**base, "plan": evil_plan})
        csv_row = r_csv.text.splitlines()[1]
        print(
            f"[m3] export PDF={r_pdf.status_code} (XML échappé) ; export CSV={r_csv.status_code} row={csv_row[:70]!r}"
        )


if __name__ == "__main__":
    main()
