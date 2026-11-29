"""Client Open-Meteo avec cache local TTL 1h : nébulosité, vent et risque de buée."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from pydantic import BaseModel, Field

from astroplan.domain.models import NightBounds, Site

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


class WeatherHour(BaseModel):
    time_local: str
    cloud_cover_pct: float | None = None
    cloud_low_pct: float | None = None
    cloud_mid_pct: float | None = None
    cloud_high_pct: float | None = None
    temperature_c: float | None = None
    humidity_pct: float | None = None
    dew_point_c: float | None = None
    dew_spread_c: float | None = None
    dew_risk: bool = False
    wind_kmh: float | None = None


class WeatherForecast(BaseModel):
    available: bool
    from_cache: bool = False
    rating_fr: str = ""
    mean_cloud_cover_pct: float | None = None
    max_wind_kmh: float | None = None
    dew_risk_any: bool = False
    message_fr: str | None = None
    hours: list[WeatherHour] = Field(default_factory=list)


class WeatherService:
    """Récupère les prévisions horaires Open-Meteo avec cache disque et repli hors-ligne."""

    def __init__(
        self,
        cache_dir: Path,
        ttl_seconds: float = 3600.0,
        timeout_sec: float = 5.0,
    ) -> None:
        self.cache_dir = cache_dir
        self.ttl_seconds = ttl_seconds
        self.timeout_sec = timeout_sec
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(self, lat: float, lon: float, night_date: date, tz: str) -> Path:
        raw = f"{lat:.2f}_{lon:.2f}_{night_date.isoformat()}_{tz}"
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
        return self.cache_dir / f"weather_{digest}.json"

    def get_cached_night_weather(
        self,
        site: Site,
        night_bounds: NightBounds,
    ) -> WeatherForecast | None:
        """Retourne la météo mise en cache disque (sans appel réseau), ou None."""
        cache_path = self._cache_path(
            site.latitude_deg, site.longitude_deg, night_bounds.night_date, site.timezone
        )
        if not cache_path.is_file():
            return None
        try:
            if (time.time() - cache_path.stat().st_mtime) >= self.ttl_seconds:
                return None
            raw_payload = json.loads(cache_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return self._parse_hourly(raw_payload, night_bounds, True, timezone=site.timezone)

    def _read_cache_raw(self, cache_path: Path) -> dict[str, Any] | None:
        if not cache_path.is_file():
            return None
        try:
            age = time.time() - cache_path.stat().st_mtime
            if age < self.ttl_seconds:
                data = json.loads(cache_path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    return data
        except (OSError, ValueError):
            return None
        return None

    @staticmethod
    def _write_cache_raw(cache_path: Path, payload: dict[str, Any]) -> None:
        tmp_path = cache_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload), encoding="utf-8")
        os.replace(tmp_path, cache_path)

    async def get_night_weather(
        self,
        site: Site,
        night_bounds: NightBounds,
    ) -> WeatherForecast:
        today = date.today()
        delta_days = (night_bounds.night_date - today).days
        if delta_days < -2 or delta_days > 15:
            return WeatherForecast(
                available=False,
                message_fr=(
                    "Prévisions Open-Meteo disponibles uniquement entre J-2 et J+15 "
                    "(la planification astronomique reste 100 % fonctionnelle)."
                ),
            )

        cache_path = self._cache_path(
            site.latitude_deg, site.longitude_deg, night_bounds.night_date, site.timezone
        )
        raw_payload = await asyncio.to_thread(self._read_cache_raw, cache_path)
        from_cache = raw_payload is not None

        if raw_payload is None:
            end_date = night_bounds.night_date + timedelta(days=1)
            params = {
                "latitude": f"{site.latitude_deg:.4f}",
                "longitude": f"{site.longitude_deg:.4f}",
                "start_date": night_bounds.night_date.isoformat(),
                "end_date": end_date.isoformat(),
                "timezone": site.timezone or "UTC",
                "hourly": ",".join(
                    [
                        "cloud_cover",
                        "cloud_cover_low",
                        "cloud_cover_mid",
                        "cloud_cover_high",
                        "temperature_2m",
                        "relative_humidity_2m",
                        "dew_point_2m",
                        "wind_speed_10m",
                    ]
                ),
            }
            try:
                async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                    resp = await client.get(OPEN_METEO_URL, params=params)
                    resp.raise_for_status()
                    raw_payload = resp.json()
                    await asyncio.to_thread(self._write_cache_raw, cache_path, raw_payload)
            except (httpx.HTTPError, ValueError):
                return WeatherForecast(
                    available=False,
                    message_fr="Météo indisponible (hors-ligne ou service Open-Meteo injoignable).",
                )

        return self._parse_hourly(raw_payload, night_bounds, from_cache, timezone=site.timezone)

    def _parse_hourly(
        self,
        payload: dict[str, Any],
        night_bounds: NightBounds,
        from_cache: bool,
        timezone: str = "UTC",
    ) -> WeatherForecast:
        hourly = payload.get("hourly")
        if not isinstance(hourly, dict) or not hourly.get("time"):
            return WeatherForecast(
                available=False,
                message_fr="Données météo horaires incomplètes.",
            )

        times: list[str] = hourly["time"]
        clouds = hourly.get("cloud_cover", [])
        c_low = hourly.get("cloud_cover_low", [])
        c_mid = hourly.get("cloud_cover_mid", [])
        c_high = hourly.get("cloud_cover_high", [])
        temps = hourly.get("temperature_2m", [])
        hums = hourly.get("relative_humidity_2m", [])
        dews = hourly.get("dew_point_2m", [])
        winds = hourly.get("wind_speed_10m", [])

        tz_name = str(payload.get("timezone") or timezone or "UTC")
        try:
            tz_info = ZoneInfo(tz_name)
        except (ZoneInfoNotFoundError, ValueError):
            tz_info = ZoneInfo("UTC")

        # Fenêtre exacte de la nuit utile (marge ±30 min pour inclure les heures pleines de bord)
        win_start = night_bounds.night_start_utc - timedelta(minutes=30)
        win_end = night_bounds.night_end_utc + timedelta(minutes=30)

        hours: list[WeatherHour] = []
        for i, t_str in enumerate(times):
            try:
                dt = datetime.fromisoformat(t_str)
            except ValueError:
                continue
            dt_utc = (
                dt.astimezone(UTC)
                if dt.tzinfo is not None
                else dt.replace(tzinfo=tz_info).astimezone(UTC)
            )
            if not (win_start <= dt_utc <= win_end):
                continue

            cc = float(clouds[i]) if i < len(clouds) and clouds[i] is not None else None
            temp = float(temps[i]) if i < len(temps) and temps[i] is not None else None
            dew = float(dews[i]) if i < len(dews) and dews[i] is not None else None
            spread = round(temp - dew, 1) if temp is not None and dew is not None else None
            dew_risk = spread is not None and spread < 3.0

            hours.append(
                WeatherHour(
                    time_local=t_str,
                    cloud_cover_pct=round(cc, 1) if cc is not None else None,
                    cloud_low_pct=float(c_low[i])
                    if i < len(c_low) and c_low[i] is not None
                    else None,
                    cloud_mid_pct=float(c_mid[i])
                    if i < len(c_mid) and c_mid[i] is not None
                    else None,
                    cloud_high_pct=(
                        float(c_high[i]) if i < len(c_high) and c_high[i] is not None else None
                    ),
                    temperature_c=round(temp, 1) if temp is not None else None,
                    humidity_pct=float(hums[i]) if i < len(hums) and hums[i] is not None else None,
                    dew_point_c=round(dew, 1) if dew is not None else None,
                    dew_spread_c=spread,
                    dew_risk=dew_risk,
                    wind_kmh=round(float(winds[i]), 1)
                    if i < len(winds) and winds[i] is not None
                    else None,
                )
            )

        if not hours:
            return WeatherForecast(
                available=False, message_fr="Aucune tranche horaire nocturne trouvée."
            )

        valid_clouds = [h.cloud_cover_pct for h in hours if h.cloud_cover_pct is not None]
        valid_winds = [h.wind_kmh for h in hours if h.wind_kmh is not None]
        max_wind = round(max(valid_winds), 1) if valid_winds else None
        dew_any = any(h.dew_risk for h in hours)

        if not valid_clouds:
            return WeatherForecast(
                available=False,
                from_cache=from_cache,
                rating_fr="Indisponible (couverture nuageuse manquante)",
                mean_cloud_cover_pct=None,
                max_wind_kmh=max_wind,
                dew_risk_any=dew_any,
                message_fr="Données de couverture nuageuse manquantes pour cette nuit.",
                hours=hours,
            )

        mean_cloud = round(sum(valid_clouds) / len(valid_clouds), 1)

        if mean_cloud <= 15.0:
            rating = "Excellente (ciel dégagé)"
        elif mean_cloud <= 35.0:
            rating = "Correcte (quelques passages nuageux)"
        elif mean_cloud <= 65.0:
            rating = "Mitigée (éclaircies variables)"
        else:
            rating = "Défavorable (couvert)"

        return WeatherForecast(
            available=True,
            from_cache=from_cache,
            rating_fr=rating,
            mean_cloud_cover_pct=mean_cloud,
            max_wind_kmh=max_wind,
            dew_risk_any=dew_any,
            hours=hours,
        )
