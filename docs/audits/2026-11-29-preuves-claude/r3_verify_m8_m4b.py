"""Preuve round 3 : vérification M4b (utc_offset_seconds) et réouverture partielle m8 (--host ::1).

Usage : uv run python docs/audits/2026-11-29-preuves-claude/r3_verify_m8_m4b.py
"""

from __future__ import annotations

import tempfile
from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.cli import browser_url, build_allowed_hosts
from astroplan.config import AppConfig
from astroplan.domain.astronomy import compute_night_bounds
from astroplan.domain.models import Site, TwilightMode
from astroplan.services.weather import WeatherService


def main() -> None:
    # 1. m8 : --host ::1 (IPv6 non joker) -> browser_url met des crochets, pas build_allowed_hosts
    hosts = build_allowed_hosts("::1", [], detect_lan_ip=lambda: None)
    url = browser_url("::1", 8765)
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(
            AppConfig.from_env(data_dir=Path(tmp)), seed_starter=False, allowed_hosts=hosts
        )
        client = TestClient(app)
        status = client.get("/api/health", headers={"host": "[::1]:8765"}).status_code
    print(f"m8 --host ::1 -> allowed_hosts={hosts} | url={url} | Host [::1]:8765 -> HTTP {status}")

    # 2. M4b : payload Open-Meteo réel (utc_offset_seconds fixe) sur la nuit du 24->25/10/2026
    with tempfile.TemporaryDirectory() as tmp:
        svc = WeatherService(cache_dir=Path(tmp))
        paris = Site(
            name="Paris", latitude_deg=48.8566, longitude_deg=2.3522, timezone="Europe/Paris"
        )
        nb = compute_night_bounds(paris, date(2026, 10, 24), TwilightMode.ASTRONOMICAL)
        times = [f"2026-10-24T{h:02d}:00" for h in range(24)] + [
            f"2026-10-25T{h:02d}:00" for h in range(24)
        ]
        fc = svc.parse_hourly(
            {
                "utc_offset_seconds": 3600,
                "timezone": "Europe/Paris",
                "hourly": {"time": times, "cloud_cover": [0] * 48},
            },
            nb,
            False,
            timezone="Europe/Paris",
        )
        assert fc.clear_window_start_utc and fc.clear_window_end_utc
        dur = (fc.clear_window_end_utc - fc.clear_window_start_utc).total_seconds() / 60.0
    print(
        f"M4b utc_offset_seconds=3600 -> clear_window={dur:.1f} min "
        f"vs night={nb.duration_minutes:.1f} min"
    )


if __name__ == "__main__":
    main()
