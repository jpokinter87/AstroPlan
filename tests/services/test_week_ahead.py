"""Tests de la vue « 7 prochaines nuits » (lot L3)."""

from __future__ import annotations

import os
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import httpx
import pytest
import respx

from astroplan.domain.astronomy import compute_night_bounds
from astroplan.domain.models import Site, TwilightMode
from astroplan.services.weather import OPEN_METEO_URL, FetchedPayload, WeatherService
from astroplan.services.week_ahead import compute_week_ahead

SITE = Site(
    id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
)


def _payload(start: date) -> dict[str, object]:
    """8 jours horaires ; nuit i (soirée start+i) couverte à 12 × i %."""
    times, clouds, winds, gusts = [], [], [], []
    t = datetime(start.year, start.month, start.day)
    for h in range(8 * 24):
        cur = t + timedelta(hours=h)
        night_index = (cur - timedelta(hours=12)).date().toordinal() - start.toordinal()
        times.append(cur.strftime("%Y-%m-%dT%H:%M"))
        clouds.append(min(100, 12 * max(0, night_index)))
        winds.append(10.0 + 2.0 * max(0, night_index))
        gusts.append(18.0 + 3.0 * max(0, night_index))
    return {
        "timezone": "Europe/Paris",
        "hourly": {
            "time": times,
            "cloud_cover": clouds,
            "wind_speed_10m": winds,
            "wind_gusts_10m": gusts,
        },
    }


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
    assert week.nights[0].max_wind_kmh == pytest.approx(10.0)
    assert week.nights[0].max_gusts_kmh == pytest.approx(18.0)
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

    async def fake_range(*_a: object, **_kw: object) -> FetchedPayload:
        return FetchedPayload(payload, False, datetime.now(UTC), False)

    svc = WeatherService(cache_dir=tmp_path / "weather")
    svc.get_range_payload = fake_range  # type: ignore[method-assign]
    week = await compute_week_ahead(svc, tromso, start, TwilightMode.ASTRONOMICAL)
    assert any(n.night_bounds.duration_minutes <= 0.0 for n in week.nights)
    for n in week.nights:
        if n.night_bounds.duration_minutes <= 0.0:
            assert n.mean_cloud_cover_pct is None
    best = next(n for n in week.nights if n.night_date == week.best_night_date)
    assert best.night_bounds.duration_minutes > 0.0


# --- v2 Android : prévision gardée hors ligne -------------------------------------------


def _age(cache_dir: Path, hours: float) -> None:
    """Vieillit tous les fichiers du cache météo de `hours` heures."""
    past = time.time() - hours * 3600
    for f in cache_dir.iterdir():
        os.utime(f, (past, past))


@pytest.mark.asyncio
async def test_week_ahead_stale_cache_used_offline_with_its_age(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    start = date.today()
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=_payload(start)))
        fresh = await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)
    assert fresh.stale is False
    assert fresh.fetched_at_utc is not None
    assert abs((datetime.now(UTC) - fresh.fetched_at_utc).total_seconds()) < 60

    _age(svc.cache_dir, 5)  # cache périmé (TTL 1 h), réseau coupé
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        week = await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)
    assert week.weather_available is True
    assert week.stale is True
    assert week.fetched_at_utc is not None
    age_h = (datetime.now(UTC) - week.fetched_at_utc).total_seconds() / 3600
    assert age_h == pytest.approx(5, abs=0.1)


@pytest.mark.asyncio
async def test_site_snapshot_read_the_next_day_offline(tmp_path: Path) -> None:
    """Préchargé la veille (date de début différente) : nuit et semaine encore servies."""
    svc = WeatherService(cache_dir=tmp_path / "weather")
    start = date.today()
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=_payload(start)))
        await compute_week_ahead(svc, SITE, start, TwilightMode.ASTRONOMICAL)

    tomorrow = start + timedelta(days=1)
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        week = await compute_week_ahead(svc, SITE, tomorrow, TwilightMode.ASTRONOMICAL)
        night = await svc.get_night_weather(
            SITE, compute_night_bounds(SITE, tomorrow, TwilightMode.ASTRONOMICAL)
        )
    assert week.stale is True
    assert week.nights[0].night_date == tomorrow
    assert week.nights[0].mean_cloud_cover_pct == pytest.approx(12.0)  # nuit 1 du préchargement
    assert night.available is True
    assert night.stale is True
    assert night.fetched_at_utc is not None
    assert night.mean_cloud_cover_pct == pytest.approx(12.0)


@pytest.mark.asyncio
async def test_night_weather_fresh_has_age_and_offline_without_cache_unavailable(
    tmp_path: Path,
) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    start = date.today()
    bounds = compute_night_bounds(SITE, start, TwilightMode.ASTRONOMICAL)
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        none = await svc.get_night_weather(SITE, bounds)
    assert none.available is False
    assert none.fetched_at_utc is None

    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=_payload(start)))
        fc = await svc.get_night_weather(SITE, bounds)
    assert fc.available is True
    assert fc.stale is False
    assert fc.fetched_at_utc is not None

    _age(svc.cache_dir, 3)
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectError("hors ligne"))
        old = await svc.get_night_weather(SITE, bounds)
    assert old.available is True
    assert old.stale is True
