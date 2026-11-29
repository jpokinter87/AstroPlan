"""Tests pour la journalisation structurée (backend + frontend) et l'export logs.zip."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def test_diagnostics_logs_api_client_and_zip_export(tmp_path: Path) -> None:
    cfg = AppConfig.from_env(data_dir=tmp_path)
    app = create_app(cfg, seed_starter=True)
    client = TestClient(app)

    # 1. Déclenche quelques appels API (succès + 404) pour alimenter backend.jsonl
    sites = client.get("/api/sites").json()
    rigs = client.get("/api/rigs").json()
    assert sites and rigs
    site_id = sites[0]["id"]
    rig_id = rigs[0]["rig"]["id"]
    assert client.get("/api/catalog/OBJET_INEXISTANT_XYZ").status_code == 404

    # 1b. Crée un projet de journal, une entrée de pose et une session sauvegardée (M1)
    assert (
        client.put(
            "/api/journal/projects/M31",
            json={"status": "in_progress", "goal_hours": 6.0, "notes": "Test M1"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/journal/logs",
            json={
                "target_id": "M31",
                "session_date": "2026-11-28",
                "exposure_count": 30,
                "sub_exposure_sec": 180,
                "total_minutes": 90,
            },
        ).status_code
        == 201
    )
    plan_res = client.post(
        "/api/planner/plan",
        json={
            "site_id": site_id,
            "rig_id": rig_id,
            "night_date": "2026-12-24",
            "target_count": 2,
        },
    )
    assert plan_res.status_code == 200
    p0 = plan_res.json()["plans"][0]
    assert (
        client.post(
            "/api/planner/sessions",
            json={
                "name": "Session M1",
                "night_date": "2026-12-24",
                "site_id": site_id,
                "rig_id": rig_id,
                "target_count": 2,
                "plan": p0,
            },
        ).status_code
        == 201
    )

    # 2. Envoie un lot de logs navigateur (action UI + erreur JS)
    res_client = client.post(
        "/api/system/client-logs",
        json={
            "user_agent": "TestBrowser/1.0",
            "viewport": "1920x1080",
            "timezone": "Europe/Paris",
            "entries": [
                {
                    "level": "info",
                    "kind": "ui_context",
                    "message": "Onglet catalog",
                    "context": {"tab": "catalog", "rigId": "demo"},
                },
                {
                    "level": "error",
                    "kind": "js_error",
                    "message": "TypeError: test simulé",
                    "context": {"lineno": 42},
                },
            ],
        },
    )
    assert res_client.status_code == 200
    assert res_client.json() == {"accepted": 2}

    # 3. Télécharge l'archive logs.zip et inspecte son contenu complet
    res_zip = client.get("/api/system/logs/export")
    assert res_zip.status_code == 200
    assert res_zip.headers["content-type"] == "application/zip"
    assert "astroplan-logs-" in res_zip.headers["content-disposition"]

    with zipfile.ZipFile(io.BytesIO(res_zip.content)) as zf:
        names = set(zf.namelist())
        assert "README.txt" in names
        assert "environment.json" in names
        assert "state_snapshot.json" in names
        assert "logs/backend.jsonl" in names
        assert "logs/frontend.jsonl" in names

        env = json.loads(zf.read("environment.json").decode("utf-8"))
        assert env["catalog_total_targets"] > 1000
        assert env["catalog_curated_targets"] >= 300

        snapshot = json.loads(zf.read("state_snapshot.json").decode("utf-8"))
        assert len(snapshot["sites"]) >= 1
        # I4 : coordonnées GPS arrondies à 0,1° dans state_snapshot.json
        for s_dump in snapshot["sites"]:
            assert round(s_dump["latitude_deg"], 1) == s_dump["latitude_deg"]
            assert round(s_dump["longitude_deg"], 1) == s_dump["longitude_deg"]
        readme_txt = zf.read("README.txt").decode("utf-8")
        assert "0,1°" in readme_txt
        assert len(snapshot["rigs"]) >= 1
        assert "optics" in snapshot["rigs"][0]
        assert len(snapshot["saved_sessions"]) == 1
        assert snapshot["saved_sessions"][0]["night_date"] == "2026-12-24"
        assert len(snapshot["journal_projects"]) == 1
        assert snapshot["journal_projects"][0]["target_id"] == "M31"
        assert snapshot["journal_projects"][0]["logged_hours"] == 1.5
        assert snapshot["journal_projects"][0]["entries_count"] == 1

        backend_lines = [
            json.loads(line)
            for line in zf.read("logs/backend.jsonl").decode("utf-8").splitlines()
            if line.strip()
        ]
        paths_logged = {
            (e.get("path"), e.get("status")) for e in backend_lines if e.get("kind") == "http"
        }
        assert ("/api/sites", 200) in paths_logged
        assert ("/api/catalog/OBJET_INEXISTANT_XYZ", 404) in paths_logged
        # /api/system/client-logs ne doit pas s'auto-logger en boucle
        assert all(e.get("path") != "/api/system/client-logs" for e in backend_lines)

        frontend_lines = [
            json.loads(line)
            for line in zf.read("logs/frontend.jsonl").decode("utf-8").splitlines()
            if line.strip()
        ]
        assert len(frontend_lines) == 2
        assert frontend_lines[0]["kind"] == "ui_context"
        assert frontend_lines[1]["level"] == "error"
        assert frontend_lines[1]["user_agent"] == "TestBrowser/1.0"

    app.state.container.diagnostics.close()


def test_logs_archive_contains_no_exact_location(tmp_path: Path) -> None:
    """Audit I4 : ni coordonnées exactes ni ville recherchée dans les logs ni dans logs.zip."""
    import httpx
    import respx

    from astroplan.services.geocoding import GEOCODING_URL

    cfg = AppConfig.from_env(data_dir=tmp_path)
    app = create_app(cfg, seed_starter=False)
    client = TestClient(app)
    diag = app.state.container.diagnostics

    # Ligne héritée d'une version antérieure (coordonnées exactes déjà sur disque)
    diag.log_http_request(
        method="POST",
        path="/api/sites",
        query="",
        status_code=201,
        duration_ms=1.0,
        request_body='{"name": "Ancien", "latitude_deg": 47.123456, "longitude_deg": -1.654321}',
    )
    for line in diag.backend_log_path.read_text(encoding="utf-8").splitlines():
        assert "47.123456" not in line  # filtré dès l'écriture

    site = {"name": "Maison", "latitude_deg": 45.764321, "longitude_deg": 4.835678}
    created = client.post("/api/sites", json=site).json()
    client.put(f"/api/sites/{created['id']}", json={**site, "latitude_deg": 45.764399})
    with respx.mock:
        respx.get(GEOCODING_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        client.get("/api/sites/geocode", params={"q": "Villeneuve-Secrète"})
    client.post(
        "/api/system/client-logs",
        json={
            "entries": [
                {
                    "level": "error",
                    "kind": "api_error",
                    "message": "GET /api/sites/geocode?q=Villeneuve-Secr%C3%A8te -> 503: x",
                    "context": {"path": "/api/sites/geocode?q=Villeneuve-Secrète"},
                }
            ]
        },
    )
    # Ligne écrite directement sur disque par une ancienne version, sans filtrage
    with diag.backend_log_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps({"kind": "http", "request_body": '{"latitude_deg": 47.123456}'}) + "\n")

    archive = zipfile.ZipFile(io.BytesIO(client.get("/api/system/logs/export").content))
    full = "\n".join(archive.read(n).decode("utf-8") for n in archive.namelist())
    for secret in ("45.764321", "4.835678", "45.764399", "47.123456", "Villeneuve", "Secr"):
        assert secret not in full, secret
    assert "45.8" in full  # coordonnée arrondie à 0,1° conservée pour le diagnostic
    readme = archive.read("README.txt").decode("utf-8")
    assert "arrondies à 0,1°" in readme


def test_logs_redact_coordinates_in_long_bodies_and_numeric_strings(tmp_path: Path) -> None:
    """Audit croisé M2 : un horizon > 4 000 car. ou des coordonnées en chaîne ne fuient pas."""
    cfg = AppConfig.from_env(data_dir=tmp_path)
    app = create_app(cfg, seed_starter=False)
    client = TestClient(app)
    diag = app.state.container.diagnostics

    horizon = [{"azimuth_deg": a * 3.0, "altitude_deg": 12.345} for a in range(120)]
    site = {
        "name": "Maison",
        "latitude_deg": 48.856614,
        "longitude_deg": 2.352222,
        "horizon_points": horizon,
    }
    assert len(json.dumps(site)) > 4000
    assert client.post("/api/sites", json=site).status_code == 201
    as_strings = {"name": "Chalet", "latitude_deg": "45.123456", "longitude_deg": "6.789123"}
    assert client.post("/api/sites", json=as_strings).status_code == 201
    # Ligne tronquée écrite par une ancienne version (JSON invalide)
    with diag.backend_log_path.open("a", encoding="utf-8") as fh:
        truncated = '{"name": "Vieux", "latitude_deg": 43.611111, "longitude_deg": "1.444444", "ho'
        fh.write(json.dumps({"kind": "http", "request_body": truncated}) + "\n")

    on_disk = diag.backend_log_path.read_text(encoding="utf-8")
    archive = zipfile.ZipFile(io.BytesIO(client.get("/api/system/logs/export").content))
    exported = "\n".join(archive.read(n).decode("utf-8") for n in archive.namelist())
    for secret in ("48.856614", "2.352222", "45.123456", "6.789123"):
        assert secret not in on_disk, secret
    for secret in ("48.856614", "2.352222", "45.123456", "6.789123", "43.611111", "1.444444"):
        assert secret not in exported, secret
