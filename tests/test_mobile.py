"""Tests du socle mobile (Pyodide), exécutés sur CPython avec des doublures de `fetch`."""

from __future__ import annotations

import asyncio
import json
import threading
from pathlib import Path

import anyio.to_thread
import httpx
import pytest

from astroplan import mobile
from astroplan.config import AppConfig
from astroplan.storage import repositories
from astroplan.storage.database import Database


def test_mobile_config_uses_data_dir_and_rollback_journal(tmp_path: Path) -> None:
    cfg = AppConfig.for_mobile(tmp_path / "data")
    assert cfg.data_dir == tmp_path / "data"
    assert cfg.db_path == tmp_path / "data" / "astroplan.db"
    assert cfg.sqlite_journal_mode == "DELETE"
    assert AppConfig.from_env(data_dir=tmp_path).sqlite_journal_mode == "WAL"


def test_database_honours_journal_mode(tmp_path: Path) -> None:
    db = Database(tmp_path / "m.db", journal_mode="DELETE")
    with db.connect() as conn:
        assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "delete"
    assert not (tmp_path / "m.db-wal").exists()


def test_timezone_resolver_is_injectable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(repositories, "_timezone_resolver", None)
    repositories.set_timezone_resolver(lambda lat, lng: "Europe/Paris" if lat > 0 else None)
    assert repositories.detect_timezone(44.5, 6.0) == "Europe/Paris"
    assert repositories.detect_timezone(-10.0, 6.0) == "UTC"


async def test_single_thread_runtime_runs_blocking_calls_inline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Les remplacements sont annulés à la fin du test.
    monkeypatch.setattr(asyncio, "to_thread", asyncio.to_thread)
    monkeypatch.setattr(anyio.to_thread, "run_sync", anyio.to_thread.run_sync)
    mobile.install_single_thread_runtime()

    here = threading.get_ident()
    assert await asyncio.to_thread(threading.get_ident) == here
    assert await anyio.to_thread.run_sync(threading.get_ident) == here
    assert await asyncio.to_thread(lambda a, b=0: a + b, 2, b=3) == 5


class FakeFetch:
    def __init__(self, status: int = 200, body: bytes = b"ok") -> None:
        self.status, self.body = status, body
        self.calls: list[tuple[str, str, dict[str, str], bytes | None, float | None]] = []

    async def __call__(
        self,
        url: str,
        method: str,
        headers: dict[str, str],
        body: bytes | None,
        timeout_s: float | None,
    ) -> tuple[int, list[tuple[str, str]], bytes]:
        self.calls.append((url, method, headers, body, timeout_s))
        return self.status, [("content-type", "text/plain")], self.body


async def test_fetch_transport_relays_request_and_response() -> None:
    fake = FakeFetch(201, b"bonjour")
    transport = mobile.FetchTransport(fake, is_online=lambda: True)
    async with httpx.AsyncClient(transport=transport, timeout=4.0) as client:
        resp = await client.post(
            "https://example.org/w/api.php?x=1",
            content=b"corps",
            headers={"User-Agent": "AstroPlan/1", "X-A": "b"},
        )
    assert resp.status_code == 201
    assert resp.content == b"bonjour"
    url, method, headers, body, timeout_s = fake.calls[0]
    assert (url, method, body, timeout_s) == (
        "https://example.org/w/api.php?x=1",
        "POST",
        b"corps",
        4.0,
    )
    # User-Agent est interdit au navigateur : MediaWiki lit Api-User-Agent à la place.
    assert "user-agent" not in {k.lower() for k in headers}
    assert headers["Api-User-Agent"] == "AstroPlan/1"
    assert headers["x-a"] == "b"


async def test_fetch_transport_fails_fast_when_offline() -> None:
    fake = FakeFetch()
    transport = mobile.FetchTransport(fake, is_online=lambda: False)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(httpx.ConnectError):
            await client.get("https://example.org/")
    assert fake.calls == []


async def test_default_transport_applies_to_every_new_client(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(httpx.AsyncClient, "__init__", httpx.AsyncClient.__init__)
    fake = FakeFetch(200, b"{}")
    mobile.install_default_transport(mobile.FetchTransport(fake, is_online=lambda: True))
    async with httpx.AsyncClient(timeout=3.0) as client:
        resp = await client.get("https://example.org/a")
    assert resp.status_code == 200
    assert fake.calls[0][0] == "https://example.org/a"


async def test_asgi_bridge_serves_the_real_app(tmp_path: Path) -> None:
    from astroplan.api.app import create_app

    app = create_app(AppConfig.for_mobile(tmp_path / "data"), seed_starter=True)

    health = await mobile.asgi_request(app, "GET", "/api/health")
    assert health.status == 200
    assert json.loads(health.body)["status"] == "ok"

    created = await mobile.asgi_request(
        app,
        "POST",
        "/api/sites",
        headers={"content-type": "application/json"},
        body=json.dumps({"name": "Montagne", "latitude_deg": 44.5, "longitude_deg": 6.0}).encode(),
    )
    assert created.status in (200, 201)
    assert created.writes is True

    sites = await mobile.asgi_request(app, "GET", "/api/sites?x=1")
    assert sites.writes is False
    assert {s["name"] for s in json.loads(sites.body)} >= {"Montagne"}
    assert ("content-type", "application/json") in sites.headers


async def test_fetch_transport_turns_fetch_failures_into_connect_errors() -> None:
    async def failing(*_args: object) -> tuple[int, list[tuple[str, str]], bytes]:
        raise RuntimeError("AbortError: Failed to fetch")

    transport = mobile.FetchTransport(failing, is_online=lambda: True)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(httpx.ConnectError):
            await client.get("https://example.org/")


async def test_fetch_transport_ignores_compression_headers_already_decoded() -> None:
    async def gzipped(*_args: object) -> tuple[int, list[tuple[str, str]], bytes]:
        return 200, [("content-encoding", "gzip"), ("content-length", "999")], b"clair"

    transport = mobile.FetchTransport(gzipped, is_online=lambda: True)
    async with httpx.AsyncClient(transport=transport) as client:
        resp = await client.get("https://example.org/")
    assert resp.content == b"clair"


async def test_handle_js_request_accepts_python_values(tmp_path: Path) -> None:
    from astroplan.api.app import create_app

    app = create_app(AppConfig.for_mobile(tmp_path / "data"), seed_starter=False)
    status, headers, body, writes = await mobile.handle_js_request(
        app, "GET", "/api/health", {"accept": "application/json"}, None
    )
    assert (status, writes) == (200, False)
    assert json.loads(body)["status"] == "ok"
    assert ("content-type", "application/json") in headers
