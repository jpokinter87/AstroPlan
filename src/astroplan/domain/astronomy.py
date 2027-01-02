"""Moteur astronomique 100 % hors-ligne basé sur Astropy (éphémérides intégrées)."""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

import astropy.units as u
import numpy as np
from astropy.coordinates import (
    CIRS,
    AltAz,
    EarthLocation,
    SkyCoord,
    get_body,
    solar_system_ephemeris,
)
from astropy.time import Time
from astropy.utils import iers
from numpy.typing import NDArray

from astroplan.domain.horizon import horizon_altitude_array
from astroplan.domain.models import (
    MoonSummary,
    NightBounds,
    Site,
    Target,
    TargetVisibility,
    TwilightMode,
    VisibilityInterval,
)

# Garantie 100 % hors-ligne : aucun téléchargement IERS ou éphéméride JPL au runtime
iers.conf.auto_download = False
iers.conf.auto_max_age = None
solar_system_ephemeris.set("builtin")

TWILIGHT_THRESHOLDS: dict[TwilightMode, float] = {
    TwilightMode.ASTRONOMICAL: -18.0,
    TwilightMode.NAUTICAL: -12.0,
    TwilightMode.CIVIL: -6.0,
}


def _site_location(site: Site) -> EarthLocation:
    return EarthLocation(
        lat=site.latitude_deg * u.deg,
        lon=site.longitude_deg * u.deg,
        height=site.elevation_m * u.m,
    )


def _to_utc_datetime(astropy_time: Time) -> datetime:
    dt: datetime = astropy_time.to_datetime(timezone=UTC)
    return dt


def _find_crossing(
    times_sec: NDArray[np.float64],
    values: NDArray[np.float64],
    threshold: float,
    direction: str,
) -> float | None:
    """Trouve le premier franchissement d'un seuil ('down' ou 'up') par interpolation linéaire."""
    diff = values - threshold
    for i in range(len(diff) - 1):
        y0, y1 = float(diff[i]), float(diff[i + 1])
        if direction == "down" and y0 >= 0.0 and y1 < 0.0:
            frac = y0 / (y0 - y1)
            return float(times_sec[i] + frac * (times_sec[i + 1] - times_sec[i]))
        if direction == "up" and y0 < 0.0 and y1 >= 0.0:
            frac = -y0 / (y1 - y0)
            return float(times_sec[i] + frac * (times_sec[i + 1] - times_sec[i]))
    return None


def compute_night_bounds(
    site: Site,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
) -> NightBounds:
    """Calcule les bornes de la nuit (coucher/lever Soleil et crépuscules) pour une date civile.

    `night_date` correspond au soir du début de session (nuit du `night_date` au `night_date + 1`).
    """
    location = _site_location(site)
    # Midi solaire approximatif le jour `night_date` (UTC)
    solar_noon_utc = datetime(
        night_date.year, night_date.month, night_date.day, 12, 0, tzinfo=UTC
    ) - timedelta(hours=site.longitude_deg / 15.0)

    offsets_min = np.arange(0, 24 * 60 + 1, 5, dtype=np.float64)
    offsets_sec = offsets_min * 60.0
    base_time = Time(solar_noon_utc)
    sample_times = base_time + offsets_min * u.min

    altaz_frame = AltAz(obstime=sample_times, location=location)
    sun_altaz = get_body("sun", sample_times, location=location).transform_to(altaz_frame)
    sun_alts = np.asarray(sun_altaz.alt.deg, dtype=np.float64)

    sunset_s = _find_crossing(offsets_sec, sun_alts, -0.833, "down")
    sunrise_s = _find_crossing(offsets_sec, sun_alts, -0.833, "up")
    sunset_utc = solar_noon_utc + timedelta(seconds=sunset_s) if sunset_s is not None else None
    sunrise_utc = solar_noon_utc + timedelta(seconds=sunrise_s) if sunrise_s is not None else None

    # Ordre de repli si le Soleil ne descend pas assez bas (hautes latitudes en été)
    fallback_chain = {
        TwilightMode.ASTRONOMICAL: [
            TwilightMode.ASTRONOMICAL,
            TwilightMode.NAUTICAL,
            TwilightMode.CIVIL,
        ],
        TwilightMode.NAUTICAL: [TwilightMode.NAUTICAL, TwilightMode.CIVIL],
        TwilightMode.CIVIL: [TwilightMode.CIVIL],
    }[twilight_mode]

    effective_mode = twilight_mode
    warning_fr: str | None = None
    start_s: float | None = None
    end_s: float | None = None

    for candidate_mode in fallback_chain:
        thresh = TWILIGHT_THRESHOLDS[candidate_mode]
        if float(np.max(sun_alts)) < thresh:
            # Nuit polaire : le Soleil reste sous le seuil pendant 24h
            start_s = 6.0 * 3600.0
            end_s = 18.0 * 3600.0
            effective_mode = candidate_mode
            warning_fr = (
                "Nuit polaire : le Soleil reste sous le seuil de crépuscule toute la journée "
                "(fenêtre calée sur 18h–06h solaires)."
            )
            break
        down = _find_crossing(offsets_sec, sun_alts, thresh, "down")
        up = _find_crossing(offsets_sec, sun_alts, thresh, "up")
        if down is not None and up is not None and up > down:
            start_s = down
            end_s = up
            effective_mode = candidate_mode
            if candidate_mode != twilight_mode:
                warning_fr = (
                    f"Pas de nuit {twilight_mode.value} à cette latitude/date "
                    f"(Soleil min à {float(np.min(sun_alts)):.1f}°) : "
                    f"repli sur le crépuscule {candidate_mode.value}."
                )
            break

    if start_s is None or end_s is None:
        # Cas extrême : jour polaire (Soleil toujours levé >= 0°) ou nuit blanche (-6° < min < 0°)
        min_idx = int(np.argmin(sun_alts))
        min_sun = float(sun_alts[min_idx])
        center_s = float(offsets_sec[min_idx])
        effective_mode = TwilightMode.CIVIL
        if min_sun >= 0.0:
            start_s = center_s
            end_s = center_s
            warning_fr = (
                f"Jour polaire : le Soleil reste au-dessus de l'horizon toute la nuit "
                f"(minimum +{min_sun:.1f}°), aucune fenêtre d'imagerie nocturne."
            )
        else:
            start_s = max(0.0, center_s - 2.0 * 3600.0)
            end_s = min(24.0 * 3600.0, center_s + 2.0 * 3600.0)
            warning_fr = (
                f"Le Soleil ne descend pas sous -6° (minimum {min_sun:.1f}°) : "
                "nuit blanche, imagerie ciel profond très difficile."
            )

    night_start = solar_noon_utc + timedelta(seconds=start_s)
    night_end = solar_noon_utc + timedelta(seconds=end_s)
    duration_min = (night_end - night_start).total_seconds() / 60.0

    return NightBounds(
        night_date=night_date,
        twilight_mode=twilight_mode,
        effective_twilight_mode=effective_mode,
        sunset_utc=sunset_utc,
        sunrise_utc=sunrise_utc,
        night_start_utc=night_start,
        night_end_utc=night_end,
        duration_minutes=round(duration_min, 1),
        warning_fr=warning_fr,
    )


def _moon_phase_name_fr(illumination_pct: float, waxing: bool) -> str:
    if illumination_pct < 3.0:
        return "Nouvelle Lune"
    if illumination_pct >= 96.0:
        return "Pleine Lune"
    if 45.0 <= illumination_pct <= 55.0:
        return "Premier quartier" if waxing else "Dernier quartier"
    if illumination_pct < 45.0:
        return "Premier croissant" if waxing else "Dernier croissant"
    return "Gibbeuse croissante" if waxing else "Gibbeuse décroissante"


def compute_moon_ephemeris(
    site: Site,
    night_bounds: NightBounds,
    step_minutes: int = 15,
) -> MoonSummary:
    """Calcule la phase lunaire, les heures de lever/coucher et la courbe d'altitude de la Lune."""
    location = _site_location(site)
    duration_min = max(1.0, night_bounds.duration_minutes)
    steps = max(2, int(math.ceil(duration_min / step_minutes)) + 1)
    offsets_min = np.linspace(0.0, duration_min, steps, dtype=np.float64)
    sample_times = Time(night_bounds.night_start_utc) + offsets_min * u.min

    frame = AltAz(obstime=sample_times, location=location)
    moon_gcrs = get_body("moon", sample_times, location=location)
    moon_altaz = moon_gcrs.transform_to(frame)
    moon_alts = np.asarray(moon_altaz.alt.deg, dtype=np.float64)
    moon_azs = np.asarray(moon_altaz.az.deg, dtype=np.float64) % 360.0

    mid_time = Time(night_bounds.night_start_utc + timedelta(minutes=duration_min / 2.0))
    sun_mid = get_body("sun", mid_time, location=location)
    moon_mid = get_body("moon", mid_time, location=location)
    elong_rad = float(sun_mid.separation(moon_mid).rad)
    illum_pct = (1.0 - math.cos(elong_rad)) / 2.0 * 100.0

    # Détermine si la Lune est croissante ou décroissante (+2h)
    later = mid_time + 2.0 * u.hour
    elong_later = float(
        get_body("sun", later, location=location)
        .separation(get_body("moon", later, location=location))
        .rad
    )
    waxing = elong_later >= elong_rad

    # Cherche lever/coucher sur la fenêtre élargie [sunset, sunrise] si dispo
    ext_start = night_bounds.sunset_utc or night_bounds.night_start_utc
    ext_end = night_bounds.sunrise_utc or night_bounds.night_end_utc
    ext_dur_min = max(30.0, (ext_end - ext_start).total_seconds() / 60.0)
    ext_offsets_min = np.arange(0.0, ext_dur_min + 1.0, 10.0, dtype=np.float64)
    ext_times = Time(ext_start) + ext_offsets_min * u.min
    ext_moon_alts = np.asarray(
        get_body("moon", ext_times, location=location)
        .transform_to(AltAz(obstime=ext_times, location=location))
        .alt.deg,
        dtype=np.float64,
    )
    rise_s = _find_crossing(ext_offsets_min * 60.0, ext_moon_alts, 0.0, "up")
    set_s = _find_crossing(ext_offsets_min * 60.0, ext_moon_alts, 0.0, "down")
    rise_utc = ext_start + timedelta(seconds=rise_s) if rise_s is not None else None
    set_utc = ext_start + timedelta(seconds=set_s) if set_s is not None else None

    return MoonSummary(
        illumination_pct=round(illum_pct, 1),
        phase_name_fr=_moon_phase_name_fr(illum_pct, waxing),
        rise_utc=rise_utc,
        set_utc=set_utc,
        max_altitude_deg=round(float(np.max(moon_alts)), 1),
        sample_times_utc=[_to_utc_datetime(t) for t in sample_times],
        sample_altitudes_deg=[round(float(a), 2) for a in moon_alts],
        sample_azimuths_deg=[round(float(a), 2) % 360.0 for a in moon_azs],
    )


def compute_next_new_moon_date(from_date: date, longitude_deg: float = 0.0) -> date:
    """Retourne la date (soirée) de la prochaine Nouvelle Lune strictement après `from_date`.

    Échantillonne 35 nuits consécutives à minuit solaire local via Astropy (100 % hors-ligne,
    sans dépendance à tzdata) et retient le premier minimum local d'élongation Soleil–Lune :
    si `from_date` est déjà la nuit de Nouvelle Lune, saute proprement à la lunaison suivante.
    """
    n_days = 35
    lon_offset = timedelta(hours=longitude_deg / 15.0)
    midnights_utc = [
        datetime(d.year, d.month, d.day, 0, 0, tzinfo=UTC) + timedelta(days=1) - lon_offset
        for d in (from_date + timedelta(days=i) for i in range(n_days))
    ]
    sample_times = Time(midnights_utc)
    sun = get_body("sun", sample_times)
    moon = get_body("moon", sample_times)
    elong_deg = np.asarray(sun.separation(moon).deg, dtype=np.float64)

    for i in range(1, n_days - 1):
        if (
            elong_deg[i] <= elong_deg[i - 1]
            and elong_deg[i] <= elong_deg[i + 1]
            and elong_deg[i] < 25.0
        ):
            return from_date + timedelta(days=i)

    best_i = int(np.argmin(elong_deg[1:])) + 1
    return from_date + timedelta(days=best_i)


def _vectorized_altaz_from_cirs(
    ra_cirs_rad: NDArray[np.float64],
    dec_cirs_rad: NDArray[np.float64],
    era_plus_lon_rad: NDArray[np.float64],
    lat_rad: float,
) -> tuple[NDArray[np.float64], NDArray[np.float64]]:
    """Calcule (alt_deg, az_deg) pour N cibles × T instants en trigonométrie sphérique vectorisée.

    Les coordonnées cibles sont précessées en CIRS à la date de la nuit, et `era_plus_lon_rad`
    est l'angle de rotation terrestre (CIO) + longitude du site pour chaque instant T.
    """
    # Angle horaire HA = (ERA + lon) - RA_CIRS, forme (N, T)
    ha = era_plus_lon_rad[np.newaxis, :] - ra_cirs_rad[:, np.newaxis]
    sin_dec = np.sin(dec_cirs_rad)[:, np.newaxis]
    cos_dec = np.cos(dec_cirs_rad)[:, np.newaxis]
    sin_lat = math.sin(lat_rad)
    cos_lat = math.cos(lat_rad)
    cos_ha = np.cos(ha)
    sin_ha = np.sin(ha)

    sin_alt = np.clip(sin_dec * sin_lat + cos_dec * cos_lat * cos_ha, -1.0, 1.0)
    alt_rad = np.arcsin(sin_alt)

    # Azimut mesuré depuis le Nord vers l'Est (0°=N, 90°=E, 180°=S, 270°=O)
    y = -cos_dec * sin_ha
    x = sin_dec * cos_lat - cos_dec * sin_lat * cos_ha
    az_rad = np.mod(np.arctan2(y, x), 2.0 * math.pi)

    return np.degrees(alt_rad).astype(np.float64), np.degrees(az_rad).astype(np.float64)


def compute_targets_visibility(
    site: Site,
    targets: Sequence[Target],
    night_bounds: NightBounds,
    step_minutes: int = 5,
    include_samples: bool = True,
) -> dict[str, TargetVisibility]:
    """Calcule en lot vectorisé les fenêtres de visibilité hors-horizon pour toutes les cibles."""
    if not targets:
        return {}
    if night_bounds.duration_minutes <= 0.0:
        return {
            t.id: TargetVisibility(target_id=t.id, total_visible_minutes=0.0, max_altitude_deg=0.0)
            for t in targets
        }

    location = _site_location(site)
    duration_min = max(1.0, night_bounds.duration_minutes)
    n_steps = max(2, int(math.ceil(duration_min / step_minutes)) + 1)
    offsets_min = np.linspace(0.0, duration_min, n_steps, dtype=np.float64)
    offsets_sec = offsets_min * 60.0
    sample_times = Time(night_bounds.night_start_utc) + offsets_min * u.min
    sample_dts = [_to_utc_datetime(t) for t in sample_times]

    mid_time = Time(night_bounds.night_start_utc + timedelta(minutes=duration_min / 2.0))

    # Précession ICRS (J2000) -> CIRS à la date de la nuit en un seul appel vectorisé
    target_coords_icrs = SkyCoord(
        ra=[t.ra_deg for t in targets] * u.deg,
        dec=[t.dec_deg for t in targets] * u.deg,
        frame="icrs",
    )
    target_cirs = target_coords_icrs.transform_to(CIRS(obstime=mid_time))
    ra_cirs_rad = np.asarray(target_cirs.ra.rad, dtype=np.float64)
    dec_cirs_rad = np.asarray(target_cirs.dec.rad, dtype=np.float64)

    # Local Apparent Sidereal / Earth Rotation Angle + longitude en un appel vectorisé
    # Pour CIRS, l'origine des ascensions droites est le CIO -> angle horaire = ERA + lon - RA_CIRS
    era_rad = np.asarray(sample_times.earth_rotation_angle(longitude=location.lon).rad)
    lat_rad = math.radians(site.latitude_deg)

    alts_deg, azs_deg = _vectorized_altaz_from_cirs(ra_cirs_rad, dec_cirs_rad, era_rad, lat_rad)

    # Masque d'horizon effectif pour chaque point (N, T)
    flat_azs = azs_deg.ravel()
    horizon_alts = horizon_altitude_array(site.horizon_points, flat_azs).reshape(azs_deg.shape)
    effective_mins = np.maximum(horizon_alts, site.min_useful_altitude_deg)
    margins = alts_deg - effective_mins  # >= 0 => visible hors-horizon

    # Positions topocentriques de la Lune (T points) dans le repère GCRS (axes alignés sur ICRS) :
    # ne pas convertir en `.icrs`, qui déplacerait l'origine au barycentre (~1 UA).
    moon_body = get_body("moon", sample_times, location=location)
    moon_altaz = moon_body.transform_to(AltAz(obstime=sample_times, location=location))
    moon_up_mask = np.asarray(moon_altaz.alt.deg, dtype=np.float64) > 0.0
    moon_ra = np.asarray(moon_body.ra.rad, dtype=np.float64)
    moon_dec = np.asarray(moon_body.dec.rad, dtype=np.float64)
    moon_vec = np.stack(
        [np.cos(moon_dec) * np.cos(moon_ra), np.cos(moon_dec) * np.sin(moon_ra), np.sin(moon_dec)],
        axis=1,
    )  # (T, 3)

    t_ra = np.radians(np.array([t.ra_deg for t in targets], dtype=np.float64))
    t_dec = np.radians(np.array([t.dec_deg for t in targets], dtype=np.float64))
    target_vec = np.stack(
        [np.cos(t_dec) * np.cos(t_ra), np.cos(t_dec) * np.sin(t_ra), np.sin(t_dec)],
        axis=1,
    )  # (N, 3)
    cos_sep = np.clip(target_vec @ moon_vec.T, -1.0, 1.0)
    moon_sep_deg = np.degrees(np.arccos(cos_sep))  # (N, T)

    # Angle horaire normalisé dans (-pi, pi] pour détecter précisément le transit au méridien
    ha_norm = np.mod(era_rad[np.newaxis, :] - ra_cirs_rad[:, np.newaxis] + math.pi, 2.0 * math.pi)
    ha_norm = ha_norm - math.pi  # (-pi, pi]

    results: dict[str, TargetVisibility] = {}
    start_dt = night_bounds.night_start_utc

    for idx, target in enumerate(targets):
        t_alts = alts_deg[idx]
        t_azs = azs_deg[idx]
        t_margins = margins[idx]
        t_ha = ha_norm[idx]
        visible_bool = t_margins >= 0.0

        # Extraction de tous les intervalles contigus avec raffinement linéaire aux franchissements
        intervals: list[VisibilityInterval] = []
        in_interval = False
        cur_start_s = 0.0
        cur_start_idx = 0

        for j in range(n_steps):
            if visible_bool[j] and not in_interval:
                in_interval = True
                cur_start_idx = j
                if j == 0:
                    cur_start_s = float(offsets_sec[0])
                else:
                    y0, y1 = float(t_margins[j - 1]), float(t_margins[j])
                    frac = -y0 / (y1 - y0) if (y1 - y0) != 0 else 0.0
                    cur_start_s = float(
                        offsets_sec[j - 1] + frac * (offsets_sec[j] - offsets_sec[j - 1])
                    )
            elif not visible_bool[j] and in_interval:
                in_interval = False
                y0, y1 = float(t_margins[j - 1]), float(t_margins[j])
                frac = y0 / (y0 - y1) if (y0 - y1) != 0 else 0.0
                end_s = float(offsets_sec[j - 1] + frac * (offsets_sec[j] - offsets_sec[j - 1]))
                if end_s - cur_start_s >= 60.0:
                    seg_alts = t_alts[cur_start_idx:j]
                    intervals.append(
                        VisibilityInterval(
                            start_utc=start_dt + timedelta(seconds=cur_start_s),
                            end_utc=start_dt + timedelta(seconds=end_s),
                            duration_minutes=round((end_s - cur_start_s) / 60.0, 1),
                            start_azimuth_deg=round(float(t_azs[cur_start_idx]), 1),
                            end_azimuth_deg=round(float(t_azs[j - 1]), 1),
                            max_altitude_deg=round(float(np.max(seg_alts)), 1),
                            mean_altitude_deg=round(float(np.mean(seg_alts)), 1),
                        )
                    )

        if in_interval:
            end_s = float(offsets_sec[-1])
            if end_s - cur_start_s >= 60.0:
                seg_alts = t_alts[cur_start_idx:]
                intervals.append(
                    VisibilityInterval(
                        start_utc=start_dt + timedelta(seconds=cur_start_s),
                        end_utc=start_dt + timedelta(seconds=end_s),
                        duration_minutes=round((end_s - cur_start_s) / 60.0, 1),
                        start_azimuth_deg=round(float(t_azs[cur_start_idx]), 1),
                        end_azimuth_deg=round(float(t_azs[-1]), 1),
                        max_altitude_deg=round(float(np.max(seg_alts)), 1),
                        mean_altitude_deg=round(float(np.mean(seg_alts)), 1),
                    )
                )

        # Détection du passage au méridien (HA passe de négatif à positif)
        transit_utc: datetime | None = None
        transit_alt: float | None = None
        for j in range(n_steps - 1):
            h0, h1 = float(t_ha[j]), float(t_ha[j + 1])
            if h0 <= 0.0 < h1 and (h1 - h0) < math.pi:
                frac = -h0 / (h1 - h0)
                tr_s = float(offsets_sec[j] + frac * (offsets_sec[j + 1] - offsets_sec[j]))
                transit_utc = start_dt + timedelta(seconds=tr_s)
                transit_alt = round(
                    float(t_alts[j] + frac * (t_alts[j + 1] - t_alts[j])),
                    1,
                )
                break

        # Séparation lunaire minimale lorsque la cible est visible ET la Lune est levée
        vis_and_moon = visible_bool & moon_up_mask
        if np.any(vis_and_moon):
            min_sep: float | None = round(float(np.min(moon_sep_deg[idx, vis_and_moon])), 1)
            moon_up_during = True
        else:
            min_sep = None
            moon_up_during = False

        total_vis = round(sum(iv.duration_minutes for iv in intervals), 1)
        max_alt_overall = round(
            float(np.max(t_alts[visible_bool])) if np.any(visible_bool) else float(np.max(t_alts)),
            1,
        )

        best_az: float | None = None
        if np.any(visible_bool):
            best_j = int(np.argmax(np.where(visible_bool, t_alts, -np.inf)))
            best_az = round(float(t_azs[best_j]), 1) % 360.0  # 359,96 -> 0,0

        results[target.id] = TargetVisibility(
            target_id=target.id,
            intervals=intervals,
            total_visible_minutes=total_vis,
            max_altitude_deg=max_alt_overall,
            best_azimuth_deg=best_az,
            transit_utc=transit_utc,
            transit_altitude_deg=transit_alt,
            min_moon_separation_deg=min_sep,
            moon_up_during_visibility=moon_up_during,
            sample_times_utc=sample_dts if include_samples else [],
            sample_altitudes_deg=[round(float(a), 2) for a in t_alts] if include_samples else [],
            sample_azimuths_deg=[round(float(a), 2) for a in t_azs] if include_samples else [],
        )

    return results
