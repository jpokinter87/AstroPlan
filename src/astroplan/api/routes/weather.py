"""Routes REST pour la météo nocturne (Open-Meteo)."""

from __future__ import annotations

import asyncio
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.astronomy import compute_night_bounds
from astroplan.domain.models import TwilightMode
from astroplan.services.weather import WeatherForecast

router = APIRouter(prefix="/weather", tags=["weather"])


@router.get("", response_model=WeatherForecast)
async def get_weather(
    site_id: str,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> WeatherForecast:
    site = await asyncio.to_thread(c.sites.get, site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    bounds = await asyncio.to_thread(compute_night_bounds, site, night_date, twilight_mode)
    return await c.weather.get_night_weather(site, bounds)
