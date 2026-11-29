"""Tests de la saison favorable par cible (lot L5)."""

from __future__ import annotations

import time

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.models import ObjectType, Site, Target, TwilightMode
from astroplan.domain.season import compute_season


def _site(latitude: float = 45.0) -> Site:
    return Site(name="Test", latitude_deg=latitude, longitude_deg=5.0, min_useful_altitude_deg=20.0)


def _target(tid: str, ra: float, dec: float) -> Target:
    return Target(
        id=tid,
        ra_deg=ra,
        dec_deg=dec,
        major_axis_arcmin=10.0,
        minor_axis_arcmin=10.0,
        object_type=ObjectType.G,
    )


TARGETS = [
    _target("CIRCUMPOLAIRE", 30.0, 85.0),
    _target("ORION", 83.8, -5.4),
    _target("AUSTRALE", 100.0, -80.0),
]


def test_season_by_target_at_45_north() -> None:
    res = compute_season(_site(), TARGETS, 2026, TwilightMode.ASTRONOMICAL)

    assert res["CIRCUMPOLAIRE"].good_months == list(range(1, 13))

    orion = res["ORION"]
    assert orion.best_month in {12, 1}
    assert {11, 12, 1, 2} <= set(orion.good_months)
    assert not {5, 6, 7, 8} & set(orion.good_months)

    australe = res["AUSTRALE"]
    assert australe.good_months == []
    assert australe.best_month is None


def test_polar_day_month_is_never_favorable() -> None:
    """À 70° N, pas de nuit en juin : même une cible circumpolaire n'y est pas favorable."""
    res = compute_season(_site(70.0), TARGETS[:1], 2026, TwilightMode.ASTRONOMICAL)
    assert 6 not in res["CIRCUMPOLAIRE"].good_months
    assert 12 in res["CIRCUMPOLAIRE"].good_months


def test_empty_target_list() -> None:
    assert compute_season(_site(), [], 2026, TwilightMode.ASTRONOMICAL) == {}


def test_performance_curated_catalog_under_three_seconds() -> None:
    targets = get_default_catalog().list_curated()
    t0 = time.perf_counter()
    res = compute_season(_site(), targets, 2026, TwilightMode.ASTRONOMICAL)
    elapsed = time.perf_counter() - t0
    assert len(res) == len(targets)
    assert elapsed < 3.0, f"Calcul trop lent : {elapsed:.3f}s"


def test_visible_minutes_never_exceed_night_duration() -> None:
    """Audit croisé m2 : n échantillons = n − 1 intervalles, pas de pas supplémentaire compté."""
    from astroplan.domain.season import _month_visibility

    minutes, _, duration = _month_visibility(
        _site(), TARGETS[:1], 2026, 6, TwilightMode.ASTRONOMICAL
    )
    assert duration > 0.0
    assert abs(minutes[0] - duration) < 1e-6  # circumpolaire haute : visible toute la nuit
    targets = get_default_catalog().list_curated()
    minutes, _, duration = _month_visibility(_site(), targets, 2026, 6, TwilightMode.ASTRONOMICAL)
    assert float(minutes.max()) <= duration + 1e-6


def test_best_month_prefers_higher_altitude_over_winter_night_length() -> None:
    """Arbitrage audit m2 : NGC 6543 culmine en été (~69°), pas en décembre (~43°)."""
    lyon = Site(
        name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, min_useful_altitude_deg=20.0
    )
    ngc6543 = get_default_catalog().get("NGC6543")
    assert ngc6543 is not None
    res = compute_season(lyon, [ngc6543], 2026, TwilightMode.ASTRONOMICAL)
    assert res["NGC6543"].best_month in {6, 7, 8}
