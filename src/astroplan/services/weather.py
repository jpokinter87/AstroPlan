"""Client Open-Meteo avec cache local TTL 1h : nébulosité, vent et risque de buée."""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta, tzinfo
from datetime import timezone as dt_timezone
from pathlib import Path
from typing import Any, NamedTuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from pydantic import BaseModel, Field

from astroplan.domain.models import NightBounds, Site
from astroplan.storage.files import write_bytes_atomic

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

# Fenêtre dégagée (calibrage initial) : heure « claire » si couverture totale ≤ seuil,
# fenêtre retenue seulement si elle dure au moins CLEAR_WINDOW_MIN_MINUTES dans la nuit.
CLEAR_SKY_MAX_CLOUD_PCT = 30.0
CLEAR_WINDOW_MIN_MINUTES = 60.0

# Seuils météo astronomique enrichie (jet-stream 250–300 hPa, amplitude thermique ΔT, aérosols)
JET_GOOD_MAX_KMH = 70.0
JET_MID_MAX_KMH = 125.0
FOCUS_DRIFT_MIN_DELTA_C = 4.0
AOD_GOOD_MAX = 0.15
AOD_MID_MAX = 0.35
DUST_GOOD_MAX_UG_M3 = 20.0
DUST_MID_MAX_UG_M3 = 50.0
# Open-Meteo Air Quality (CAMS) couvre environ J-2 à J+5
AIR_QUALITY_MAX_FUTURE_DAYS = 5

# Modèles comparés pour l'indicateur de fiabilité (identifiants Open-Meteo, libellés FR)
WEATHER_MODELS: list[tuple[str, str]] = [
    ("meteofrance_seamless", "Météo-France"),
    ("ecmwf_ifs025", "ECMWF"),
    ("icon_seamless", "ICON (DWD)"),
    ("gfs_seamless", "GFS"),
    ("ukmo_seamless", "UKMO"),
]
MODELS_PARAM = ",".join(model_id for model_id, _ in WEATHER_MODELS)
# Écart (points de couverture moyenne) entre le modèle le plus et le moins nuageux
MODELS_AGREE_MAX_SPREAD = 20.0
MODELS_PARTIAL_MAX_SPREAD = 45.0


class WeatherHour(BaseModel):
    time_local: str
    time_utc: datetime | None = None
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
    gusts_kmh: float | None = None
    jet_stream_kmh: float | None = None
    visibility_km: float | None = None
    rain_probability_pct: float | None = None
    aerosol_optical_depth: float | None = None
    dust_ug_m3: float | None = None


class ModelCloud(BaseModel):
    model_id: str
    label_fr: str
    mean_cloud_cover_pct: float


class ModelSpread(BaseModel):
    models: list[ModelCloud]
    spread_pct: float
    agreement_fr: str


class WeatherForecast(BaseModel):
    available: bool
    from_cache: bool = False
    rating_fr: str = ""
    mean_cloud_cover_pct: float | None = None
    max_wind_kmh: float | None = None
    max_gusts_kmh: float | None = None
    dew_risk_any: bool = False
    # Jet-stream (250–300 hPa) -> indicateur de seeing
    mean_jet_stream_kmh: float | None = None
    max_jet_stream_kmh: float | None = None
    seeing_hint_fr: str | None = None
    # Amplitude thermique nocturne -> dérive de mise au point
    temp_min_c: float | None = None
    temp_max_c: float | None = None
    temp_delta_c: float | None = None
    temp_max_drop_per_hour_c: float | None = None
    focus_drift_risk: bool = False
    # Aérosols / poussières (Open-Meteo Air Quality, optionnel)
    mean_aod: float | None = None
    max_dust_ug_m3: float | None = None
    transparency_hint_fr: str | None = None
    message_fr: str | None = None
    hours: list[WeatherHour] = Field(default_factory=list)
    clear_window_start_utc: datetime | None = None
    clear_window_end_utc: datetime | None = None
    # Accord entre modèles météo (vide si la comparaison est indisponible)
    models: list[ModelCloud] = Field(default_factory=list)
    models_spread_pct: float | None = None
    agreement_fr: str | None = None
    # Heure du téléchargement de la prévision ; `stale` : prévision périmée servie hors ligne
    fetched_at_utc: datetime | None = None
    stale: bool = False


class FetchedPayload(NamedTuple):
    """Réponse Open-Meteo brute et son origine."""

    payload: dict[str, Any]
    from_cache: bool
    fetched_at: datetime
    stale: bool


def _night_hours(
    payload: dict[str, Any], night_bounds: NightBounds, timezone: str = "UTC"
) -> list[tuple[int, str, datetime]]:
    """(index, heure locale, heure UTC) des heures Open-Meteo qui recoupent la nuit utile."""
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict):
        return []
    # Open-Meteo étiquette toute la série avec un décalage fixe (`utc_offset_seconds`),
    # sans suivre l'heure d'été : le fuseau nommé ne sert qu'en l'absence de ce champ.
    offset = payload.get("utc_offset_seconds")
    tz_info: tzinfo
    if isinstance(offset, int) and not isinstance(offset, bool):
        tz_info = dt_timezone(timedelta(seconds=offset))
    else:
        tz_name = str(payload.get("timezone") or timezone or "UTC")
        try:
            tz_info = ZoneInfo(tz_name)
        except (ZoneInfoNotFoundError, ValueError):
            tz_info = ZoneInfo("UTC")
    one_hour = timedelta(hours=1)

    result: list[tuple[int, str, datetime]] = []
    for i, t_str in enumerate(hourly.get("time") or []):
        try:
            dt = datetime.fromisoformat(t_str)
        except ValueError:
            continue
        dt_utc = (
            dt.astimezone(UTC)
            if dt.tzinfo is not None
            else dt.replace(tzinfo=tz_info).astimezone(UTC)
        )
        # L'heure h couvre [h, h + 1 h[ : on garde celles qui recoupent la nuit utile
        if dt_utc + one_hour > night_bounds.night_start_utc and dt_utc < night_bounds.night_end_utc:
            result.append((i, t_str, dt_utc))
    return result


def summarize_models(
    payload: dict[str, Any], night_bounds: NightBounds, timezone: str = "UTC"
) -> ModelSpread | None:
    """Couverture nuageuse moyenne de la nuit par modèle et niveau d'accord (≥ 2 modèles)."""
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict):
        return None
    indices = [i for i, _, _ in _night_hours(payload, night_bounds, timezone)]
    models: list[ModelCloud] = []
    for model_id, label in WEATHER_MODELS:
        series = hourly.get(f"cloud_cover_{model_id}") or []
        values = [float(series[i]) for i in indices if i < len(series) and series[i] is not None]
        if values:
            models.append(
                ModelCloud(
                    model_id=model_id,
                    label_fr=label,
                    mean_cloud_cover_pct=round(sum(values) / len(values), 1),
                )
            )
    if len(models) < 2:
        return None
    means = [m.mean_cloud_cover_pct for m in models]
    spread = round(max(means) - min(means), 1)
    if spread <= MODELS_AGREE_MAX_SPREAD:
        agreement = "Modèles d'accord"
    elif spread <= MODELS_PARTIAL_MAX_SPREAD:
        agreement = "Modèles partiellement d'accord"
    else:
        agreement = "Prévision incertaine : les modèles divergent"
    return ModelSpread(models=models, spread_pct=spread, agreement_fr=agreement)


def find_clear_window(
    hours: Sequence[WeatherHour], night_bounds: NightBounds
) -> tuple[datetime, datetime] | None:
    """Plus longue suite d'heures claires consécutives dans la nuit (la plus précoce si égalité).

    Chaque heure couvre [h, h + 1 h[. Une heure sans couverture nuageuse connue n'est pas claire.
    """
    one_hour = timedelta(hours=1)
    best: tuple[datetime, datetime] | None = None
    best_minutes = 0.0
    run_start: datetime | None = None
    run_end: datetime | None = None

    def close_run() -> None:
        nonlocal best, best_minutes
        if run_start is None or run_end is None:
            return
        start = max(run_start, night_bounds.night_start_utc)
        end = min(run_end, night_bounds.night_end_utc)
        minutes = (end - start).total_seconds() / 60.0
        if minutes >= CLEAR_WINDOW_MIN_MINUTES and minutes > best_minutes:
            best, best_minutes = (start, end), minutes

    timed = sorted(((h.time_utc, h) for h in hours if h.time_utc is not None), key=lambda p: p[0])
    for t, h in timed:
        clear = h.cloud_cover_pct is not None and h.cloud_cover_pct <= CLEAR_SKY_MAX_CLOUD_PCT
        if clear and run_end is not None and t == run_end:
            run_end = t + one_hour
            continue
        close_run()
        run_start, run_end = (t, t + one_hour) if clear else (None, None)
    close_run()
    return best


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
        return self.parse_hourly(raw_payload, night_bounds, True, timezone=site.timezone)

    def _site_snapshot_path(self, site: Site) -> Path:
        """Dernière prévision « 7 nuits » du lieu, sans date : relue hors ligne plus tard."""
        raw = f"site_{site.latitude_deg:.2f}_{site.longitude_deg:.2f}_{site.timezone}"
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
        return self.cache_dir / f"weather_site_{digest}.json"

    def _read_cache_raw(self, cache_path: Path, max_age: float | None) -> FetchedPayload | None:
        """Cache disque d'âge < `max_age` secondes (None : tout âge, servi comme périmé)."""
        if not cache_path.is_file():
            return None
        try:
            mtime = cache_path.stat().st_mtime
            if max_age is not None and time.time() - mtime >= max_age:
                return None
            data = json.loads(cache_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if not isinstance(data, dict):
            return None
        fetched_at = datetime.fromtimestamp(mtime, UTC)
        return FetchedPayload(data, True, fetched_at, stale=max_age is None)

    @staticmethod
    def _write_cache_raw(cache_path: Path, payload: dict[str, Any]) -> None:
        write_bytes_atomic(cache_path, json.dumps(payload).encode("utf-8"))

    async def _fetch_payload(
        self,
        site: Site,
        start: date,
        end: date,
        cache_path: Path,
        models: str | None = None,
        fallback: Path | None = None,
    ) -> FetchedPayload | None:
        """Prévisions horaires brutes [start, end] : cache frais, sinon Open-Meteo.

        Hors ligne : le cache périmé, puis `fallback` (instantané du lieu) ; sinon None.
        """
        cached = await asyncio.to_thread(self._read_cache_raw, cache_path, self.ttl_seconds)
        if cached is not None:
            return cached
        params = {
            "latitude": f"{site.latitude_deg:.4f}",
            "longitude": f"{site.longitude_deg:.4f}",
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "timezone": site.timezone or "UTC",
        }
        if models:
            params["models"] = models
            params["hourly"] = "cloud_cover"
        else:
            params["hourly"] = ",".join(
                [
                    "cloud_cover",
                    "cloud_cover_low",
                    "cloud_cover_mid",
                    "cloud_cover_high",
                    "temperature_2m",
                    "relative_humidity_2m",
                    "dew_point_2m",
                    "wind_speed_10m",
                    "wind_gusts_10m",
                    "wind_speed_250hPa",
                    "wind_speed_300hPa",
                    "visibility",
                    "precipitation_probability",
                ]
            )
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.get(OPEN_METEO_URL, params=params)
                resp.raise_for_status()
                payload: dict[str, Any] = resp.json()
        except (httpx.HTTPError, ValueError):
            for path in (cache_path, fallback):
                if path is not None:
                    old = await asyncio.to_thread(self._read_cache_raw, path, None)
                    if old is not None:
                        return old
            return None
        await asyncio.to_thread(self._write_cache_raw, cache_path, payload)
        return FetchedPayload(payload, False, datetime.now(UTC), False)

    async def get_range_payload(self, site: Site, start: date, days: int) -> FetchedPayload | None:
        """Prévisions brutes sur `days` jours dès `start` (un seul appel, cache dédié).

        Chaque téléchargement devient aussi la dernière prévision du lieu (hors ligne).
        """
        delta_days = (start - date.today()).days
        if delta_days < -2 or delta_days + days - 1 > 15:
            return None
        raw = (
            f"range_{site.latitude_deg:.2f}_{site.longitude_deg:.2f}_{start}_{days}_{site.timezone}"
        )
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
        cache_path = self.cache_dir / f"weather_week_{digest}.json"
        snapshot = self._site_snapshot_path(site)
        fetched = await self._fetch_payload(
            site, start, start + timedelta(days=days - 1), cache_path, fallback=snapshot
        )
        if fetched is not None and not fetched.from_cache:
            await asyncio.to_thread(self._write_cache_raw, snapshot, fetched.payload)
        return fetched

    async def _fetch_air_quality_payload(
        self,
        site: Site,
        start: date,
        end: date,
        cache_path: Path,
    ) -> FetchedPayload | None:
        """Prévisions horaires Open-Meteo Air Quality (AOD, poussières) : cache ou réseau."""
        cached = await asyncio.to_thread(self._read_cache_raw, cache_path, self.ttl_seconds)
        if cached is not None:
            return cached
        params = {
            "latitude": f"{site.latitude_deg:.4f}",
            "longitude": f"{site.longitude_deg:.4f}",
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "timezone": site.timezone or "UTC",
            "hourly": "aerosol_optical_depth,dust",
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.get(AIR_QUALITY_URL, params=params)
                resp.raise_for_status()
                payload: dict[str, Any] = resp.json()
        except (httpx.HTTPError, ValueError):
            return await asyncio.to_thread(self._read_cache_raw, cache_path, None)
        await asyncio.to_thread(self._write_cache_raw, cache_path, payload)
        return FetchedPayload(payload, False, datetime.now(UTC), False)

    async def get_night_weather(
        self,
        site: Site,
        night_bounds: NightBounds,
        include_aerosols: bool = False,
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
        end = night_bounds.night_date + timedelta(days=1)
        fetch_aq = include_aerosols and delta_days <= AIR_QUALITY_MAX_FUTURE_DAYS
        if fetch_aq:
            fetched, fetched_models, fetched_aq = await asyncio.gather(
                self._fetch_payload(
                    site,
                    night_bounds.night_date,
                    end,
                    cache_path,
                    fallback=self._site_snapshot_path(site),
                ),
                self._fetch_payload(
                    site,
                    night_bounds.night_date,
                    end,
                    cache_path.with_name(cache_path.stem + "_models.json"),
                    models=MODELS_PARAM,
                ),
                self._fetch_air_quality_payload(
                    site,
                    night_bounds.night_date,
                    end,
                    cache_path.with_name(cache_path.stem + "_aq.json"),
                ),
            )
        else:
            fetched, fetched_models = await asyncio.gather(
                self._fetch_payload(
                    site,
                    night_bounds.night_date,
                    end,
                    cache_path,
                    fallback=self._site_snapshot_path(site),
                ),
                self._fetch_payload(
                    site,
                    night_bounds.night_date,
                    end,
                    cache_path.with_name(cache_path.stem + "_models.json"),
                    models=MODELS_PARAM,
                ),
            )
            fetched_aq = None
        if fetched is None:
            return WeatherForecast(
                available=False,
                message_fr="Météo indisponible (hors-ligne ou service Open-Meteo injoignable).",
            )
        forecast = self.parse_hourly(
            fetched.payload, night_bounds, fetched.from_cache, timezone=site.timezone
        )
        if forecast.available:
            forecast = forecast.model_copy(
                update={"fetched_at_utc": fetched.fetched_at, "stale": fetched.stale}
            )
        if fetched_aq is not None and forecast.available:
            forecast = merge_air_quality(forecast, fetched_aq.payload, night_bounds, site.timezone)
        spread = (
            summarize_models(fetched_models.payload, night_bounds, site.timezone)
            if fetched_models is not None and forecast.available
            else None
        )
        if spread is None:
            return forecast
        return forecast.model_copy(
            update={
                "models": spread.models,
                "models_spread_pct": spread.spread_pct,
                "agreement_fr": spread.agreement_fr,
            }
        )

    def parse_hourly(
        self,
        payload: dict[str, Any],
        night_bounds: NightBounds,
        from_cache: bool,
        timezone: str = "UTC",
    ) -> WeatherForecast:
        if night_bounds.duration_minutes <= 0.0:
            return WeatherForecast(
                available=False,
                from_cache=from_cache,
                message_fr="Pas de nuit noire à cette date : aucune prévision nocturne à noter.",
            )
        hourly = payload.get("hourly")
        if not isinstance(hourly, dict) or not hourly.get("time"):
            return WeatherForecast(
                available=False,
                message_fr="Données météo horaires incomplètes.",
            )

        clouds = hourly.get("cloud_cover", [])
        c_low = hourly.get("cloud_cover_low", [])
        c_mid = hourly.get("cloud_cover_mid", [])
        c_high = hourly.get("cloud_cover_high", [])
        temps = hourly.get("temperature_2m", [])
        hums = hourly.get("relative_humidity_2m", [])
        dews = hourly.get("dew_point_2m", [])
        winds = hourly.get("wind_speed_10m", [])
        gusts = hourly.get("wind_gusts_10m", [])
        jet250 = hourly.get("wind_speed_250hPa", [])
        jet300 = hourly.get("wind_speed_300hPa", [])
        visibs = hourly.get("visibility", [])
        rains = hourly.get("precipitation_probability", [])

        def value(series: list[Any], i: int) -> float | None:
            return float(series[i]) if i < len(series) and series[i] is not None else None

        hours: list[WeatherHour] = []
        for i, t_str, dt_utc in _night_hours(payload, night_bounds, timezone):
            cc = float(clouds[i]) if i < len(clouds) and clouds[i] is not None else None
            temp = float(temps[i]) if i < len(temps) and temps[i] is not None else None
            dew = float(dews[i]) if i < len(dews) and dews[i] is not None else None
            spread = round(temp - dew, 1) if temp is not None and dew is not None else None
            dew_risk = spread is not None and spread < 3.0
            j_vals = [v for v in (value(jet250, i), value(jet300, i)) if v is not None]
            jet_kmh = round(max(j_vals), 1) if j_vals else None

            hours.append(
                WeatherHour(
                    time_local=t_str,
                    time_utc=dt_utc,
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
                    gusts_kmh=value(gusts, i),
                    jet_stream_kmh=jet_kmh,
                    visibility_km=(
                        round(v / 1000.0, 1) if (v := value(visibs, i)) is not None else None
                    ),
                    rain_probability_pct=value(rains, i),
                )
            )

        if not hours:
            return WeatherForecast(
                available=False, message_fr="Aucune tranche horaire nocturne trouvée."
            )

        valid_clouds = [h.cloud_cover_pct for h in hours if h.cloud_cover_pct is not None]
        valid_winds = [h.wind_kmh for h in hours if h.wind_kmh is not None]
        valid_gusts = [h.gusts_kmh for h in hours if h.gusts_kmh is not None]
        valid_jets = [h.jet_stream_kmh for h in hours if h.jet_stream_kmh is not None]
        valid_temps = [h.temperature_c for h in hours if h.temperature_c is not None]
        max_wind = round(max(valid_winds), 1) if valid_winds else None
        max_gusts = round(max(valid_gusts), 1) if valid_gusts else None
        dew_any = any(h.dew_risk for h in hours)

        mean_jet = round(sum(valid_jets) / len(valid_jets), 1) if valid_jets else None
        max_jet = round(max(valid_jets), 1) if valid_jets else None
        seeing_hint = _seeing_hint(mean_jet)

        temp_min = round(min(valid_temps), 1) if valid_temps else None
        temp_max = round(max(valid_temps), 1) if valid_temps else None
        temp_delta: float | None = None
        temp_max_drop: float | None = None
        focus_drift_risk = False
        if len(valid_temps) >= 2 and temp_min is not None and temp_max is not None:
            temp_delta = round(temp_max - temp_min, 1)
            drops = [a - b for a, b in zip(valid_temps, valid_temps[1:], strict=False) if a > b]
            temp_max_drop = round(max(drops), 1) if drops else 0.0
            focus_drift_risk = temp_delta >= FOCUS_DRIFT_MIN_DELTA_C

        if not valid_clouds:
            return WeatherForecast(
                available=False,
                from_cache=from_cache,
                rating_fr="Indisponible (couverture nuageuse manquante)",
                mean_cloud_cover_pct=None,
                max_wind_kmh=max_wind,
                max_gusts_kmh=max_gusts,
                dew_risk_any=dew_any,
                mean_jet_stream_kmh=mean_jet,
                max_jet_stream_kmh=max_jet,
                seeing_hint_fr=seeing_hint,
                temp_min_c=temp_min,
                temp_max_c=temp_max,
                temp_delta_c=temp_delta,
                temp_max_drop_per_hour_c=temp_max_drop,
                focus_drift_risk=focus_drift_risk,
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

        window = find_clear_window(hours, night_bounds)
        return WeatherForecast(
            available=True,
            from_cache=from_cache,
            rating_fr=rating,
            mean_cloud_cover_pct=mean_cloud,
            max_wind_kmh=max_wind,
            max_gusts_kmh=max_gusts,
            dew_risk_any=dew_any,
            mean_jet_stream_kmh=mean_jet,
            max_jet_stream_kmh=max_jet,
            seeing_hint_fr=seeing_hint,
            temp_min_c=temp_min,
            temp_max_c=temp_max,
            temp_delta_c=temp_delta,
            temp_max_drop_per_hour_c=temp_max_drop,
            focus_drift_risk=focus_drift_risk,
            hours=hours,
            clear_window_start_utc=window[0] if window else None,
            clear_window_end_utc=window[1] if window else None,
        )


def _seeing_hint(mean_jet_kmh: float | None) -> str | None:
    if mean_jet_kmh is None:
        return None
    if mean_jet_kmh <= JET_GOOD_MAX_KMH:
        return "Bon (jet calme)"
    if mean_jet_kmh <= JET_MID_MAX_KMH:
        return "Moyen (jet modéré)"
    return "Turbulent (jet-stream fort)"


def merge_air_quality(
    forecast: WeatherForecast,
    payload: dict[str, Any],
    night_bounds: NightBounds,
    timezone: str = "UTC",
) -> WeatherForecast:
    """Fusionne AOD et poussières Open-Meteo Air Quality dans les heures nocturnes existantes."""
    hourly = payload.get("hourly")
    if not isinstance(hourly, dict) or not hourly.get("time"):
        return forecast

    aod_series = hourly.get("aerosol_optical_depth", [])
    dust_series = hourly.get("dust", [])

    by_utc: dict[datetime, tuple[float | None, float | None]] = {}
    by_local: dict[str, tuple[float | None, float | None]] = {}
    for i, t_str, dt_utc in _night_hours(payload, night_bounds, timezone):
        aod = (
            round(float(aod_series[i]), 2)
            if i < len(aod_series) and aod_series[i] is not None
            else None
        )
        dust = (
            round(float(dust_series[i]), 1)
            if i < len(dust_series) and dust_series[i] is not None
            else None
        )
        by_utc[dt_utc] = (aod, dust)
        by_local[t_str[:16]] = (aod, dust)

    if not by_utc:
        return forecast

    updated_hours: list[WeatherHour] = []
    valid_aod: list[float] = []
    valid_dust: list[float] = []
    for h in forecast.hours:
        pair = by_utc.get(h.time_utc) if h.time_utc is not None else by_local.get(h.time_local[:16])
        if pair is None:
            updated_hours.append(h)
            continue
        aod_v, dust_v = pair
        if aod_v is not None:
            valid_aod.append(aod_v)
        if dust_v is not None:
            valid_dust.append(dust_v)
        updated_hours.append(
            h.model_copy(update={"aerosol_optical_depth": aod_v, "dust_ug_m3": dust_v})
        )

    if not valid_aod and not valid_dust:
        return forecast

    mean_aod = round(sum(valid_aod) / len(valid_aod), 2) if valid_aod else None
    max_dust = round(max(valid_dust), 1) if valid_dust else None
    if (mean_aod is not None and mean_aod > AOD_MID_MAX) or (
        max_dust is not None and max_dust > DUST_MID_MAX_UG_M3
    ):
        hint = "Transparence dégradée (brume / poussières)"
    elif (mean_aod is not None and mean_aod > AOD_GOOD_MAX) or (
        max_dust is not None and max_dust > DUST_GOOD_MAX_UG_M3
    ):
        hint = "Transparence moyenne (voile léger)"
    else:
        hint = "Bonne transparence"

    return forecast.model_copy(
        update={
            "hours": updated_hours,
            "mean_aod": mean_aod,
            "max_dust_ug_m3": max_dust,
            "transparency_hint_fr": hint,
        }
    )
