"""Tests unitaires pour le profil d'horizon et le format .hrz."""

from __future__ import annotations

import numpy as np
import pytest

from astroplan.domain.horizon import (
    effective_min_altitude,
    horizon_altitude_array,
    horizon_altitude_at,
    parse_hrz,
    serialize_hrz,
)
from astroplan.domain.models import HorizonPoint, Site


def test_horizon_empty_returns_zero() -> None:
    assert horizon_altitude_at([], 123.0) == 0.0


def test_horizon_circular_interpolation_wrap_around() -> None:
    pts = [
        HorizonPoint(azimuth_deg=10.0, altitude_deg=20.0),
        HorizonPoint(azimuth_deg=180.0, altitude_deg=40.0),
        HorizonPoint(azimuth_deg=350.0, altitude_deg=10.0),
    ]
    # Exactement entre 350° (alt 10°) et 10° (alt 20°), donc à 0° -> 15°
    assert horizon_altitude_at(pts, 0.0) == pytest.approx(15.0)
    assert horizon_altitude_at(pts, 360.0) == pytest.approx(15.0)
    assert horizon_altitude_at(pts, 355.0) == pytest.approx(12.5)
    assert horizon_altitude_at(pts, 5.0) == pytest.approx(17.5)
    assert horizon_altitude_at(pts, 95.0) == pytest.approx(30.0)


def test_horizon_vectorized_matches_scalar() -> None:
    pts = [
        HorizonPoint(azimuth_deg=0.0, altitude_deg=15.0),
        HorizonPoint(azimuth_deg=90.0, altitude_deg=30.0),
        HorizonPoint(azimuth_deg=200.0, altitude_deg=10.0),
        HorizonPoint(azimuth_deg=310.0, altitude_deg=45.0),
    ]
    azs = np.linspace(0.0, 359.0, 72)
    vec = horizon_altitude_array(pts, azs)
    for az, val in zip(azs, vec, strict=True):
        assert val == pytest.approx(horizon_altitude_at(pts, float(az)), abs=1e-6)


def test_effective_min_altitude_respects_floor() -> None:
    site = Site(
        name="Jardin",
        latitude_deg=45.0,
        longitude_deg=4.0,
        min_useful_altitude_deg=25.0,
        horizon_points=[
            HorizonPoint(azimuth_deg=0.0, altitude_deg=10.0),
            HorizonPoint(azimuth_deg=180.0, altitude_deg=42.0),
        ],
    )
    assert effective_min_altitude(site, 0.0) == pytest.approx(25.0)
    assert effective_min_altitude(site, 180.0) == pytest.approx(42.0)


def test_parse_and_serialize_hrz_roundtrip() -> None:
    raw = """
    # Mon jardin (format Stellarium / N.I.N.A.)
    0   15.0
    90  22.5 # haie Est
    180, 12.0
    270\t35.0
    360 15.0
    """
    pts = parse_hrz(raw)
    assert len(pts) == 4
    assert [p.azimuth_deg for p in pts] == [0.0, 90.0, 180.0, 270.0]
    assert pts[1].altitude_deg == pytest.approx(22.5)

    exported = serialize_hrz(pts, header="Site Jardin")
    reparsed = parse_hrz(exported)
    assert reparsed == pts


def test_parse_hrz_invalid_lines_raise() -> None:
    with pytest.raises(ValueError):
        parse_hrz("# uniquement des commentaires\n")
    with pytest.raises(ValueError):
        parse_hrz("400 10\n")
    with pytest.raises(ValueError):
        parse_hrz("abc 10\n")
    with pytest.raises(ValueError, match=r"\[-10, 90\]"):
        parse_hrz("90 -15\n")
