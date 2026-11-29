"""Tests des noms d'hôte acceptés selon l'adresse d'écoute (audit m14)."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.cli import build_allowed_hosts
from astroplan.config import AppConfig

LOOPBACK = {"127.0.0.1", "localhost"}


def test_loopback_listen_accepts_only_loopback_names() -> None:
    assert set(build_allowed_hosts("127.0.0.1", [], detect_lan_ip=lambda: "192.168.1.20")) == (
        LOOPBACK
    )


def test_specific_lan_address_and_explicit_names_are_accepted() -> None:
    hosts = build_allowed_hosts("192.168.1.20", ["monpc.local"], detect_lan_ip=lambda: None)
    assert set(hosts) == LOOPBACK | {"192.168.1.20", "monpc.local"}


def test_wildcard_listen_adds_detected_lan_address_and_machine_name() -> None:
    hosts = build_allowed_hosts(
        "0.0.0.0", [], detect_lan_ip=lambda: "192.168.1.20", hostname="astro-pc"
    )
    assert set(hosts) == LOOPBACK | {"192.168.1.20", "astro-pc", "astro-pc.local"}


def test_app_accepts_configured_lan_host(tmp_path: Path) -> None:
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    app = create_app(cfg, seed_starter=False, allowed_hosts=[*LOOPBACK, "192.168.1.20"])
    client = TestClient(app)
    assert client.get("/api/health", headers={"host": "192.168.1.20:8765"}).status_code == 200
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400


def test_macos_hostname_already_ending_in_local_is_not_doubled() -> None:
    """Audit croisé m8 : pas de « MacBook-Pro.local.local »."""
    hosts = build_allowed_hosts(
        "0.0.0.0", [], detect_lan_ip=lambda: None, hostname="MacBook-Pro.local"
    )
    assert set(hosts) == LOOPBACK | {"MacBook-Pro.local"}


def test_ipv6_wildcard_accepts_ipv6_loopback(tmp_path: Path) -> None:
    hosts = build_allowed_hosts("::", [], detect_lan_ip=lambda: None, hostname="")
    assert "[::1]" in hosts
    cfg = AppConfig.from_env(data_dir=tmp_path / "data")
    client = TestClient(create_app(cfg, seed_starter=False, allowed_hosts=hosts))
    assert client.get("/api/health", headers={"host": "[::1]:8765"}).status_code == 200


def test_browser_url_targets_loopback_for_wildcards_and_brackets_ipv6() -> None:
    from astroplan.cli import browser_url

    assert browser_url("127.0.0.1", 8765) == "http://127.0.0.1:8765"
    assert browser_url("0.0.0.0", 8765) == "http://127.0.0.1:8765"
    assert browser_url("::", 9000) == "http://127.0.0.1:9000"
    assert browser_url("192.168.1.20", 8765) == "http://192.168.1.20:8765"
    assert browser_url("fe80::1", 8765) == "http://[fe80::1]:8765"
