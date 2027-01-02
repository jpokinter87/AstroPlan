"""Tests unitaires pour le parseur MPC `Soft00Cmt.txt` et la mécanique orbitale des comètes."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from astroplan.domain.comets import (
    CometElements,
    comet_to_target,
    compute_comet_ephemeris,
    parse_mpc_soft00cmt,
)
from astroplan.domain.models import ObjectType

# Lignes réelles au format officiel MPC Soft00Cmt.txt (elliptique 12P + hyperbolique C/2023 A3)
SAMPLE_MPC = "\n".join(
    [
        "0012P         2024 04 21.1458  0.780792  0.954524  198.9866  255.8555"
        "   74.1912  20240417   5.0  4.0  12P/Pons-Brooks"
        "                                          MPC 171234",
        "    CK23A030  2024 09 27.7376  0.391416  1.000105  308.4932   21.5594"
        "  139.1168  20240924   6.5  4.0  C/2023 A3 (Tsuchinshan-ATLAS)"
        "                            MPC 171235",
        "    CK24P010  2026 06 15.5000  1.050000  1.000000   45.0000  120.0000"
        "   30.0000  20260615   8.0  4.0  C/2024 P1 (Parabolic-Test)"
        "                               MPC 171236",
    ]
)


def test_parse_mpc_soft00cmt_extracts_all_regimes() -> None:
    comets = parse_mpc_soft00cmt(SAMPLE_MPC, updated_at="2027-01-02T00:00:00Z")
    assert len(comets) == 3

    c12p, ca3, cpar = comets
    assert c12p.id == "COMET_12P"
    assert c12p.designation == "12P"
    assert c12p.name == "12P/Pons-Brooks"
    assert (c12p.perihelion_year, c12p.perihelion_month) == (2024, 4)
    assert c12p.perihelion_day == pytest.approx(21.1458)
    assert c12p.q_au == pytest.approx(0.780792)
    assert c12p.eccentricity == pytest.approx(0.954524)
    assert c12p.abs_mag == pytest.approx(5.0)
    assert c12p.slope_param == pytest.approx(4.0)

    assert ca3.id == "COMET_C_2023_A3"
    assert ca3.eccentricity > 1.0
    assert cpar.eccentricity == pytest.approx(1.0)


def test_compute_ephemeris_elliptic_hyperbolic_and_parabolic() -> None:
    c12p, ca3, cpar = parse_mpc_soft00cmt(SAMPLE_MPC)

    # 1. 12P/Pons-Brooks fin mars 2024 (dans le Bélier, RA ~ 25-45°, Dec ~ +20..+30°, r ~ 0.85 UA)
    eph_12p = compute_comet_ephemeris(c12p, datetime(2024, 3, 25, 21, 0, tzinfo=UTC))
    assert 0.80 <= eph_12p.r_au <= 0.95
    assert 1.50 <= eph_12p.delta_au <= 1.80
    assert 20.0 <= eph_12p.ra_deg <= 45.0
    assert 15.0 <= eph_12p.dec_deg <= 32.0
    assert 4.0 <= eph_12p.magnitude <= 7.0
    assert eph_12p.motion_arcsec_min > 0.5

    # 2. C/2023 A3 (hyperbolique) le 15 oct. 2024 (Serpent, RA ~228.9°, Dec ~+0.7°, Δ ~0.50 UA)
    eph_a3 = compute_comet_ephemeris(ca3, datetime(2024, 10, 15, 20, 0, tzinfo=UTC))
    assert 0.55 <= eph_a3.r_au <= 0.68
    assert 0.45 <= eph_a3.delta_au <= 0.58
    assert 225.0 <= eph_a3.ra_deg <= 233.0
    assert -2.0 <= eph_a3.dec_deg <= 3.0
    assert eph_a3.motion_arcsec_min > 2.0

    # 3. Orbite parabolique exactement au périhélie : r = q
    eph_par = compute_comet_ephemeris(cpar, datetime(2026, 6, 15, 12, 0, tzinfo=UTC))
    assert eph_par.r_au == pytest.approx(1.05, abs=0.01)
    assert 0.0 <= eph_par.ra_deg < 360.0
    assert -90.0 <= eph_par.dec_deg <= 90.0
    assert 0.0 <= eph_par.elongation_deg <= 180.0

    # Conversion en Target planifiable
    target = comet_to_target(ca3, eph_a3, date(2024, 10, 15))
    assert target.id == "COMET_C_2023_A3"
    assert target.object_type == ObjectType.COMET
    assert target.magnitude == eph_a3.magnitude
    assert "Tsuchinshan-ATLAS" in target.description_fr


def test_parse_ignores_malformed_and_deduplicates() -> None:
    dup = SAMPLE_MPC.splitlines()[0] + "\n" + SAMPLE_MPC.splitlines()[0] + "\n# comment\nshort line"
    res = parse_mpc_soft00cmt(dup)
    assert len(res) == 2
    assert res[0].id == "COMET_12P"
    assert res[1].id == "COMET_12P_2"
    assert isinstance(res[0], CometElements)
