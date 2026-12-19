"""Preuves M3, M4, M5, m2, m4, m5 et m6 (validation API, persistance SQLite et formatage).

Exécution depuis la racine du dépôt :
    uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py
"""

from __future__ import annotations

import asyncio
import json
import tempfile
from pathlib import Path
from unittest.mock import MagicMock

import httpx
from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.catalog.repository import CatalogRepository
from astroplan.config import AppConfig
from astroplan.services.exporter import format_dec_dms, format_ra_hms
from astroplan.services.sky_preview import SkyPreviewService


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        cfg = AppConfig.from_env(data_dir=Path(tmp))
        app = create_app(config=cfg)
        client = TestClient(app, raise_server_exceptions=False)
        headers = {"X-AstroPlan": "1", "Content-Type": "application/json"}

        sites = client.get("/api/sites").json()
        rigs = client.get("/api/rigs").json()
        site_id = sites[0]["id"]
        rot_rig = next(
            (r["rig"] for r in rigs if r["rig"].get("allow_camera_rotation")), rigs[0]["rig"]
        )
        rot_rig_id = rot_rig["id"]

        # --- M4 : datetimes naïfs -> HTTP 500 ---
        print("=== M4 : datetimes naïfs (HTTP 500 au lieu de 422) ===")
        r_eval = client.post(
            "/api/planner/evaluate",
            headers=headers,
            json={
                "site_id": site_id,
                "rig_id": rot_rig_id,
                "night_date": "2026-12-19",
                "slots": [
                    {
                        "target_id": "M42",
                        "start_utc": "2026-12-19T21:00:00",
                        "end_utc": "2026-12-19T23:00:00",
                    }
                ],
            },
        )
        print(f"  POST /api/planner/evaluate (datetime naïf) -> HTTP {r_eval.status_code}")

        plan = client.post(
            "/api/planner/plan",
            headers=headers,
            json={"site_id": site_id, "rig_id": rot_rig_id, "night_date": "2026-12-19"},
        ).json()["plans"][0]
        plan["slots"][0]["start_utc"] = plan["slots"][0]["start_utc"].replace("Z", "").split("+")[0]
        plan["slots"][0]["end_utc"] = plan["slots"][0]["end_utc"].replace("Z", "").split("+")[0]
        r_pdf = client.post(
            "/api/exports/pdf",
            headers=headers,
            json={
                "site_id": site_id,
                "rig_id": rot_rig_id,
                "night_date": "2026-12-19",
                "plan": plan,
            },
        )
        print(f"  POST /api/exports/pdf (datetime naïf)      -> HTTP {r_pdf.status_code}")

        # --- M5 : tri /api/catalog/tonight pour curated_rank >= 1000 ---
        print("\n=== M5 : tri /api/catalog/tonight (curated_rank >= 1000) ===")
        curated = CatalogRepository.load_bundled().list_curated()
        ge_1000 = [t for t in curated if (t.curated_rank or 0) >= 1000]
        print(f"  Cibles curatées rang >= 1000 : {len(ge_1000)} / {len(curated)} (max={max(t.curated_rank or 0 for t in curated)})")
        items = client.get(
            "/api/catalog/tonight",
            params={
                "site_id": site_id,
                "rig_id": rot_rig_id,
                "night_date": "2026-12-19",
                "curated_only": "false",
                "include_unobservable": "false",
                "limit": 2000,
            },
        ).json()["items"]
        uncurated_idx = [i for i, it in enumerate(items) if it["target"]["curated_rank"] is None]
        curated_ge_1000_idx = [
            (i, it["target"]["id"], it["target"]["curated_rank"])
            for i, it in enumerate(items)
            if (it["target"]["curated_rank"] or 0) >= 1000
        ]
        print(
            f"  Visibles={len(items)} ; {len(uncurated_idx)} non-curatées à partir de l'index {uncurated_idx[0]} ; "
            f"{len(curated_ge_1000_idx)} curatées (rang>=1000) reléguées à partir de {curated_ge_1000_idx[0]}"
        )

        # --- m4 : evaluate_plan ignore l'orientation sauvegardée en base ---
        print("\n=== m4 : /api/planner/evaluate ignore camera_pa_deg persisté ===")
        client.put(
            f"/api/rigs/{rot_rig_id}/orientations/M42",
            headers=headers,
            json={"camera_pa_deg": 42.0},
        )
        r_ev_ori = client.post(
            "/api/planner/evaluate",
            headers=headers,
            json={
                "site_id": site_id,
                "rig_id": rot_rig_id,
                "night_date": "2026-12-19",
                "slots": [
                    {
                        "target_id": "M42",
                        "start_utc": "2026-12-19T21:00:00Z",
                        "end_utc": "2026-12-19T23:00:00Z",
                    }
                ],
            },
        )
        ev_pa = r_ev_ori.json()["plan"]["slots"][0]["framing"]["camera_pa_deg"]
        print(f"  Orientation en DB = 42.0° ; evaluate_plan (champ omis) retourne : {ev_pa}°")

        # --- m5 : injection de paramètre dans Content-Disposition via site.id ---
        print("\n=== m5 : Content-Disposition via site.id importé ===")
        evil_id = 'evil"; filename="pwned.exe'
        r_imp_site = client.post(
            "/api/system/import-config?dry_run=false",
            headers=headers,
            json={
                "format": 1,
                "sites": [
                    {
                        "id": evil_id,
                        "name": "Evil",
                        "latitude_deg": 45.0,
                        "longitude_deg": 5.0,
                        "elevation_m": 100.0,
                        "bortle_class": 4,
                        "horizon_points": [],
                    }
                ],
                "rigs": [],
                "orientations": [],
            },
        )
        r_hrz = client.get(f"/api/sites/{evil_id}/export-hrz")
        print(f"  import-config -> HTTP {r_imp_site.status_code} ; export-hrz -> HTTP {r_hrz.status_code}")
        print(f"  Content-Disposition = {r_hrz.headers.get('content-disposition')}")

        # --- M3 : Infinity / NaN dans Rig et import-config -> corruption SQLite / HTTP 500 ---
        print("\n=== M3 : Infinity / NaN -> corruption SQLite & HTTP 500 ===")
        r_rig_inf = client.post(
            "/api/rigs",
            headers=headers,
            content=(
                '{"name":"RigInf","focal_length_mm":1e309,"aperture_mm":80,'
                '"sensor_width_mm":23.5,"sensor_height_mm":15.7,"pixel_size_um":3.76}'
            ),
        )
        inf_rig_id = r_rig_inf.json()["rig"]["id"]
        inf_focal = r_rig_inf.json()["rig"]["focal_length_mm"]
        r_plan_inf = client.post(
            "/api/planner/plan",
            headers=headers,
            json={"site_id": site_id, "rig_id": inf_rig_id, "night_date": "2026-12-19"},
        )
        print(
            f"  POST /api/rigs (focal=1e309) -> HTTP {r_rig_inf.status_code} "
            f"(focal sérialisé={inf_focal!r}) ; plan avec ce rig -> HTTP {r_plan_inf.status_code}"
        )

        r_imp_nan = client.post(
            "/api/system/import-config?dry_run=false",
            headers=headers,
            content=json.dumps(
                {
                    "format": 1,
                    "sites": [],
                    "rigs": [],
                    "orientations": [
                        {"rig_id": rot_rig_id, "target_id": "M31", "camera_pa_deg": float("nan")}
                    ],
                },
                allow_nan=True,
            ),
        )
        print(f"  import-config (camera_pa_deg=NaN)   -> HTTP {r_imp_nan.status_code}")

        r_imp_inf = client.post(
            "/api/system/import-config?dry_run=false",
            headers=headers,
            content=(
                '{"format":1,"sites":[],"rigs":[],"orientations":'
                f'[{{"rig_id":"{rot_rig_id}","target_id":"M31","camera_pa_deg":1e309}}]}}'
            ),
        )
        r_get_ori = client.get(f"/api/rigs/{rot_rig_id}/orientations/M31")
        r_plan_ori = client.post(
            "/api/planner/plan",
            headers=headers,
            json={"site_id": site_id, "rig_id": rot_rig_id, "night_date": "2026-12-19"},
        )
        print(
            f"  import-config (camera_pa_deg=1e309) -> HTTP {r_imp_inf.status_code} ; "
            f"GET orientation -> HTTP {r_get_ori.status_code} ; "
            f"POST /api/planner/plan -> HTTP {r_plan_ori.status_code}"
        )

    # --- m2 : SkyPreviewService PNG corrompu ---
    print("\n=== m2 : SkyPreviewService sur PNG corrompu ===")
    with tempfile.TemporaryDirectory() as tmp:
        svc = SkyPreviewService(cache_dir=Path(tmp))
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.headers = {"content-type": "image/png"}
        fake_resp.content = b"not a valid png"
        fake_resp.raise_for_status = MagicMock()

        async def _run() -> None:
            orig = httpx.AsyncClient

            class FakeClient:
                def __init__(self, *a: object, **kw: object) -> None:
                    pass

                async def __aenter__(self) -> FakeClient:
                    return self

                async def __aexit__(self, *a: object) -> bool:
                    return False

                async def get(self, *a: object, **kw: object) -> MagicMock:
                    return fake_resp

            httpx.AsyncClient = FakeClient  # type: ignore[misc]
            try:
                await svc.fetch_cutout(83.82, -5.39, 1.0, 1.0)
            except Exception as exc:
                print(f"  Exception non interceptée : {type(exc).__name__}: {exc}")
            finally:
                httpx.AsyncClient = orig  # type: ignore[misc]

        asyncio.run(_run())

    # --- m6 : formatage 60.0s / 60.0" en Python ---
    print("\n=== m6 (Python) : format_ra_hms / format_dec_dms arrondi 60.0 ===")
    print(f"  format_ra_hms(14.9999)  = {format_ra_hms(14.9999)!r}")
    print(f"  format_ra_hms(359.9999) = {format_ra_hms(359.9999)!r}")
    print(f"  format_dec_dms(10.99999) = {format_dec_dms(10.99999)!r}")


if __name__ == "__main__":
    main()
