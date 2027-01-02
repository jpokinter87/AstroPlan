"""Vue « 7 prochaines nuits » : nuit noire et Lune (hors ligne) + météo Open-Meteo si disponible."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta

from pydantic import BaseModel, Field

from astroplan.domain.astronomy import compute_moon_ephemeris, compute_night_bounds
from astroplan.domain.models import NightBounds, Site, TwilightMode
from astroplan.domain.night_summary import NightCategory, summarize_night
from astroplan.services.weather import WeatherService

WEEK_NIGHTS = 7


class WeekNight(BaseModel):
    night_date: date
    night_bounds: NightBounds
    moon_illumination_pct: float
    moon_free_dark_minutes: float
    category: NightCategory
    mean_cloud_cover_pct: float | None = None
    max_wind_kmh: float | None = None
    max_gusts_kmh: float | None = None
    rating_fr: str = ""
    clear_window_start_utc: datetime | None = None
    clear_window_end_utc: datetime | None = None


class WeekAhead(BaseModel):
    weather_available: bool
    # Heure du téléchargement de la prévision ; `stale` : prévision périmée servie hors ligne
    fetched_at_utc: datetime | None = None
    stale: bool = False
    best_night_date: date | None = None
    nights: list[WeekNight] = Field(default_factory=list)


def _astro_nights(site: Site, start: date, mode: TwilightMode, days: int) -> list[WeekNight]:
    nights: list[WeekNight] = []
    for i in range(days):
        nb = compute_night_bounds(site, start + timedelta(days=i), mode)
        summary = summarize_night(nb, compute_moon_ephemeris(site, nb))
        nights.append(
            WeekNight(
                night_date=nb.night_date,
                night_bounds=nb,
                moon_illumination_pct=summary.illumination_pct,
                moon_free_dark_minutes=summary.moon_free_dark_minutes,
                category=summary.category,
            )
        )
    return nights


def _best_night(nights: list[WeekNight]) -> date | None:
    """Nuit la moins nuageuse puis la plus longue sans Lune (jamais un jour sans nuit noire)."""
    nights = [n for n in nights if n.night_bounds.duration_minutes > 0.0]
    if not nights:
        return None
    rated = [n for n in nights if n.mean_cloud_cover_pct is not None]
    if rated:
        return min(
            rated, key=lambda n: (n.mean_cloud_cover_pct or 0.0, -n.moon_free_dark_minutes)
        ).night_date
    return max(nights, key=lambda n: n.moon_free_dark_minutes).night_date


async def compute_week_ahead(
    weather: WeatherService, site: Site, start: date, mode: TwilightMode
) -> WeekAhead:
    nights = await asyncio.to_thread(_astro_nights, site, start, mode, WEEK_NIGHTS)
    # La dernière nuit se termine le lendemain matin : 8 jours de prévisions
    fetched = await weather.get_range_payload(site, start, WEEK_NIGHTS + 1)
    if fetched is not None:
        for i, night in enumerate(nights):
            fc = weather.parse_hourly(
                fetched.payload, night.night_bounds, fetched.from_cache, site.timezone
            )
            if fc.available:
                nights[i] = night.model_copy(
                    update={
                        "mean_cloud_cover_pct": fc.mean_cloud_cover_pct,
                        "max_wind_kmh": fc.max_wind_kmh,
                        "max_gusts_kmh": fc.max_gusts_kmh,
                        "rating_fr": fc.rating_fr,
                        "clear_window_start_utc": fc.clear_window_start_utc,
                        "clear_window_end_utc": fc.clear_window_end_utc,
                    }
                )
    available = any(n.mean_cloud_cover_pct is not None for n in nights)
    return WeekAhead(
        weather_available=available,
        fetched_at_utc=fetched.fetched_at if fetched is not None and available else None,
        stale=fetched is not None and available and fetched.stale,
        best_night_date=_best_night(nights),
        nights=nights,
    )
