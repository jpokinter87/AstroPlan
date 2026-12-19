"""Réponse M3 : rejeu des entrées non finies (Infinity / NaN) refusées après correctif.

Attendu : 422 (rig), 400 et 400 (import-config), 200 et 200 (lecture et planification intactes).
"""

import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig

with tempfile.TemporaryDirectory() as tmp:
    c = TestClient(
        create_app(config=AppConfig.from_env(data_dir=Path(tmp))), raise_server_exceptions=False
    )
    h = {"X-AstroPlan": "1", "Content-Type": "application/json"}
    site_id = c.get("/api/sites").json()[0]["id"]
    rig_id = c.get("/api/rigs").json()[0]["rig"]["id"]
    r = c.post(
        "/api/rigs",
        headers=h,
        content='{"name":"RigInf","focal_length_mm":1e309,"aperture_mm":80,"sensor_width_mm":23.5,"sensor_height_mm":15.7,"pixel_size_um":3.76}',
    )
    print("POST /api/rigs (focal=1e309) ->", r.status_code)
    for pa in ("NaN", "1e309"):
        r = c.post(
            "/api/system/import-config?dry_run=false",
            headers=h,
            content='{"format":1,"sites":[],"rigs":[],"orientations":[{"rig_id":"%s","target_id":"M31","camera_pa_deg":%s}]}'
            % (rig_id, pa),
        )
        print(f"import-config (camera_pa_deg={pa}) ->", r.status_code, r.json()["detail"])
    print(
        "GET orientation ->",
        c.get(f"/api/rigs/{rig_id}/orientations/M31").status_code,
        "; POST plan ->",
        c.post(
            "/api/planner/plan",
            headers=h,
            json={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-19"},
        ).status_code,
    )
