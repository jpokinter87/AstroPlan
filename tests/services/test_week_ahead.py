"""Tests de la vue « 7 prochaines nuits » (lot L3)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

import httpx
import pytest
import respx

from astroplan.domain.models import Site, TwilightMode
from astroplan.services.weather import OPEN_METEO_URL, WeatherService
from astroplan.services.week_ahead import compute_week_ahead

SITE = Site(
    id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
)


def _payload(start: date) -> dict[str, object]:
    """8 jours horaires ; nuit i (soirée start+i) couverte à 12 × i %."""
    times, clouds = [], []
    t = datetime(start.year, start.month, start.day)
    for h in range(8 * 24):
        cur = t + timedelta(hours=h)
        night_index = (cur - timedelta(hours=12)).date().toordinal() - start.toordinal()
        times.append(cur.strftime("%Y-%m-%dT%H:%M"))
        clouds.append(min(100, 12 * max(0, night_index)))
    return {"timezone": "Europe/Paris", "hourly": {"time": times, "cloud_cover": clouds}}


@pytest.mark.asyncio
async def test_week_ahead_one_call_seven_nights_and_cache(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    start = date.today()
    with respx.mock:
        route = respx.get(OPEN_METEO_URL).mock(
            return_value=httpx.Response(200, json=_payload(start))
        )
        week = await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)
        again = await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)
    assert route.call_count == 1  # un seul appel, puis cache disque
    assert week.weather_available is True
    assert [n.night_date for n in week.nights] == [start + timedelta(days=i) for i in range(7)]
    clouds = [n.mean_cloud_cover_pct for n in week.nights]
    assert clouds == sorted(clouds)  # nuits de plus en plus couvertes
    assert week.best_night_date == start
    assert all(n.moon_free_dark_minutes <= n.night_bounds.duration_minutes for n in week.nights)
    assert again.nights[3].mean_cloud_cover_pct == week.nights[3].mean_cloud_cover_pct


@pytest.mark.asyncio
async def test_week_ahead_offline_keeps_moon_and_darkness(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    start = date.today()
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        week = await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)
    assert week.weather_available is False
    assert len(week.nights) == 7
    assert all(n.mean_cloud_cover_pct is None for n in week.nights)
    assert all(n.night_bounds.duration_minutes > 0 for n in week.nights)
    best = max(week.nights, key=lambda n: n.moon_free_dark_minutes)
    assert week.best_night_date == best.night_date


@pytest.mark.asyncio
async def test_week_ahead_never_elects_a_night_without_darkness(tmp_path: Path) -> None:
    """Audit croisé m3 : à Tromsø fin mai, un jour polaire (0 min de nuit) n'est pas noté."""
    tromso = Site(
        name="Tromsø", latitude_deg=69.6492, longitude_deg=18.9553, timezone="Europe/Oslo"
    )
    start = date(2026, 5, 19)
    times, clouds = [], []
    t0 = datetime(start.year, start.month, start.day)
    for h in range(8 * 24):
        cur = t0 + timedelta(hours=h)
        times.append(cur.strftime("%Y-%m-%dT%H:%M"))
        clouds.append(25 if cur.day <= 21 else 0)
    payload = {"timezone": "Europe/Oslo", "hourly": {"time": times, "cloud_cover": clouds}}

    async def fake_range(*_a: object, **_kw: object) -> tuple[dict[str, object], bool]:
        return payload, False

    svc = WeatherService(cache_dir=tmp_path / "weather")
    svc.get_range_payload = fake_range  # type: ignore[method-assign]
    week = await compute_week_ahead(svc, tromso, start, TwilightMode.ASTRONOMICAL)
    assert any(n.night_bounds.duration_minutes <= 0.0 for n in week.nights)
    for n in week.nights:
        if n.night_bounds.duration_minutes <= 0.0:
            assert n.mean_cloud_cover_pct is None
    best = next(n for n in week.nights if n.night_date == week.best_night_date)
    assert best.night_bounds.duration_minutes > 0.0
