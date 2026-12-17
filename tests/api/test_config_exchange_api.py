"""Tests des routes d'export et d'import de configuration."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def _client(tmp_path: Path, name: str) -> TestClient:
    cfg = AppConfig.from_env(data_dir=tmp_path / name)
    return TestClient(create_app(config=cfg, seed_starter=True))


def test_export_then_import_into_other_install(tmp_path: Path) -> None:
    pc = _client(tmp_path, "pc")
    pc.post("/api/sites", json={"name": "Montagne", "latitude_deg": 44.5, "longitude_deg": 6.0})

    exp = pc.get("/api/system/export-config")
    assert exp.status_code == 200
    assert exp.headers["content-disposition"].startswith('attachment; filename="astroplan-config-')
    raw = exp.content
    assert json.loads(raw)["format"] == 1

    tel = _client(tmp_path, "tel")
    preview = tel.post(
        "/api/system/import-config?dry_run=true",
        content=raw,
        headers={"content-type": "application/json"},
    )
    assert preview.status_code == 200
    body = preview.json()
    assert body["dry_run"] is True
    assert sorted(body["sites_new"]) == ["Mon jardin (exemple)", "Montagne"]
    assert len(tel.get("/api/sites").json()) == 1  # rien d'écrit

    done = tel.post(
        "/api/system/import-config?dry_run=false",
        content=raw,
        headers={"content-type": "application/json"},
    )
    assert done.status_code == 200
    names = sorted(s["name"] for s in tel.get("/api/sites").json())
    # Le site d'exemple du téléphone est conservé : rien n'est supprimé.
    assert names == ["Mon jardin (exemple)", "Mon jardin (exemple)", "Montagne"]


def test_import_rejects_corrupt_file_with_400(tmp_path: Path) -> None:
    tel = _client(tmp_path, "tel")
    for raw in (b"{pas du json", b'{"format": 99}'):
        r = tel.post(
            "/api/system/import-config", content=raw, headers={"content-type": "application/json"}
        )
        assert r.status_code == 400
        assert r.json()["detail"]
