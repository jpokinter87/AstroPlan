"""Tests unitaires et de précision pour le moteur astronomique hors-ligne."""

from __future__ import annotations

import time
from datetime import date

import astropy.units as u
import numpy as np
import pytest
from astropy.coordinates import AltAz, EarthLocation, SkyCoord, get_body
from astropy.time import Time

from astroplan.domain.astronomy import (
    compute_moon_ephemeris,
    compute_next_new_moon_date,
    compute_night_bounds,
    compute_targets_visibility,
)
from astroplan.domain.models import (
    HorizonPoint,
    ObjectType,
    Site,
    Target,
    TwilightMode,
)


def _lyon_site(horizon: list[HorizonPoint] | None = None, min_alt: float = 20.0) -> Site:
    return Site(
        id="lyon",
        name="Lyon",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        elevation_m=200.0,
        timezone="Europe/Paris",
        bortle_class=5,
        min_useful_altitude_deg=min_alt,
        horizon_points=horizon or [],
    )


def test_winter_night_bounds_lyon() -> None:
    site = _lyon_site()
    bounds = compute_night_bounds(site, date(2026, 12, 15), TwilightMode.ASTRONOMICAL)
    assert bounds.effective_twilight_mode == TwilightMode.ASTRONOMICAL
    assert bounds.warning_fr is None
    assert bounds.sunset_utc is not None
    assert bounds.sunrise_utc is not None
    assert bounds.night_start_utc > bounds.sunset_utc
    assert bounds.night_end_utc < bounds.sunrise_utc
    # Mi-décembre à 45.7°N : nuit astronomique d'environ 11h30–12h30
    assert 650.0 <= bounds.duration_minutes <= 780.0


def test_high_latitude_summer_graceful_fallback() -> None:
    # Oslo (59.9°N) au solstice d'été : pas de nuit astronomique (-18°)
    oslo = Site(
        id="oslo",
        name="Oslo",
        latitude_deg=59.91,
        longitude_deg=10.75,
        timezone="Europe/Oslo",
    )
    bounds = compute_night_bounds(oslo, date(2026, 6, 21), TwilightMode.ASTRONOMICAL)
    assert bounds.effective_twilight_mode != TwilightMode.ASTRONOMICAL
    assert bounds.warning_fr is not None
    assert bounds.duration_minutes > 0


def test_moon_ephemeris_reasonable_values() -> None:
    site = _lyon_site()
    bounds = compute_night_bounds(site, date(2026, 11, 24))  # Proche pleine Lune nov 2026
    moon = compute_moon_ephemeris(site, bounds)
    assert 0.0 <= moon.illumination_pct <= 100.0
    assert moon.illumination_pct > 90.0
    assert len(moon.sample_times_utc) == len(moon.sample_altitudes_deg)
    assert len(moon.sample_azimuths_deg) == len(moon.sample_times_utc)
    assert all(0.0 <= az < 360.0 for az in moon.sample_azimuths_deg)
    assert moon.phase_name_fr in {
        "Pleine Lune",
        "Gibbeuse croissante",
        "Gibbeuse décroissante",
    }


def test_vectorized_altaz_matches_astropy_reference() -> None:
    site = _lyon_site(min_alt=0.0)
    bounds = compute_night_bounds(site, date(2026, 11, 28))
    m42 = Target(
        id="M42",
        ra_deg=83.8221,
        dec_deg=-5.3911,
        major_axis_arcmin=85.0,
        minor_axis_arcmin=60.0,
        object_type=ObjectType.MIX,
    )
    vis = compute_targets_visibility(site, [m42], bounds, step_minutes=30)["M42"]
    loc = EarthLocation(
        lat=site.latitude_deg * u.deg,
        lon=site.longitude_deg * u.deg,
        height=site.elevation_m * u.m,
    )
    ref_times = Time(vis.sample_times_utc)
    ref = SkyCoord(ra=m42.ra_deg * u.deg, dec=m42.dec_deg * u.deg).transform_to(
        AltAz(obstime=ref_times, location=loc)
    )
    for alt_calc, az_calc, alt_ref, az_ref in zip(
        vis.sample_altitudes_deg,
        vis.sample_azimuths_deg,
        ref.alt.deg,
        ref.az.deg,
        strict=True,
    ):
        assert alt_calc == pytest.approx(float(alt_ref), abs=0.15)
        az_diff = abs((az_calc - float(az_ref) + 180.0) % 360.0 - 180.0)
        assert az_diff < 0.2


def test_south_obstacle_splits_visibility_into_two_intervals() -> None:
    # Un grand obstacle (arbre / clocher) exactement au Sud (170°–190°) à 55° d'altitude
    # coupe la trajectoire de M42 (qui culmine à ~38.8° depuis Lyon) en 2 fenêtres distinctes
    horizon = [
        HorizonPoint(azimuth_deg=0.0, altitude_deg=5.0),
        HorizonPoint(azimuth_deg=165.0, altitude_deg=5.0),
        HorizonPoint(azimuth_deg=172.0, altitude_deg=55.0),
        HorizonPoint(azimuth_deg=188.0, altitude_deg=55.0),
        HorizonPoint(azimuth_deg=195.0, altitude_deg=5.0),
        HorizonPoint(azimuth_deg=359.0, altitude_deg=5.0),
    ]
    site = _lyon_site(horizon=horizon, min_alt=15.0)
    bounds = compute_night_bounds(site, date(2026, 12, 15))
    m42 = Target(
        id="M42",
        ra_deg=83.8221,
        dec_deg=-5.3911,
        major_axis_arcmin=85.0,
        minor_axis_arcmin=60.0,
        object_type=ObjectType.MIX,
    )
    vis = compute_targets_visibility(site, [m42], bounds, step_minutes=5)["M42"]
    assert len(vis.intervals) == 2
    assert vis.intervals[0].end_utc < vis.intervals[1].start_utc
    assert vis.transit_utc is not None
    assert vis.transit_altitude_deg == pytest.approx(38.8, abs=0.5)


def test_performance_300_targets_under_half_second() -> None:
    site = _lyon_site()
    bounds = compute_night_bounds(site, date(2026, 11, 28))
    targets = [
        Target(
            id=f"T{i}",
            ra_deg=(i * 1.19) % 360.0,
            dec_deg=-30.0 + (i % 110),
            major_axis_arcmin=20.0,
            minor_axis_arcmin=15.0,
            object_type=ObjectType.G,
        )
        for i in range(300)
    ]
    t0 = time.perf_counter()
    res = compute_targets_visibility(site, targets, bounds, step_minutes=5, include_samples=False)
    elapsed = time.perf_counter() - t0
    assert len(res) == 300
    assert elapsed < 0.5, f"Calcul trop lent : {elapsed:.3f}s"


def test_moon_separation_matches_astropy_reference() -> None:
    """Test oracle (C1) : séparation Lune-cible conforme à SkyCoord.separation (écart < 0.2°)."""
    site = _lyon_site(min_alt=0.0)
    bounds = compute_night_bounds(site, date(2026, 12, 24))
    loc = EarthLocation(
        lat=site.latitude_deg * u.deg,
        lon=site.longitude_deg * u.deg,
        height=site.elevation_m * u.m,
    )
    mid = Time(bounds.night_start_utc) + (bounds.duration_minutes / 2.0) * u.min
    moon_mid = get_body("moon", mid, location=loc)

    # 1. Cible posée exactement sur la Lune à mi-nuit → séparation proche de 0°
    on_moon = Target(
        id="ONMOON",
        ra_deg=float(moon_mid.ra.deg) % 360.0,
        dec_deg=float(moon_mid.dec.deg),
        major_axis_arcmin=10.0,
        minor_axis_arcmin=10.0,
        object_type=ObjectType.G,
    )
    # 2. Échantillon varié sur toute la voûte céleste
    rng = np.random.default_rng(42)
    sample_targets = [on_moon] + [
        Target(
            id=f"REF{i}",
            ra_deg=float(rng.uniform(0.0, 360.0)),
            dec_deg=float(rng.uniform(-15.0, 80.0)),
            major_axis_arcmin=10.0,
            minor_axis_arcmin=10.0,
            object_type=ObjectType.G,
        )
        for i in range(25)
    ]

    vis_map = compute_targets_visibility(site, sample_targets, bounds, step_minutes=15)
    assert vis_map["ONMOON"].min_moon_separation_deg is not None
    assert vis_map["ONMOON"].min_moon_separation_deg < 0.5

    times = Time(vis_map["ONMOON"].sample_times_utc)
    moon_all = get_body("moon", times, location=loc)
    moon_up = moon_all.transform_to(AltAz(obstime=times, location=loc)).alt.deg > 0.0

    checked = 0
    for tgt in sample_targets:
        vis = vis_map[tgt.id]
        if vis.min_moon_separation_deg is None:
            continue
        mask = (np.array(vis.sample_altitudes_deg) >= 0.0) & moon_up
        if not mask.any():
            continue
        sc = SkyCoord(ra=tgt.ra_deg * u.deg, dec=tgt.dec_deg * u.deg, frame="icrs")
        expected = float(np.min(moon_all[mask].separation(sc).deg))
        assert abs(vis.min_moon_separation_deg - expected) < 0.2
        checked += 1
    assert checked >= 15


def test_polar_day_returns_zero_duration_and_no_plan() -> None:
    """m7 : si le Soleil reste au-dessus de 0° toute la nuit (Tromsø 21/06), durée=0 et 0 plan."""
    from astroplan.catalog.repository import get_default_catalog
    from astroplan.domain.models import Rig
    from astroplan.domain.planner import PlanRequest, plan_night

    tromso = Site(
        id="tromso",
        name="Tromsø",
        latitude_deg=69.65,
        longitude_deg=18.96,
        timezone="Europe/Oslo",
    )
    nb = compute_night_bounds(tromso, date(2026, 6, 21), TwilightMode.ASTRONOMICAL)
    assert nb.duration_minutes == 0.0
    assert nb.warning_fr is not None

    rig = Rig(
        id="r1",
        name="Test",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=11.3,
        sensor_height_mm=11.3,
        pixel_size_um=3.76,
    )
    resp = plan_night(
        PlanRequest(site=tromso, rig=rig, night_date=date(2026, 6, 21), target_count=1),
        get_default_catalog().list_curated()[:20],
    )
    assert resp.plans == []


def test_best_azimuth_is_azimuth_at_max_visible_altitude() -> None:
    """L6 : azimut au point le plus haut de la visibilité (direction où regarder)."""
    site = _lyon_site()
    bounds = compute_night_bounds(site, date(2026, 12, 15))
    targets = [
        Target(
            id=tid,
            ra_deg=ra,
            dec_deg=dec,
            major_axis_arcmin=10.0,
            minor_axis_arcmin=10.0,
            object_type=ObjectType.G,
        )
        for tid, ra, dec in [("ORION", 83.8, -5.4), ("AUSTRALE", 100.0, -80.0)]
    ]
    res = compute_targets_visibility(site, targets, bounds, step_minutes=5)
    orion = res["ORION"]
    i_max = max(range(len(orion.sample_altitudes_deg)), key=lambda i: orion.sample_altitudes_deg[i])
    assert orion.best_azimuth_deg == pytest.approx(orion.sample_azimuths_deg[i_max], abs=0.1)
    assert 150.0 < (orion.best_azimuth_deg or 0.0) < 210.0  # culmine plein sud
    assert res["AUSTRALE"].best_azimuth_deg is None

    light = compute_targets_visibility(site, targets, bounds, step_minutes=5, include_samples=False)
    assert light["ORION"].best_azimuth_deg == orion.best_azimuth_deg


def test_compute_next_new_moon_date_strictly_after_and_skips_current_lunation() -> None:
    site = _lyon_site()
    # 2026-11-24 est proche de la Pleine Lune ; la Nouvelle Lune suivante est vers le 9 déc 2026
    first = compute_next_new_moon_date(date(2026, 11, 24), site.longitude_deg)
    assert date(2026, 12, 7) <= first <= date(2026, 12, 10)
    moon = compute_moon_ephemeris(site, compute_night_bounds(site, first))
    assert moon.illumination_pct < 3.0

    # Depuis la nuit de Nouvelle Lune elle-même, saute à la lunaison suivante (~29–30 jours)
    following = compute_next_new_moon_date(first, site.longitude_deg)
    delta_days = (following - first).days
    assert 28 <= delta_days <= 31
    moon_next = compute_moon_ephemeris(site, compute_night_bounds(site, following))
    assert moon_next.illumination_pct < 3.0
