"""Tests unitaires pour le moteur de recommandation de filtres."""

from __future__ import annotations

from astroplan.domain.filters import recommend_filters
from astroplan.domain.models import FilterCode, ObjectType, SensorType


def test_osc_emission_under_moon_recommends_dual_band() -> None:
    rec = recommend_filters(
        target_type=ObjectType.HII,
        sensor_type=SensorType.OSC,
        bortle_class=5,
        moon_illumination_pct=85.0,
        moon_separation_deg=45.0,
        moon_up=True,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    )
    assert FilterCode.DUAL_HA_OIII in rec.ideal_filters
    assert rec.matched_owned_filters == [FilterCode.DUAL_HA_OIII]
    assert rec.missing_filter_hint is None


def test_osc_galaxy_under_bright_moon_warns_and_avoids_narrowband() -> None:
    rec = recommend_filters(
        target_type=ObjectType.G,
        sensor_type=SensorType.OSC,
        bortle_class=4,
        moon_illumination_pct=90.0,
        moon_separation_deg=35.0,
        moon_up=True,
        owned_filters=[FilterCode.DUAL_HA_OIII],
    )
    assert FilterCode.UV_IR_CUT in rec.ideal_filters
    assert FilterCode.DUAL_HA_OIII not in rec.ideal_filters
    assert rec.moon_warning is not None
    assert rec.missing_filter_hint is not None


def test_mono_snr_recommends_sho() -> None:
    rec = recommend_filters(
        target_type=ObjectType.SNR,
        sensor_type=SensorType.MONO,
        bortle_class=6,
        moon_illumination_pct=50.0,
        moon_separation_deg=70.0,
        moon_up=True,
        owned_filters=[FilterCode.HA, FilterCode.OIII, FilterCode.SII],
    )
    assert set(rec.matched_owned_filters) == {FilterCode.HA, FilterCode.OIII, FilterCode.SII}
    assert rec.moon_warning is None


def test_filter_split_mono_sho_moon_and_journal_lagging() -> None:
    # Sans Lune : Ha 40 %, OIII 35 %, SII 25 % avec durées sur créneau 200 min
    rec_dark = recommend_filters(
        target_type=ObjectType.HII,
        sensor_type=SensorType.MONO,
        bortle_class=5,
        moon_illumination_pct=5.0,
        moon_up=False,
        owned_filters=[FilterCode.HA, FilterCode.OIII, FilterCode.SII],
        slot_minutes=200.0,
        logged_minutes_by_filter={"HA": 180.0, "OIII": 10.0, "SII": 60.0},
    )
    by_code = {s.filter_code: s for s in rec_dark.filter_shares}
    assert (
        by_code[FilterCode.HA].pct,
        by_code[FilterCode.OIII].pct,
        by_code[FilterCode.SII].pct,
    ) == (
        40,
        35,
        25,
    )
    assert by_code[FilterCode.HA].minutes == 80.0
    assert by_code[FilterCode.OIII].logged_minutes == 10.0
    assert rec_dark.split_hint_fr is not None
    assert "OIII" in rec_dark.split_hint_fr

    # Sous forte Lune : bascule Ha 60 % / SII 40 % et report OIII
    rec_moon = recommend_filters(
        target_type=ObjectType.HII,
        sensor_type=SensorType.MONO,
        bortle_class=5,
        moon_illumination_pct=85.0,
        moon_separation_deg=40.0,
        moon_up=True,
        owned_filters=[FilterCode.HA, FilterCode.OIII, FilterCode.SII],
    )
    assert [s.filter_code for s in rec_moon.filter_shares] == [FilterCode.HA, FilterCode.SII]
    assert rec_moon.split_hint_fr is not None and "OIII" in rec_moon.split_hint_fr


def test_filter_split_osc_dual_band_and_stars() -> None:
    rec = recommend_filters(
        target_type=ObjectType.HII,
        sensor_type=SensorType.OSC,
        bortle_class=5,
        moon_illumination_pct=0.0,
        moon_up=False,
        owned_filters=[FilterCode.DUAL_HA_OIII, FilterCode.UV_IR_CUT],
        slot_minutes=100.0,
    )
    assert [(s.filter_code, s.pct) for s in rec.filter_shares] == [
        (FilterCode.DUAL_HA_OIII, 85),
        (FilterCode.UV_IR_CUT, 15),
    ]
    assert rec.filter_shares[0].minutes == 85.0
