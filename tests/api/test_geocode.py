"""Tests de la recherche de ville (géocodage Open-Meteo, lot L7), réseau simulé."""

from __future__ import annotations

from pathlib import Path

import httpx
import respx
from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig
from astroplan.services.geocoding import GEOCODING_URL


def _client(tmp_path: Path) -> TestClient:
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    return TestClient(create_app(config=cfg, seed_starter=True))


LYON = {
    "name": "Lyon",
    "latitude": 45.74846,
    "longitude": 4.84671,
    "elevation": 173.0,
    "timezone": "Europe/Paris",
    "country": "France",
    "admin1": "Auvergne-Rhône-Alpes",
}


def test_geocode_returns_results(tmp_path: Path) -> None:
    client = _client(tmp_path)
    with respx.mock:
        route = respx.get(GEOCODING_URL).mock(
            return_value=httpx.Response(200, json={"results": [LYON, {"name": "Sans coords"}]})
        )
        res = client.get("/api/sites/geocode", params={"q": "  Lyon "})
    assert res.status_code == 200
    assert res.json() == [
        {
            "name": "Lyon",
            "region": "Auvergne-Rhône-Alpes",
            "country": "France",
            "latitude_deg": 45.74846,
            "longitude_deg": 4.84671,
            "elevation_m": 173.0,
            "timezone": "Europe/Paris",
        }
    ]
    params = route.calls.last.request.url.params
    assert params["name"] == "Lyon"  # seul le texte saisi est transmis
    assert params["count"] == "8"


def test_geocode_no_result(tmp_path: Path) -> None:
    client = _client(tmp_path)
    with respx.mock:
        respx.get(GEOCODING_URL).mock(return_value=httpx.Response(200, json={}))
        res = client.get("/api/sites/geocode", params={"q": "Xyzzy"})
    assert res.status_code == 200
    assert res.json() == []


def test_geocode_offline(tmp_path: Path) -> None:
    client = _client(tmp_path)
    with respx.mock:
        respx.get(GEOCODING_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        res = client.get("/api/sites/geocode", params={"q": "Lyon"})
    assert res.status_code == 503
    assert "hors ligne" in res.json()["detail"]


def test_geocode_rejects_blank_query(tmp_path: Path) -> None:
    client = _client(tmp_path)
    assert client.get("/api/sites/geocode", params={"q": "  "}).status_code == 422
    assert client.get("/api/sites/geocode").status_code == 422


def test_geocode_unexpected_payload_never_500(tmp_path: Path) -> None:
    """Audit croisé m6 : réponse JSON inattendue → 503, entrée invalide → ignorée."""
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    client = TestClient(create_app(config=cfg, seed_starter=True), raise_server_exceptions=False)
    with respx.mock:
        respx.get(GEOCODING_URL).mock(return_value=httpx.Response(200, json=[LYON]))
        assert client.get("/api/sites/geocode", params={"q": "Lyon"}).status_code == 503
    bad = [{**LYON, "latitude": "bad"}, {**LYON, "elevation": "haut"}, "pas un objet", LYON]
    with respx.mock:
        respx.get(GEOCODING_URL).mock(return_value=httpx.Response(200, json={"results": bad}))
        res = client.get("/api/sites/geocode", params={"q": "Lyon"})
    assert res.status_code == 200
    assert [r["latitude_deg"] for r in res.json()] == [45.74846]
