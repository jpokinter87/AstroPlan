"""Tests d'intégration de l'API FastAPI (TestClient)."""

from __future__ import annotations

import base64
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def _make_client(tmp_path: Path) -> TestClient:
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    app = create_app(config=cfg, seed_starter=True)
    return TestClient(app)


def test_full_api_workflow(tmp_path: Path) -> None:
    client = _make_client(tmp_path)

    # Santé + données d'exemple créées au démarrage
    assert client.get("/api/health").status_code == 200
    sites = client.get("/api/sites").json()
    rigs = client.get("/api/rigs").json()
    assert len(sites) == 1
    assert len(rigs) == 1
    site_id = sites[0]["id"]
    rig_id = rigs[0]["rig"]["id"]

    # Import d'horizon (.hrz, .csv) & Export .hrz
    def parse_horizon(filename: str, content: bytes) -> Any:
        return client.post(
            "/api/sites/parse-horizon",
            json={"filename": filename, "content_base64": base64.b64encode(content).decode()},
        )

    hrz_res = parse_horizon("h.hrz", b"# test\n0 15\n180 25\n270 10\n")
    assert hrz_res.status_code == 200
    assert len(hrz_res.json()["points"]) == 3
    csv_res = parse_horizon("h.csv", "Azimut;0;90;180\nHauteur;12,5;20;7\n".encode("cp1252"))
    assert csv_res.status_code == 200
    assert csv_res.json()["points"][0] == {"azimuth_deg": 0.0, "altitude_deg": 12.5}
    assert parse_horizon("h.xls", b"").status_code == 400

    exp_hrz = client.get(f"/api/sites/{site_id}/export-hrz")
    assert exp_hrz.status_code == 200
    assert "0.0 15.0" in exp_hrz.text

    # Préréglages matériel (incluant S50 Pro, S30 Pro, Draco)
    presets = client.get("/api/rigs/presets").json()
    assert len(presets["telescopes"]) >= 8
    smart_ids = {s["id"] for s in presets["smart_telescopes"]}
    assert {"seestar_s50_pro", "seestar_s30_pro", "dwarf_draco", "dwarf_draco_sho"}.issubset(
        smart_ids
    )

    # Création d'un second site et passage en site / horizon par défaut
    s2 = client.post(
        "/api/sites",
        json={"name": "Montagne", "latitude_deg": 44.5, "longitude_deg": 6.0},
    ).json()
    def_res = client.post(
        f"/api/sites/{s2['id']}/set-default",
        headers={"X-AstroPlan": "1"},
    )
    assert def_res.status_code == 200
    assert def_res.json()["is_default"] is True
    # Remettre le site 1 par défaut pour la suite du test
    assert (
        client.post(f"/api/sites/{site_id}/set-default", headers={"X-AstroPlan": "1"}).status_code
        == 200
    )

    # Catalogue + visibilité ce soir + détail d'une cible
    search = client.get("/api/catalog/search", params={"q": "andromede"}).json()
    assert search[0]["id"] == "M31"

    tonight = client.get(
        "/api/catalog/tonight",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"},
    )
    assert tonight.status_code == 200
    assert len(tonight.json()["items"]) > 10

    detail = client.get(
        "/api/catalog/M31/detail",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"},
    )
    assert detail.status_code == 200
    assert detail.json()["target"]["id"] == "M31"

    # Planification 2 objets + sauvegarde + exports PDF / JSON / CSV
    plan_res = client.post(
        "/api/planner/plan",
        json={
            "site_id": site_id,
            "rig_id": rig_id,
            "night_date": "2026-11-28",
            "target_count": 2,
            "min_slot_minutes": 90,
        },
    )
    assert plan_res.status_code == 200
    plan_data = plan_res.json()
    assert len(plan_data["plans"]) >= 1
    chosen_plan = plan_data["plans"][0]
    assert len(chosen_plan["slots"]) == 2
    assert len(plan_data["curves_by_target"]) >= 2

    save_res = client.post(
        "/api/planner/sessions",
        json={
            "name": "Soirée test",
            "night_date": "2026-11-28",
            "site_id": site_id,
            "rig_id": rig_id,
            "target_count": 2,
            "plan": chosen_plan,
        },
    )
    assert save_res.status_code == 201
    assert len(client.get("/api/planner/sessions").json()) == 1

    export_payload = {
        "site_id": site_id,
        "rig_id": rig_id,
        "night_date": "2026-11-28",
        "plan": chosen_plan,
    }
    assert client.post("/api/exports/json", json=export_payload).status_code == 200
    assert client.post("/api/exports/csv", json=export_payload).status_code == 200
    pdf_res = client.post("/api/exports/pdf", json=export_payload)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")

    # Journal multi-nuits
    j_res = client.put(
        "/api/journal/projects/M31",
        json={"status": "todo", "goal_hours": 6.0, "notes": "Tester mosaïque"},
    )
    assert j_res.status_code == 200
    log_res = client.post(
        "/api/journal/logs",
        json={
            "target_id": "M31",
            "session_date": "2026-11-28",
            "site_id": site_id,
            "rig_id": rig_id,
            "filter_used": "UV_IR_CUT",
            "exposure_count": 30,
            "sub_exposure_sec": 180.0,
            "total_minutes": 0.0,
        },
    )
    assert log_res.status_code == 201
    assert log_res.json()["total_minutes"] == 90.0
    assert log_res.json()["status"] == "in_progress"


def test_spa_static_serving_when_dist_present(tmp_path: Path) -> None:
    from astroplan import get_app_version

    client = _make_client(tmp_path)
    ver = client.get("/api/system/version")
    assert ver.status_code == 200
    assert ver.json()["current_version"] == get_app_version()

    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    if (cfg.frontend_dist_dir / "index.html").is_file():
        res = client.get("/")
        assert res.status_code == 200
        assert "AstroPlan" in res.text
        assert client.get("/fonts.css").status_code == 200
        assert client.get("/img/constellations-pattern.svg").status_code == 200


def test_journal_create_project_does_not_overwrite_existing(tmp_path: Path) -> None:
    """M2 : POST /api/journal/projects crée sans jamais écraser un projet existant."""
    client = _make_client(tmp_path)
    r1 = client.post(
        "/api/journal/projects",
        json={
            "target_id": "M31",
            "status": "completed",
            "goal_hours": 12.0,
            "notes": "Notes précieuses",
        },
    )
    assert r1.status_code == 201
    r2 = client.post(
        "/api/journal/projects",
        json={"target_id": "M31", "status": "todo", "goal_hours": 4.0, "notes": ""},
    )
    assert r2.status_code == 409
    projs = client.get("/api/journal/projects").json()
    m31 = [p for p in projs if p["target_id"] == "M31"][0]
    assert m31["status"] == "completed"
    assert m31["goal_hours"] == 12.0
    assert m31["notes"] == "Notes précieuses"


def test_csrf_and_dns_rebinding_protection(tmp_path: Path) -> None:
    """M3 : bloque Host arbitraire (DNS rebinding) et POST form cross-origin sur /system/update."""
    from astroplan.services.updater import UpdateApplyResult

    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    app = create_app(cfg, seed_starter=False)
    called: list[int] = []
    app.state.container.updater.apply_update = lambda: (
        called.append(1)
        or UpdateApplyResult(success=True, old_version="0.1", new_version="0.2", message_fr="ok")
    )
    client = TestClient(app)

    # DNS rebinding : Host non autorisé -> 400
    r_host = client.get("/api/health", headers={"host": "evil.example"})
    assert r_host.status_code == 400

    # CSRF simple form-urlencoded sur /api/system/update -> bloqué (415) sans exécuter apply_update
    r_csrf = client.post(
        "/api/system/update",
        headers={
            "content-type": "application/x-www-form-urlencoded",
            "origin": "http://evil.example",
        },
    )
    assert r_csrf.status_code in (403, 415)
    assert not called

    # Contournement (audit M3, round 3) : type MIME essentiel text/plain (sans pré-vol CORS)
    # contenant la sous-chaîne « application/json » -> doit rester bloqué.
    for ctype in (
        "text/plain; charset=application/json",
        "text/plain; boundary=application/json",
        "application/jsonx",
        "multipart/form-data; x=application/json",
    ):
        r_bypass = client.post(
            "/api/system/update",
            content=b"x",
            headers={"content-type": ctype, "origin": "http://evil.example"},
        )
        assert r_bypass.status_code == 415, ctype
    assert not called

    # Variantes légitimes du type JSON (paramètres, casse, espaces) -> acceptées
    for ctype in ("application/json; charset=utf-8", " Application/JSON "):
        r_json = client.post("/api/sites", json={}, headers={"content-type": ctype})
        assert r_json.status_code == 422, ctype  # passe la garde, rejeté par la validation

    # Appel légitime avec X-AstroPlan / JSON -> autorisé (200)
    r_ok = client.post(
        "/api/system/update",
        headers={"content-type": "application/json", "X-AstroPlan": "1"},
    )
    assert r_ok.status_code == 200
    assert called == [1]


def test_plan_api_accepts_clear_window(tmp_path: Path) -> None:
    """L1 : la route de planification transmet la fenêtre dégagée au planificateur."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    body = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28", "target_count": 1}
    full = client.post("/api/planner/plan", json=body).json()
    start = datetime.fromisoformat(full["night_bounds"]["night_start_utc"]) + timedelta(hours=3)
    end = start + timedelta(hours=3)

    res = client.post(
        "/api/planner/plan",
        json={**body, "window_start_utc": start.isoformat(), "window_end_utc": end.isoformat()},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["night_bounds"] == full["night_bounds"]
    for slot in data["plans"][0]["slots"]:
        assert datetime.fromisoformat(slot["start_utc"]) >= start - timedelta(minutes=1)
        assert datetime.fromisoformat(slot["end_utc"]) <= end + timedelta(minutes=1)


def test_plan_api_rejects_naive_or_half_clear_window(tmp_path: Path) -> None:
    """Audit croisé m1 : fenêtre sans fuseau ou à une seule borne → 422, jamais 500."""
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    client = TestClient(create_app(config=cfg, seed_starter=True), raise_server_exceptions=False)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    body = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-24", "target_count": 1}
    naive = {"window_start_utc": "2026-12-24T22:00:00", "window_end_utc": "2026-12-25T02:00:00"}
    assert client.post("/api/planner/plan", json={**body, **naive}).status_code == 422
    half = {"window_start_utc": "2026-12-24T22:00:00Z"}
    assert client.post("/api/planner/plan", json={**body, **half}).status_code == 422


def test_night_summary_in_plan_and_catalog_responses(tmp_path: Path) -> None:
    """L2 : la synthèse lunaire accompagne le plan et le catalogue du soir."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    plan = client.post(
        "/api/planner/plan",
        json={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"},
    ).json()
    summary = plan["night_summary"]
    assert summary["category"] in {"DARK", "PARTIAL", "MOONLIT"}
    assert len(summary["filter_verdicts"]) == 4
    assert summary["dark_minutes"] == plan["night_bounds"]["duration_minutes"]

    tonight = client.get(
        "/api/catalog/tonight",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"},
    ).json()
    assert tonight["night_summary"] == summary


def test_week_ahead_route_offline(tmp_path: Path) -> None:
    """L3 : la route des 7 nuits répond même sans météo (réseau coupé)."""
    import httpx
    import respx

    from astroplan.services.weather import OPEN_METEO_URL

    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        res = client.get(
            "/api/weather/week",
            params={"site_id": site_id, "start_date": date.today().isoformat()},
        )
    assert res.status_code == 200
    data = res.json()
    assert data["weather_available"] is False
    assert len(data["nights"]) == 7
    assert (
        client.get(
            "/api/weather/week", params={"site_id": "x", "start_date": "2026-12-01"}
        ).status_code
        == 404
    )


def test_requirements_in_catalog_responses(tmp_path: Path) -> None:
    """L4 : exigences (ciel minimum, intégration) dans le catalogue, la fiche et la route dédiée."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    params = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"}

    tonight = client.get("/api/catalog/tonight", params=params).json()
    assert tonight["items"]
    for item in tonight["items"]:
        req = item["requirements"]
        assert req["min_sky"] in {"CITY", "SUBURBAN", "RURAL", "DARK"}
        assert req["source"] in {"catalog", "estimate"}
        assert req["integration_hours"][0] <= req["integration_hours"][1]

    detail = client.get("/api/catalog/M45/detail", params=params).json()
    assert detail["requirements"] == {
        "min_sky": "SUBURBAN",  # nébuleuse par réflexion facile
        "max_bortle": 7,
        "integration_hours": [1.0, 3.0],
        "source": "estimate",
    }
    assert client.get("/api/catalog/m45/requirements").json() == detail["requirements"]
    assert client.get("/api/catalog/INCONNU/requirements").status_code == 404


def test_season_route_and_memory_cache(tmp_path: Path) -> None:
    """L5 : saisons des cibles curées, recalculées seulement si l'horizon du site change."""
    import time

    client = _make_client(tmp_path)
    site = client.get("/api/sites").json()[0]
    params = {"site_id": site["id"], "year": 2026}

    res = client.get("/api/catalog/season", params=params)
    assert res.status_code == 200
    seasons = res.json()
    assert seasons["M42"]["best_month"] in {11, 12, 1}  # horizon du site d'exemple
    assert 7 not in seasons["M42"]["good_months"]
    # Les cibles OpenNGC hors sélection curée (ex. NGC470, proche de NGC660) ont aussi leur saison.
    assert "NGC660" in seasons
    assert "NGC470" in seasons
    assert seasons["NGC470"]["good_months"] == seasons["NGC660"]["good_months"]
    assert seasons["NGC470"]["best_month"] == seasons["NGC660"]["best_month"]

    t0 = time.perf_counter()
    assert client.get("/api/catalog/season", params=params).json() == seasons
    assert time.perf_counter() - t0 < 0.5  # cache mémoire (sérialisation JSON comprise)

    site["horizon_points"] = [{"azimuth_deg": 0.0, "altitude_deg": 80.0}]
    assert client.put(f"/api/sites/{site['id']}", json=site).status_code == 200
    assert client.get("/api/catalog/season", params=params).json() != seasons
    assert (
        client.get("/api/catalog/season", params={"site_id": "x", "year": 2026}).status_code == 404
    )


def test_catalog_items_expose_best_azimuth(tmp_path: Path) -> None:
    """L6 : direction (azimut au plus haut) de chaque cible visible du catalogue."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    items = client.get(
        "/api/catalog/tonight",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-11-28"},
    ).json()["items"]
    assert items
    for item in items:
        assert 0.0 <= item["best_azimuth_deg"] < 360.0


def test_reference_image_and_hd_survey_routes(tmp_path: Path) -> None:
    """Validation des routes d'image HD libre de droits et des relevés sky-preview."""
    import httpx
    import respx

    from astroplan.services.target_image import WIKIPEDIA_API_URL

    client = _make_client(tmp_path)
    assert client.get("/api/catalog/INCONNU/reference-image").status_code == 404
    assert (
        client.get(
            "/api/catalog/sky-preview",
            params={"ra_deg": 25.0, "dec_deg": 13.0, "fov_deg": 0.5, "survey": "inconnu"},
        ).status_code
        == 422
    )

    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(side_effect=httpx.ConnectError("offline"))
        res = client.get("/api/catalog/NGC660/reference-image")
        assert res.status_code == 200
        body = res.json()
        assert body["target_id"] == "NGC660"
        assert body["available"] is False
        assert body["offline"] is True
        assert body["recommended_survey"] == "panstarrs"
        assert body["aladin_url"].startswith("https://aladin.cds.unistra.fr/")


def test_thumbnail_route_falls_back_to_sky_survey(tmp_path: Path) -> None:
    """Sans photo Wikimedia, la miniature est la vignette du relevé recommandé."""
    import io

    import httpx
    import respx
    from PIL import Image

    from astroplan.services.sky_preview import HIPS2FITS_URL
    from astroplan.services.target_image import WIKIPEDIA_API_URL

    client = _make_client(tmp_path)
    assert client.get("/api/catalog/INCONNU/thumbnail").status_code == 404

    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(side_effect=httpx.ConnectError("offline"))
        png = io.BytesIO()
        Image.new("RGBA", (8, 8), (30, 30, 30, 255)).save(png, format="PNG")
        hips = respx.get(HIPS2FITS_URL).mock(
            return_value=httpx.Response(
                200, content=png.getvalue(), headers={"content-type": "image/png"}
            )
        )
        res = client.get("/api/catalog/NGC660/thumbnail")
        assert res.status_code == 200
        assert res.content.startswith(b"\xff\xd8")
        assert res.headers["X-AstroPlan-Thumb-Source"] == "survey"
        assert "PanSTARRS" in str(hips.calls[0].request.url)

    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(side_effect=httpx.ConnectError("offline"))
        respx.get(HIPS2FITS_URL).mock(side_effect=httpx.ConnectError("offline"))
        assert client.get("/api/catalog/M45/thumbnail").status_code == 204


# --- Cibles libres (AD/Déc) épinglées : intégration DriftApp, 03/12/2026 -------------

_MWP1 = {"name": "PN MWP 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}


def _plan_body(client: TestClient, **extra: object) -> dict[str, object]:
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    return {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-03", **extra}


def test_plan_api_free_target_alone(tmp_path: Path) -> None:
    """Une cible absente du catalogue, donnée par son AD/Déc, est planifiée."""
    client = _make_client(tmp_path)
    res = client.post(
        "/api/planner/plan",
        json=_plan_body(client, target_count=1, pinned_free_targets=[_MWP1]),
    )
    assert res.status_code == 200, res.text
    data = res.json()
    slot = data["plans"][0]["slots"][0]
    assert slot["target"]["id"] == "PN MWP 1"
    assert slot["target"]["ra_deg"] == 319.283
    assert slot["target"]["object_type"] == "PN"
    assert "PN MWP 1" in data["curves_by_target"]


def test_plan_api_free_target_with_filler(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    data = client.post(
        "/api/planner/plan",
        json=_plan_body(client, target_count=2, pinned_free_targets=[_MWP1]),
    ).json()
    ids = [s["target"]["id"] for s in data["plans"][0]["slots"]]
    assert "PN MWP 1" in ids
    assert len(ids) == 2


def test_plan_api_free_target_known_to_catalog_uses_catalog(tmp_path: Path) -> None:
    """Un nom que le catalogue connaît reprend la fiche du catalogue (nom, taille, type)."""
    client = _make_client(tmp_path)
    m31 = {"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}
    data = client.post(
        "/api/planner/plan",
        json=_plan_body(client, target_count=1, pinned_free_targets=[m31]),
    ).json()
    target = data["plans"][0]["slots"][0]["target"]
    assert target["id"] == client.get("/api/catalog/M31").json()["id"]
    assert target["major_axis_arcmin"] > 100


def test_plan_api_free_target_invalid_coordinates(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    bad = {"name": "X", "ra_deg": 400.0, "dec_deg": 10.0}
    res = client.post("/api/planner/plan", json=_plan_body(client, pinned_free_targets=[bad]))
    assert res.status_code == 422


def test_saved_session_with_free_target_round_trip(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1, pinned_free_targets=[_MWP1])
    plan = client.post("/api/planner/plan", json=body).json()["plans"][0]
    saved = client.post(
        "/api/planner/sessions",
        json={
            "name": "DriftApp — PN MWP 1 — 03/12",
            "night_date": "2026-12-03",
            "site_id": body["site_id"],
            "rig_id": body["rig_id"],
            "target_count": 1,
            "plan": plan,
        },
    )
    assert saved.status_code == 201, saved.text
    listed = client.get("/api/planner/sessions").json()
    assert listed[0]["plan"]["slots"][0]["target"]["id"] == "PN MWP 1"


# --- Audit croisé v0.26.0 (Gemini), round 2 : correctifs des constats ---------------


def test_plan_api_free_target_oversized_is_rejected(tmp_path: Path) -> None:
    """M1 : taille absurde (arcsec pris pour des arcmin) ou infinie → 422, pas 19 600 panneaux."""
    client = _make_client(tmp_path)
    huge = {**_MWP1, "major_axis_arcmin": 10000.0}
    res = client.post("/api/planner/plan", json=_plan_body(client, pinned_free_targets=[huge]))
    assert res.status_code == 422
    body = _plan_body(client, pinned_free_targets=[{"name": "X", "ra_deg": 10, "dec_deg": 10}])
    raw = json.dumps(body).replace('"dec_deg": 10}', '"dec_deg": 10, "major_axis_arcmin": 1e309}')
    res = client.post(
        "/api/planner/plan", content=raw, headers={"Content-Type": "application/json"}
    )
    assert res.status_code == 422


def test_plan_api_free_target_homonym_far_away_keeps_given_coordinates(tmp_path: Path) -> None:
    """M2 : « C 1 » (alias de NGC188) donné à 40° de NGC188 reste la cible demandée."""
    client = _make_client(tmp_path)
    c1 = {"name": "C 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}
    res = client.post(
        "/api/planner/plan", json=_plan_body(client, target_count=1, pinned_free_targets=[c1])
    )
    assert res.status_code == 200, res.text
    target = res.json()["plans"][0]["slots"][0]["target"]
    assert target["id"] == "C 1"
    assert target["ra_deg"] == 319.283
    assert target["object_type"] == "PN"


def test_plan_api_free_target_catalog_id_far_away_is_rejected(tmp_path: Path) -> None:
    """M2 : l'identifiant exact d'une fiche du catalogue, loin de celle-ci, est ambigu → 400."""
    client = _make_client(tmp_path)
    fake_m31 = {"name": "M31", "ra_deg": 200.0, "dec_deg": -30.0}
    res = client.post("/api/planner/plan", json=_plan_body(client, pinned_free_targets=[fake_m31]))
    assert res.status_code == 400
    assert "M31" in res.json()["detail"]


def test_plan_api_duplicate_pin_does_not_evict_another_pin(tmp_path: Path) -> None:
    """M3 : M31 épinglée deux fois ne chasse pas la seconde cible épinglée."""
    client = _make_client(tmp_path)
    m31 = {"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}
    data = client.post(
        "/api/planner/plan",
        json=_plan_body(
            client,
            target_count=2,
            pinned_target_ids=["M31"],
            pinned_free_targets=[m31, _MWP1],
        ),
    ).json()
    ids = [s["target"]["id"] for s in data["plans"][0]["slots"]]
    assert sorted(ids) == ["M31", "PN MWP 1"]
    assert not any("Plus de cibles épinglées" in w for w in data["warnings_fr"])


def test_plan_api_two_free_targets_same_name_rejected(tmp_path: Path) -> None:
    """M3 : deux cibles libres de même nom à des positions différentes → 400."""
    client = _make_client(tmp_path)
    a1 = {"name": "Cible A", "ra_deg": 10.68, "dec_deg": 41.27}
    a2 = {"name": " Cible A ", "ra_deg": 83.82, "dec_deg": -5.39}
    res = client.post(
        "/api/planner/plan",
        json=_plan_body(client, target_count=2, pinned_free_targets=[a1, a2]),
    )
    assert res.status_code == 400
    assert "Cible A" in res.json()["detail"]


def test_evaluate_api_accepts_free_target(tmp_path: Path) -> None:
    """m1 : un plan contenant une cible libre peut être réévalué (créneau décalé de 15 min)."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1, pinned_free_targets=[_MWP1])
    slot = client.post("/api/planner/plan", json=body).json()["plans"][0]["slots"][0]
    start = datetime.fromisoformat(slot["start_utc"]) + timedelta(minutes=15)
    res = client.post(
        "/api/planner/evaluate",
        json={
            "site_id": body["site_id"],
            "rig_id": body["rig_id"],
            "night_date": body["night_date"],
            "slots": [
                {
                    "target_id": "PN MWP 1",
                    "start_utc": start.isoformat(),
                    "end_utc": slot["end_utc"],
                }
            ],
            "free_targets": [_MWP1],
        },
    )
    assert res.status_code == 200, res.text
    target = res.json()["plan"]["slots"][0]["target"]
    assert target["id"] == "PN MWP 1"
    assert target["ra_deg"] == 319.283


def test_plan_api_free_target_blank_name_rejected(tmp_path: Path) -> None:
    """m2 : un nom fait uniquement d'espaces → 422."""
    client = _make_client(tmp_path)
    blank = {"name": "   ", "ra_deg": 319.283, "dec_deg": 46.717}
    res = client.post("/api/planner/plan", json=_plan_body(client, pinned_free_targets=[blank]))
    assert res.status_code == 422


def _update_client(tmp_path: Path, monkeypatch, restart: str | None, success: bool = True):
    """AstroPlan avec une mise à jour simulée ; os.kill intercepté."""
    import os
    import signal

    from astroplan.api.routes import system
    from astroplan.services.updater import UpdateApplyResult

    if restart is None:
        monkeypatch.delenv("ASTROPLAN_RESTART_AFTER_UPDATE", raising=False)
    else:
        monkeypatch.setenv("ASTROPLAN_RESTART_AFTER_UPDATE", restart)
    kills: list[tuple[int, int]] = []
    monkeypatch.setattr(system.os, "kill", lambda pid, sig: kills.append((pid, sig)))
    monkeypatch.setattr(system, "RESTART_DELAY_S", 0.0)
    app = create_app(AppConfig.from_env(data_dir=tmp_path / "data"), seed_starter=False)
    app.state.container.updater.apply_update = lambda: UpdateApplyResult(
        success=success, old_version="0.27.0", new_version="0.28.0", message_fr="ok"
    )
    return TestClient(app), kills, (os.getpid(), signal.SIGTERM)


def _post_update(client: TestClient):
    return client.post(
        "/api/system/update", headers={"content-type": "application/json", "X-AstroPlan": "1"}
    )


def test_update_restarts_itself_when_run_as_a_service(tmp_path: Path, monkeypatch) -> None:
    """Sous systemd (Pi de l'observatoire), AstroPlan s'arrête après la mise à jour :
    le service le relance aussitôt dans la nouvelle version."""
    client, kills, attendu = _update_client(tmp_path, monkeypatch, restart="1")
    res = _post_update(client)
    assert res.status_code == 200
    assert res.json()["auto_restart"] is True
    assert "redémarre" in res.json()["message_fr"]
    assert kills == [attendu]  # après l'envoi de la réponse


def test_update_does_not_restart_without_service(tmp_path: Path, monkeypatch) -> None:
    client, kills, _ = _update_client(tmp_path, monkeypatch, restart=None)
    res = _post_update(client)
    assert res.status_code == 200
    assert res.json()["auto_restart"] is False
    assert kills == []


def test_camera_orientation_saved_per_rig_and_target(tmp_path: Path) -> None:
    """L'orientation choisie dans l'aperçu est mémorisée puis reprise par le plan et le détail."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1, pinned_target_ids=["M42"])
    rig_id = body["rig_id"]
    url = f"/api/rigs/{rig_id}/orientations/M42"

    assert client.get(url).json() == {"camera_pa_deg": None}
    assert client.put(url, json={"camera_pa_deg": 55.0}).status_code == 200
    assert client.get(url).json() == {"camera_pa_deg": 55.0}
    assert client.put(url, json={"camera_pa_deg": 180.0}).status_code == 422

    plan = client.post("/api/planner/plan", json=body).json()
    assert plan["plans"][0]["slots"][0]["framing"]["camera_pa_deg"] == 55.0

    detail = client.get(
        "/api/catalog/M42/detail",
        params={"site_id": body["site_id"], "rig_id": rig_id, "night_date": "2026-12-03"},
    ).json()
    assert detail["framing"]["camera_pa_deg"] == 55.0

    assert client.delete(url).status_code == 204
    assert client.get(url).json() == {"camera_pa_deg": None}


def test_camera_orientation_refused_for_fixed_rig(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    rig = client.get("/api/rigs").json()[0]["rig"]
    client.put(f"/api/rigs/{rig['id']}", json={**rig, "allow_camera_rotation": False})
    res = client.put(f"/api/rigs/{rig['id']}/orientations/M42", json={"camera_pa_deg": 30.0})
    assert res.status_code == 400
    assert (
        client.put("/api/rigs/inconnu/orientations/M42", json={"camera_pa_deg": 30.0}).status_code
        == 404
    )


def test_extended_target_searchable_and_pinnable(tmp_path: Path) -> None:
    """LDN 1221 (hors sélection) : trouvée par la recherche, absente des suggestions, épinglable."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1, pinned_target_ids=["LDN1221"])
    params = {"site_id": body["site_id"], "rig_id": body["rig_id"], "night_date": "2026-12-03"}

    found = client.get("/api/catalog/search", params={"q": "LDN 1221"}).json()
    assert found[0]["id"] == "LDN1221"
    assert found[0]["extended"] is True

    tonight = client.get("/api/catalog/tonight", params={**params, "q": "LDN1221"}).json()
    assert [i["target"]["id"] for i in tonight["items"]] == ["LDN1221"]
    suggested = client.get("/api/catalog/tonight", params=params).json()
    assert "LDN1221" not in {i["target"]["id"] for i in suggested["items"]}

    plan = client.post("/api/planner/plan", json=body).json()
    assert plan["plans"][0]["slots"][0]["target"]["id"] == "LDN1221"


def test_non_finite_numbers_are_rejected(tmp_path: Path) -> None:
    """Audit M3 : 1e309 (Infinity) refusé sur les rigs et le journal au lieu d'être stocké."""
    client = _make_client(tmp_path)
    rig = (
        '{"name": "Inf", "focal_length_mm": 1e309, "aperture_mm": 80, "sensor_width_mm": 23.5,'
        ' "sensor_height_mm": 15.7, "pixel_size_um": 3.76}'
    )
    headers = {"content-type": "application/json"}
    assert client.post("/api/rigs", content=rig, headers=headers).status_code == 422
    assert len(client.get("/api/rigs").json()) == 1
    log = (
        '{"target_id": "M42", "session_date": "2026-12-19", "exposure_count": 10,'
        ' "sub_exposure_sec": 1e309, "total_minutes": 10}'
    )
    assert client.post("/api/journal/logs", content=log, headers=headers).status_code == 422


def test_custom_slot_camera_pa_is_validated(tmp_path: Path) -> None:
    """Audit R2 : un angle capteur infini ou hors [0, 180) donne 422 (et non 500)."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1)
    slot = client.post("/api/planner/plan", json=body).json()["plans"][0]["slots"][0]
    for pa in ("1e309", "180", "-1"):
        raw = json.dumps(
            {
                "site_id": body["site_id"],
                "rig_id": body["rig_id"],
                "night_date": body["night_date"],
                "slots": [
                    {
                        "target_id": slot["target"]["id"],
                        "start_utc": slot["start_utc"],
                        "end_utc": slot["end_utc"],
                        "camera_pa_deg": 0,
                    }
                ],
            }
        ).replace('"camera_pa_deg": 0', f'"camera_pa_deg": {pa}')
        res = client.post(
            "/api/planner/evaluate", content=raw, headers={"content-type": "application/json"}
        )
        assert res.status_code == 422, (pa, res.status_code)


def test_naive_datetimes_are_rejected_with_422(tmp_path: Path) -> None:
    """Audit M4 : une date sans fuseau donne 422 (et non 500) sur evaluate et l'export PDF."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1)
    plan = client.post("/api/planner/plan", json=body).json()["plans"][0]
    slot = plan["slots"][0]
    naive_start = datetime.fromisoformat(slot["start_utc"]).replace(tzinfo=None).isoformat()
    res = client.post(
        "/api/planner/evaluate",
        json={
            "site_id": body["site_id"],
            "rig_id": body["rig_id"],
            "night_date": body["night_date"],
            "slots": [
                {
                    "target_id": slot["target"]["id"],
                    "start_utc": naive_start,
                    "end_utc": slot["end_utc"],
                }
            ],
        },
    )
    assert res.status_code == 422
    slot["start_utc"] = naive_start
    res = client.post(
        "/api/exports/pdf",
        json={
            "site_id": body["site_id"],
            "rig_id": body["rig_id"],
            "night_date": body["night_date"],
            "plan": plan,
        },
    )
    assert res.status_code == 422


def test_tonight_lists_every_curated_target_before_the_others(tmp_path: Path) -> None:
    """Audit M5 : les cibles curatées de rang ≥ 1000 restent devant les non curatées."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]
    res = client.get(
        "/api/catalog/tonight",
        params={
            "site_id": site_id,
            "rig_id": rig_id,
            "night_date": "2026-12-19",
            "curated_only": "false",
        },
    )
    assert res.status_code == 200
    ranks = [it["target"]["curated_rank"] for it in res.json()["items"]]
    assert any(r is not None and r >= 1000 for r in ranks)
    first_free = ranks.index(None)
    assert all(r is None for r in ranks[first_free:])
    curated = ranks[:first_free]
    assert curated == sorted(curated)


def test_evaluate_uses_saved_camera_orientation(tmp_path: Path) -> None:
    """Audit m4 : sans camera_pa_deg dans le créneau, evaluate reprend l'angle mémorisé."""
    client = _make_client(tmp_path)
    body = _plan_body(client, target_count=1)
    rig = client.get("/api/rigs").json()[0]["rig"]
    assert rig["allow_camera_rotation"]
    slot = client.post("/api/planner/plan", json=body).json()["plans"][0]["slots"][0]
    target_id = slot["target"]["id"]
    put = client.put(
        f"/api/rigs/{rig['id']}/orientations/{target_id}", json={"camera_pa_deg": 42.0}
    )
    assert put.status_code == 200
    res = client.post(
        "/api/planner/evaluate",
        json={
            "site_id": body["site_id"],
            "rig_id": body["rig_id"],
            "night_date": body["night_date"],
            "slots": [
                {"target_id": target_id, "start_utc": slot["start_utc"], "end_utc": slot["end_utc"]}
            ],
        },
    )
    assert res.status_code == 200, res.text
    assert res.json()["plan"]["slots"][0]["framing"]["camera_pa_deg"] == 42.0


def test_constellation_and_moon_criteria_in_api(tmp_path: Path) -> None:
    """Retour de Serge : choisir ses constellations et s'éloigner de la Lune."""
    client = _make_client(tmp_path)
    ids = {
        "site_id": client.get("/api/sites").json()[0]["id"],
        "rig_id": client.get("/api/rigs").json()[0]["rig"]["id"],
        "night_date": "2026-12-23",
    }
    tonight = client.get(
        "/api/catalog/tonight", params={**ids, "constellation": ["Cep", "Cas"]}
    ).json()
    assert {i["target"]["constellation"] for i in tonight["items"]} == {"Cep", "Cas"}

    res = client.post(
        "/api/planner/plan", json={**ids, "constellations": ["Cas"], "far_from_moon": True}
    )
    assert res.status_code == 200
    slots = res.json()["plans"][0]["slots"]
    assert {s["target"]["constellation"] for s in slots} == {"Cas"}


def test_exposure_advice_in_catalog_detail_plan_and_evaluate(tmp_path: Path) -> None:
    """Temps de pose conseillé : catalogue, fiche (heures du journal déduites) et programme."""
    client = _make_client(tmp_path)
    ids = {
        "site_id": client.get("/api/sites").json()[0]["id"],
        "rig_id": client.get("/api/rigs").json()[0]["rig"]["id"],
        "night_date": "2026-12-09",
    }
    items = client.get("/api/catalog/tonight", params=ids).json()["items"]
    assert all(i["exposure"]["total_hours"] > 0 for i in items)

    before = client.get("/api/catalog/M31/detail", params=ids).json()["exposure"]
    client.post("/api/journal/projects", json={"target_id": "M31"})
    client.post(
        "/api/journal/logs",
        json={
            "target_id": "M31",
            "session_date": "2026-12-01",
            "exposure_count": 20,
            "sub_exposure_sec": 180,
            "total_minutes": 60,
        },
    )
    after = client.get("/api/catalog/M31/detail", params=ids).json()["exposure"]
    assert after["total_hours"] == before["total_hours"]
    assert after["remaining_hours"] == before["remaining_hours"] - 1.0

    payload = {**ids, "pinned_target_ids": ["M31"], "fit_exposure": True}
    slot = client.post("/api/planner/plan", json=payload).json()["plans"][0]["slots"][0]
    assert slot["exposure"]["remaining_hours"] == after["remaining_hours"]
    spec = {k: slot[k] for k in ("start_utc", "end_utc")}
    evaluated = client.post(
        "/api/planner/evaluate", json={**ids, "slots": [{"target_id": "M31", **spec}]}
    ).json()["plan"]["slots"][0]
    assert evaluated["exposure"] == slot["exposure"]


def test_plan_exclusions_and_next_new_moon_date(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    ids = {
        "site_id": client.get("/api/sites").json()[0]["id"],
        "rig_id": client.get("/api/rigs").json()[0]["rig"]["id"],
        "night_date": "2026-11-24",
        "target_count": 2,
    }
    first = client.post("/api/planner/plan", json=ids)
    assert first.status_code == 200
    data = first.json()
    assert data["next_new_moon_date"] is not None
    assert date.fromisoformat(data["next_new_moon_date"]) > date(2026, 11, 24)

    rejected = data["plans"][0]["slots"][0]["target"]["id"]
    second = client.post("/api/planner/plan", json={**ids, "excluded_target_ids": [rejected]})
    assert second.status_code == 200
    for plan in second.json()["plans"]:
        assert rejected not in [sl["target"]["id"] for sl in plan["slots"]]


def test_journal_parse_fits_endpoint(tmp_path: Path) -> None:
    from astropy.io import fits

    client = _make_client(tmp_path)
    hdr = fits.Header()
    hdr["SIMPLE"] = True
    hdr["BITPIX"] = 16
    hdr["NAXIS"] = 2
    hdr["IMAGETYP"] = "LIGHT"
    hdr["OBJECT"] = "M 42"
    hdr["EXPTIME"] = 60.0
    hdr["FILTER"] = "Dual"
    hdr["DATE-OBS"] = "2026-12-15T22:30:00"

    res = client.post(
        "/api/journal/parse-fits",
        json={"files": [{"filename": "Light_M42_60s.fit", "header_text": str(hdr.tostring())}]},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["parsed_light_files"] == 1
    assert len(body["sessions"]) == 1
    assert body["sessions"][0]["target_id"] == "M42"
    assert body["sessions"][0]["filter_used"] == "DUAL_HA_OIII"
    assert body["sessions"][0]["exposure_count"] == 1
    assert body["sessions"][0]["sub_exposure_sec"] == 60.0


def test_advanced_framing_center_nearby_and_rig_comparison(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig1_id = client.get("/api/rigs").json()[0]["rig"]["id"]

    # Ajoute un 2e rig (Seestar S50, sans rotation) pour tester comparateur et décentrage smartscope
    rig2 = client.post(
        "/api/rigs",
        json={
            "name": "ZWO Seestar S50",
            "category": "smart_telescope",
            "focal_length_mm": 250.0,
            "aperture_mm": 50.0,
            "camera_name": "IMX462",
            "sensor_width_mm": 3.13,
            "sensor_height_mm": 5.57,
            "pixel_size_um": 2.9,
            "sensor_type": "OSC",
            "allow_camera_rotation": False,
        },
    ).json()["rig"]
    rig2_id = rig2["id"]

    # Voisins autour de M81 : M82 doit ressortir à ~37'
    nearby = client.get("/api/catalog/M81/nearby", params={"radius_deg": 1.5}).json()
    m82 = next((n for n in nearby if n["id"] == "M82"), None)
    assert m82 is not None
    assert 30.0 <= m82["separation_arcmin"] <= 45.0

    # Décentrage mémorisé sur le milieu M81/M82 (fonctionne même sans rotation capteur)
    put_res = client.put(
        f"/api/rigs/{rig2_id}/framing-center/M81",
        json={"center_ra_deg": m82["mid_ra_deg"], "center_dec_deg": m82["mid_dec_deg"]},
    )
    assert put_res.status_code == 200
    saved = client.get(f"/api/rigs/{rig2_id}/framing-center/M81").json()
    assert saved["center_ra_deg"] == m82["mid_ra_deg"]

    # Repris dans le détail cible et le panneau P1
    detail = client.get(
        "/api/catalog/M81/detail",
        params={"site_id": site_id, "rig_id": rig2_id, "night_date": "2026-12-15"},
    ).json()
    assert detail["framing"]["center_ra_deg"] == m82["mid_ra_deg"]
    assert detail["framing"]["panels"][0]["ra_deg"] == m82["mid_ra_deg"]

    # Comparateur multi-rigs : 2 lignes, exactement 1 recommandée
    comp = client.get(
        "/api/catalog/M81/rig-comparison",
        params={"site_id": site_id, "night_date": "2026-12-15"},
    ).json()
    assert len(comp) == 2
    assert {r["rig_id"] for r in comp} == {rig1_id, rig2_id}
    assert sum(1 for r in comp if r["recommended"]) == 1

    # Réinitialisation du centre
    assert client.delete(f"/api/rigs/{rig2_id}/framing-center/M81").status_code == 204
    cleared = client.get(f"/api/rigs/{rig2_id}/framing-center/M81").json()
    assert cleared["center_ra_deg"] is None


def test_lot6_season_alerts_collections_and_mixed_moon_plan(tmp_path: Path) -> None:
    """Lot 6 : routes /journal/season-alerts, /journal/collections et stratégie mixte."""
    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]

    # Créer un projet M42 En cours et M31 Terminé
    assert (
        client.post(
            "/api/journal/projects",
            json={"target_id": "M42", "status": "in_progress", "goal_hours": 6.0, "notes": ""},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/journal/projects",
            json={"target_id": "M31", "status": "completed", "goal_hours": 4.0, "notes": ""},
        ).status_code
        == 201
    )

    alerts = client.get(
        "/api/journal/season-alerts",
        params={"site_id": site_id, "reference_date": "2026-12-15"},
    )
    assert alerts.status_code == 200
    assert [a["target_id"] for a in alerts.json()] == ["M42"]

    cols = client.get(
        "/api/journal/collections",
        params={"site_id": site_id, "night_date": "2026-12-15"},
    )
    assert cols.status_code == 200
    by_id = {c["id"]: c for c in cols.json()}
    assert by_id["messier"]["completed_count"] == 1
    assert by_id["messier"]["in_progress_count"] == 1

    # Plan avec stratégie mixte sur une nuit de premier quartier (17 déc. 2026)
    plan_res = client.post(
        "/api/planner/plan",
        json={
            "site_id": site_id,
            "rig_id": rig_id,
            "night_date": "2026-12-17",
            "target_count": 2,
            "mixed_moon_strategy": True,
        },
    )
    assert plan_res.status_code == 200
    body = plan_res.json()
    assert body["night_summary"]["mixed_strategy"] is not None
    assert len(body["plans"]) >= 1


def test_lot7_custom_targets_and_comets_end_to_end(tmp_path: Path) -> None:
    """Lot 7 : CRUD cibles perso, sync MPC + import texte, éphémérides, détail et planification."""
    import httpx
    import respx

    from astroplan.domain.comets import MPC_COMETS_URL

    client = _make_client(tmp_path)
    site_id = client.get("/api/sites").json()[0]["id"]
    rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]

    # 1. Cible personnalisée (circumpolaire pour être garantie visible)
    created = client.post(
        "/api/custom-targets",
        json={
            "name": "Calamar Ou4 perso",
            "object_type": "HII",
            "constellation": "Cep",
            "ra_deg": 317.95,
            "dec_deg": 60.15,
            "major_axis_arcmin": 70.0,
            "minor_axis_arcmin": 20.0,
            "notes": "Test OIII long",
        },
    )
    assert created.status_code == 201
    ct = created.json()
    ct_id = ct["id"]
    assert ct_id.startswith("PERSO_")
    assert len(client.get("/api/custom-targets").json()) == 1

    # Mise à jour + recherche + détail + épinglage au planificateur
    upd = client.put(
        f"/api/custom-targets/{ct_id}",
        json={**ct, "name": "Calamar Ou4 (maj)"},
    )
    assert upd.status_code == 200 and upd.json()["name"] == "Calamar Ou4 (maj)"

    search = client.get("/api/catalog/search", params={"q": "Calamar"}).json()
    assert any(t["id"] == ct_id for t in search)

    detail = client.get(
        f"/api/catalog/{ct_id}/detail",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-15"},
    )
    assert detail.status_code == 200
    assert detail.json()["target"]["id"] == ct_id

    plan_ct = client.post(
        "/api/planner/plan",
        json={
            "site_id": site_id,
            "rig_id": rig_id,
            "night_date": "2026-12-15",
            "target_count": 1,
            "pinned_target_ids": [ct_id],
        },
    )
    assert plan_ct.status_code == 200
    assert plan_ct.json()["plans"][0]["slots"][0]["target"]["id"] == ct_id

    # 2. Comètes : sync MPC mocké + repli hors-ligne + liste + détail + planification
    mpc_line = (
        "0012P         2024 04 21.1458  0.780792  0.954524  198.9866  255.8555"
        "   74.1912  20240417   5.0  4.0  12P/Pons-Brooks"
        "                                          MPC 171234\n"
    )
    with respx.mock:
        respx.get(MPC_COMETS_URL).mock(side_effect=httpx.ConnectError("offline"))
        assert client.post("/api/comets/sync-mpc", json={}).status_code == 503

    with respx.mock:
        respx.get(MPC_COMETS_URL).mock(return_value=httpx.Response(200, text=mpc_line))
        sync_res = client.post("/api/comets/sync-mpc", json={})
        assert sync_res.status_code == 200
        assert sync_res.json()["imported_count"] == 1

    comets_res = client.get(
        "/api/comets",
        params={
            "site_id": site_id,
            "night_date": "2024-03-25",
            "max_magnitude": 10.0,
        },
    )
    assert comets_res.status_code == 200
    comets_body = comets_res.json()
    assert comets_body["total_stored"] == 1
    assert len(comets_body["items"]) == 1
    c_item = comets_body["items"][0]
    assert c_item["comet"]["id"] == "COMET_12P"
    assert c_item["ephemeris"]["magnitude"] <= 7.0

    c_detail = client.get(
        "/api/catalog/COMET_12P/detail",
        params={"site_id": site_id, "rig_id": rig_id, "night_date": "2024-03-25"},
    )
    assert c_detail.status_code == 200
    assert c_detail.json()["target"]["object_type"] == "COMET"

    # Import texte hors-ligne
    imp = client.post("/api/comets/import-text", json={"text": mpc_line})
    assert imp.status_code == 200 and imp.json()["imported_count"] == 1

    # Suppression propre
    assert client.delete(f"/api/custom-targets/{ct_id}").status_code == 204
    assert client.delete("/api/comets/COMET_12P").status_code == 204
