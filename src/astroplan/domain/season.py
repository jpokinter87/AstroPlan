"""Saison favorable par cible : mois où elle est bien placée la nuit (piste 4).

Calcul allégé (minutes visibles seulement) pour toutes les cibles, la nuit du 15 de chaque mois.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import date, timedelta

import astropy.units as u
import numpy as np
from astropy.coordinates import CIRS, SkyCoord
from astropy.time import Time
from pydantic import BaseModel

from astroplan.domain.astronomy import (
    _site_location,
    _vectorized_altaz_from_cirs,
    compute_night_bounds,
)
from astroplan.domain.horizon import horizon_altitude_array
from astroplan.domain.models import Site, Target, TwilightMode

SEASON_STEP_MINUTES = 20.0
# Mois favorable : au moins 2 h visibles et au moins 25 % de la nuit noire du mois.
FAVORABLE_MIN_MINUTES = 120.0
FAVORABLE_NIGHT_FRACTION = 0.25
# Écart d'altitude considéré comme égalité (absorbe l'erreur de phase du pas de 20 min au transit).
ALTITUDE_TIE_TOLERANCE_DEG = 1.0


class TargetSeason(BaseModel):
    good_months: list[int]
    best_month: int | None = None


def _month_visibility(
    site: Site, targets: Sequence[Target], year: int, month: int, twilight_mode: TwilightMode
) -> tuple[np.ndarray, np.ndarray, float]:
    """(minutes visibles, altitude max visible) par cible et durée de nuit pour le 15 du mois."""
    bounds = compute_night_bounds(site, date(year, month, 15), twilight_mode)
    n = len(targets)
    duration = bounds.duration_minutes
    if duration <= 0.0:
        return np.zeros(n), np.zeros(n), 0.0

    n_steps = max(2, int(math.ceil(duration / SEASON_STEP_MINUTES)) + 1)
    offsets = np.linspace(0.0, duration, n_steps)
    times = Time(bounds.night_start_utc) + offsets * u.min
    mid = Time(bounds.night_start_utc + timedelta(minutes=duration / 2.0))

    cirs = SkyCoord(
        ra=[t.ra_deg for t in targets] * u.deg,
        dec=[t.dec_deg for t in targets] * u.deg,
        frame="icrs",
    ).transform_to(CIRS(obstime=mid))
    location = _site_location(site)
    era = np.asarray(times.earth_rotation_angle(longitude=location.lon).rad)
    alts, azs = _vectorized_altaz_from_cirs(
        np.asarray(cirs.ra.rad, dtype=np.float64),
        np.asarray(cirs.dec.rad, dtype=np.float64),
        era,
        math.radians(site.latitude_deg),
    )
    horizon = horizon_altitude_array(site.horizon_points, azs.ravel()).reshape(azs.shape)
    visible = alts >= np.maximum(horizon, site.min_useful_altitude_deg)

    # Intégration par intervalles : un intervalle compte s'il est visible aux deux bouts,
    # pour moitié à une transition (n échantillons = n − 1 intervalles).
    step = duration / (n_steps - 1)
    both = (visible[:, :-1] & visible[:, 1:]).sum(axis=1)
    edges = (visible[:, :-1] ^ visible[:, 1:]).sum(axis=1)
    minutes = (both + 0.5 * edges) * step
    max_alt = np.where(visible, alts, 0.0).max(axis=1)
    return minutes, max_alt, duration


def compute_season(
    site: Site,
    targets: Sequence[Target],
    year: int,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
) -> dict[str, TargetSeason]:
    """Mois favorables et mois idéal de chaque cible pour l'année donnée."""
    if not targets:
        return {}
    minutes = np.zeros((len(targets), 12))
    max_alt = np.zeros((len(targets), 12))
    threshold = np.zeros(12)
    for m in range(12):
        minutes[:, m], max_alt[:, m], duration = _month_visibility(
            site, targets, year, m + 1, twilight_mode
        )
        threshold[m] = max(FAVORABLE_MIN_MINUTES, FAVORABLE_NIGHT_FRACTION * duration)

    good = (minutes >= threshold) & (minutes > 0.0)
    result: dict[str, TargetSeason] = {}
    for i, target in enumerate(targets):
        good_months = [m + 1 for m in range(12) if good[i, m]]
        best: int | None = None
        if good_months:
            # Plus haute altitude atteinte dans la nuit noire (à 1° près pour lisser le pas
            # de 20 min au transit), départagée par le plus de minutes visibles.
            peak_alt = max(max_alt[i, mo - 1] for mo in good_months)
            near_peak = [
                mo
                for mo in good_months
                if max_alt[i, mo - 1] >= peak_alt - ALTITUDE_TIE_TOLERANCE_DEG
            ]
            best = max(near_peak, key=lambda mo: (minutes[i, mo - 1], max_alt[i, mo - 1]))
        result[target.id] = TargetSeason(good_months=good_months, best_month=best)
    return result
