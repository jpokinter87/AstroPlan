"""Recherche de ville via l'API de géocodage d'Open-Meteo (déclenchée par l'utilisateur)."""

from __future__ import annotations

from typing import Any

import httpx
from pydantic import BaseModel

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
MAX_RESULTS = 8


class GeocodeResult(BaseModel):
    name: str
    region: str = ""
    country: str = ""
    latitude_deg: float
    longitude_deg: float
    elevation_m: float | None = None
    timezone: str = ""


class GeocodingService:
    def __init__(self, timeout_sec: float = 5.0) -> None:
        self.timeout_sec = timeout_sec

    async def search(self, query: str) -> list[GeocodeResult] | None:
        """Au plus 8 lieux correspondant au texte saisi ; None si le service est injoignable."""
        params = {"name": query, "count": str(MAX_RESULTS), "language": "fr", "format": "json"}
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.get(GEOCODING_URL, params=params)
                resp.raise_for_status()
                payload: Any = resp.json()
        except (httpx.HTTPError, ValueError):
            return None
        if not isinstance(payload, dict):
            return None
        results: list[GeocodeResult] = []
        for raw in payload.get("results") or []:
            if not isinstance(raw, dict):
                continue
            if raw.get("latitude") is None or raw.get("longitude") is None:
                continue
            try:
                result = GeocodeResult(
                    name=str(raw.get("name", "")),
                    region=str(raw.get("admin1") or ""),
                    country=str(raw.get("country") or ""),
                    latitude_deg=float(raw["latitude"]),
                    longitude_deg=float(raw["longitude"]),
                    elevation_m=raw.get("elevation"),
                    timezone=str(raw.get("timezone") or ""),
                )
            except (TypeError, ValueError):  # ValidationError dérive de ValueError
                continue
            results.append(result)
        return results[:MAX_RESULTS]
