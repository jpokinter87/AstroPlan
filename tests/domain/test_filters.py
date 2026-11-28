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
