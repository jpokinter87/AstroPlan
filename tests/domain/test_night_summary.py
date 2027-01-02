"""Tests de la synthèse lunaire de la nuit (lot L2)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from astroplan.domain.models import MoonSummary, NightBounds, ObjectType, TwilightMode
from astroplan.domain.night_summary import (
    FamilyVerdict,
    FilterFamily,
    FilterVerdict,
    NightCategory,
    filter_verdicts_for,
    summarize_night,
)

SUNSET = datetime(2026, 12, 1, 16, 0, tzinfo=UTC)
NIGHT_START = SUNSET + timedelta(hours=2)  # 18:00
NIGHT_END = NIGHT_START + timedelta(hours=10)  # 04:00
SUNRISE = NIGHT_END + timedelta(hours=2)  # 06:00


def _night(duration_hours: float = 10.0) -> NightBounds:
    return NightBounds(
        night_date=SUNSET.date(),
        twilight_mode=TwilightMode.ASTRONOMICAL,
        effective_twilight_mode=TwilightMode.ASTRONOMICAL,
        sunset_utc=SUNSET,
        sunrise_utc=SUNRISE,
        night_start_utc=NIGHT_START,
        night_end_utc=NIGHT_START + timedelta(hours=duration_hours),
        duration_minutes=duration_hours * 60.0,
    )


def _moon(illum: float, altitudes: list[float]) -> MoonSummary:
    step = timedelta(hours=10) / (len(altitudes) - 1)
    return MoonSummary(
        illumination_pct=illum,
        phase_name_fr="test",
        max_altitude_deg=max(altitudes),
        sample_times_utc=[NIGHT_START + i * step for i in range(len(altitudes))],
        sample_altitudes_deg=altitudes,
    )


def _verdicts(summary_verdicts: list[FamilyVerdict]) -> dict[FilterFamily, FilterVerdict]:
    return {v.family: v.verdict for v in summary_verdicts}


def test_new_moon_is_dark_night() -> None:
    s = summarize_night(_night(), _moon(3.0, [-20.0] * 11))
    assert s.category is NightCategory.DARK
    assert s.dark_minutes == 600.0
    assert s.moon_free_dark_minutes == 600.0
    assert _verdicts(s.filter_verdicts)[FilterFamily.BROADBAND] is FilterVerdict.IDEAL
    assert ObjectType.G in s.favored_types
    assert not s.discouraged_types


def test_full_moon_all_night_is_moonlit() -> None:
    s = summarize_night(_night(), _moon(98.0, [30.0] * 11))
    assert s.category is NightCategory.MOONLIT
    assert s.moon_free_dark_minutes == 0.0
    v = _verdicts(s.filter_verdicts)
    assert v[FilterFamily.BROADBAND] is FilterVerdict.NOT_IDEAL
    assert v[FilterFamily.OIII] is FilterVerdict.NOT_IDEAL
    assert v[FilterFamily.DUAL_BAND] is FilterVerdict.OK
    assert v[FilterFamily.HA_SII] is FilterVerdict.OK
    assert {ObjectType.G, ObjectType.RN, ObjectType.DN} <= set(s.discouraged_types)
    assert {ObjectType.OCL, ObjectType.GCL, ObjectType.HII} <= set(s.favored_types)
    assert "bande étroite" in s.headline_fr


def test_moon_rising_mid_night_is_partial_with_ordered_segments() -> None:
    # Lune sous l'horizon la première moitié, levée ensuite (passage à 0° au milieu)
    alts = [-10.0 + 2.0 * i for i in range(11)]  # -10 → +10, 0° à 23:00
    s = summarize_night(_night(), _moon(70.0, alts))
    assert s.category is NightCategory.PARTIAL
    assert abs(s.moon_free_dark_minutes - 300.0) < 1.0
    kinds = [seg.kind for seg in s.segments]
    assert kinds == ["twilight", "dark", "moon", "twilight"]
    for prev, nxt in zip(s.segments, s.segments[1:], strict=False):
        assert prev.end_utc == nxt.start_utc
    assert s.segments[0].start_utc == SUNSET and s.segments[-1].end_utc == SUNRISE
    # s = 0,7 × 0,5 = 0,35 → large bande OK, OIII non idéal
    v = _verdicts(s.filter_verdicts)
    assert v[FilterFamily.BROADBAND] is FilterVerdict.OK
    assert v[FilterFamily.OIII] is FilterVerdict.NOT_IDEAL
    # Stratégie mixte proposée (5 h sans Lune puis 5 h avec Lune à 70 %)
    assert s.mixed_strategy is not None
    assert [p.kind for p in s.mixed_strategy.phases] == ["dark", "moon"]
    assert "sans Lune" in s.mixed_strategy.summary_fr


def test_filter_verdict_thresholds() -> None:
    def at(sev: float) -> dict[FilterFamily, FilterVerdict]:
        return _verdicts(filter_verdicts_for(sev))

    assert at(0.149)[FilterFamily.BROADBAND] is FilterVerdict.IDEAL
    assert at(0.15)[FilterFamily.BROADBAND] is FilterVerdict.OK
    assert at(0.4)[FilterFamily.BROADBAND] is FilterVerdict.NOT_IDEAL
    assert at(0.39)[FilterFamily.DUAL_BAND] is FilterVerdict.IDEAL
    assert at(0.4)[FilterFamily.DUAL_BAND] is FilterVerdict.OK
    assert at(0.29)[FilterFamily.OIII] is FilterVerdict.OK
    assert at(0.3)[FilterFamily.OIII] is FilterVerdict.NOT_IDEAL


def test_polar_day_without_dark_night() -> None:
    s = summarize_night(_night(0.0), _moon(50.0, [10.0] * 11))
    assert s.dark_minutes == 0.0
    assert "dark" not in [seg.kind for seg in s.segments]
    assert "Aucune nuit noire" in s.headline_fr


def test_partial_moon_up_all_night_headline_promises_no_moon_free_hours() -> None:
    """Audit croisé m4 : Lune à 50 % levée toute la nuit → pas d'« heures sans Lune » promises."""
    s = summarize_night(_night(), _moon(50.0, [30.0] * 11))
    assert s.category is NightCategory.PARTIAL
    assert s.moon_free_dark_minutes == 0.0
    assert "sans Lune" not in s.headline_fr


def test_mixed_nebulae_are_recommended_on_dark_nights() -> None:
    """Audit croisé m4 : les nébuleuses mixtes (M42, M20…) figurent dans les types conseillés."""
    dark = summarize_night(_night(), _moon(3.0, [-20.0] * 11))
    assert ObjectType.MIX in dark.favored_types
    assert dark.mixed_strategy is None
