"""Scénario du test croisé PC ⇄ Pyodide : exécuté tel quel sous CPython et dans Pyodide.

Ne dépend que de `astroplan.mobile.asgi_request` ; `run(app)` renvoie un dict JSON.
"""

from __future__ import annotations

import base64
import json
from io import BytesIO
from typing import Any

from astroplan.mobile import asgi_request

NIGHT = "2026-11-28"


async def _json(app: Any, method: str, path: str, payload: object | None = None) -> Any:
    body = json.dumps(payload).encode() if payload is not None else b""
    resp = await asgi_request(app, method, path, {"content-type": "application/json"}, body)
    assert resp.status in (200, 201), (path, resp.status, resp.body[:300])
    return json.loads(resp.body)


def _horizon_xlsx() -> str:
    """Relevé d'horizon en tableur (.xlsx), encodé en base64 comme l'envoie l'interface."""
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    assert sheet is not None
    for row in (("Azimut", "Hauteur"), (0, 10), (90, 18.5), (180, 4), (270, 22)):
        sheet.append(row)
    out = BytesIO()
    book.save(out)
    return base64.b64encode(out.getvalue()).decode()


async def _reimport_export(app: Any) -> Any:
    """Le fichier partagé par le téléphone, relu en aperçu : rien ne doit changer."""
    exported = await asgi_request(app, "GET", "/api/system/export-config", {}, b"")
    assert exported.status == 200, exported.body[:300]
    resp = await asgi_request(
        app,
        "POST",
        "/api/system/import-config?dry_run=true",
        {"content-type": "application/json"},
        exported.body,
    )
    assert resp.status == 200, resp.body[:300]
    return json.loads(resp.body)


async def run(app: Any) -> dict[str, Any]:
    site = await _json(
        app,
        "POST",
        "/api/sites",
        {
            "name": "Montagne",
            "latitude_deg": 44.5,
            "longitude_deg": 6.0,
            "elevation_m": 1200,
            "timezone": "Europe/Paris",
            "horizon_points": [
                {"azimuth_deg": 0, "altitude_deg": 12},
                {"azimuth_deg": 120, "altitude_deg": 25},
                {"azimuth_deg": 240, "altitude_deg": 8},
            ],
        },
    )
    rig = (await _json(app, "GET", "/api/rigs"))[0]["rig"]
    q = f"site_id={site['id']}&rig_id={rig['id']}&night_date={NIGHT}"
    plan_body = {"site_id": site["id"], "rig_id": rig["id"], "night_date": NIGHT}
    result = {
        "tonight": await _json(app, "GET", f"/api/catalog/tonight?{q}"),
        "detail_m31": await _json(app, "GET", f"/api/catalog/M31/detail?{q}"),
        "plan_2": await _json(app, "POST", "/api/planner/plan", {**plan_body, "target_count": 2}),
        "plan_4": await _json(app, "POST", "/api/planner/plan", {**plan_body, "target_count": 4}),
        "horizon_xlsx": await _json(
            app,
            "POST",
            "/api/sites/parse-horizon",
            {"filename": "releve.xlsx", "content_base64": _horizon_xlsx()},
        ),
        "presets": await _json(app, "GET", "/api/rigs/presets"),
        "optics": await _json(app, "POST", "/api/rigs/optics-preview", rig),
        "config_roundtrip": await _reimport_export(app),
    }
    # Les identifiants sont tirés au hasard à chaque installation.
    text = json.dumps(result).replace(site["id"], "<site>").replace(rig["id"], "<rig>")
    return json.loads(text)
