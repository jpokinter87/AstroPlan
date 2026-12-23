"""Temps de pose conseillé : effets du matériel, du ciel, de la Lune et créneau dans la nuit."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.exposure import MAX_TOTAL_HOURS, advise_exposure
from astroplan.domain.models import (
    ExposureAdvice,
    FilterCode,
    MoonSummary,
    Rig,
    Site,
    Target,
    TargetVisibility,
    VisibilityInterval,
)
from astroplan.domain.optics import analyze_framing
from astroplan.domain.planner import PlanRequest, plan_night

NIGHT = datetime(2026, 12, 9, 18, 0, tzinfo=UTC)


def _at(hours: float) -> datetime:
    return NIGHT + timedelta(hours=hours)


def _target(object_type: str = "G", **kw: Any) -> Target:
    base: dict[str, Any] = {
        "id": "T",
        "ra_deg": 10.0,
        "dec_deg": 40.0,
        "major_axis_arcmin": 15.0,
        "minor_axis_arcmin": 10.0,
        "surface_brightness": 23.0 if object_type == "G" else None,
    }
    return Target.model_validate({**base, "object_type": object_type, **kw})


def _rig(**kw: Any) -> Rig:
    base: dict[str, Any] = {
        "name": "50/260",
        "focal_length_mm": 260.0,
        "aperture_mm": 50.0,
        "sensor_width_mm": 23.5,
        "sensor_height_mm": 15.7,
        "pixel_size_um": 2.9,
        "owned_filters": [FilterCode.DUAL_HA_OIII],
    }
    return Rig.model_validate({**base, **kw})


def _moon(illumination: float = 0.0, **kw: Any) -> MoonSummary:
    """Lune levée entre `up_from` et `up_to` (heures depuis le début de la nuit)."""
    up_from, up_to = kw.get("up_from", 0.0), kw.get("up_to", 10.0)
    steps = [i / 6 for i in range(61)]
    return MoonSummary(
        illumination_pct=illumination,
        phase_name_fr="",
        rise_utc=_at(up_from) if up_from > 0 else None,
        set_utc=_at(up_to) if up_to < 10 else None,
        max_altitude_deg=50.0,
        sample_times_utc=[_at(h) for h in steps],
        sample_altitudes_deg=[30.0 if up_from <= h <= up_to else -10.0 for h in steps],
    )


def _vis(
    start: float = 0.0, end: float = 10.0, transit: float | None = 5.0, **kw: Any
) -> TargetVisibility:
    if end <= start:
        return TargetVisibility(target_id="T")
    return TargetVisibility(
        target_id="T",
        intervals=[
            VisibilityInterval(
                start_utc=_at(start),
                end_utc=_at(end),
                duration_minutes=(end - start) * 60,
                start_azimuth_deg=kw.get("az_start", 90.0),
                end_azimuth_deg=kw.get("az_end", 270.0),
                max_altitude_deg=85.0,
                mean_altitude_deg=kw.get("mean_alt", 90.0),
            )
        ],
        total_visible_minutes=(end - start) * 60,
        transit_utc=None if transit is None else _at(transit),
        min_moon_separation_deg=kw.get("sep"),
        moon_up_during_visibility=kw.get("sep") is not None,
    )


def _advise(
    target: Target | None = None,
    rig: Rig | None = None,
    bortle: int = 6,
    moon: MoonSummary | None = None,
    vis: TargetVisibility | None = None,
    logged: float = 0.0,
) -> ExposureAdvice:
    target, rig = target or _target(), rig or _rig()
    site = Site(name="S", latitude_deg=45.764, longitude_deg=4.8357, bortle_class=bortle)
    return advise_exposure(
        target, rig, site, moon or _moon(), vis or _vis(), analyze_framing(target, rig), logged
    )


def test_reference_conditions_give_reference_time_centred_on_transit() -> None:
    advice = _advise()
    assert advice.total_hours == advice.remaining_hours == 4.5
    assert (advice.slot_start_utc, advice.slot_end_utc) == (_at(2.75), _at(7.25))
    assert (advice.slot_minutes, advice.tonight_pct, advice.nights) == (270.0, 100.0, 1)


def test_fainter_galaxy_and_catalog_override() -> None:
    assert _advise(_target(surface_brightness=24.0)).total_hours == 9.0  # ×2 par magnitude
    assert _advise(_target(integration_hours=[4, 9])).total_hours == 6.0  # moyenne géométrique


def test_faster_optics_need_less_time_within_limits() -> None:
    assert _advise(rig=_rig(aperture_mm=35.36)).total_hours == 9.0  # f/7,4 : deux fois plus long
    fast = _advise(rig=_rig(aperture_mm=400.0)).total_hours
    assert fast == pytest.approx(4.5 * 0.25, abs=0.15)


def test_light_pollution_hurts_galaxies_more_than_filtered_nebulae() -> None:
    def ratio(target: Target, rig: Rig) -> float:
        return (
            _advise(target, rig, bortle=8).total_hours / _advise(target, rig, bortle=4).total_hours
        )

    nebula = _target("HII")
    assert ratio(_target(), _rig()) > 2 * ratio(nebula, _rig())
    no_filter = _rig(owned_filters=[])
    assert _advise(nebula, no_filter).total_hours > _advise(nebula).total_hours
    assert ratio(nebula, no_filter) > ratio(nebula, _rig())
    assert "sans filtre bande étroite" in _advise(nebula, no_filter).rationale_fr


def test_moon_lengthens_exposure_by_phase_and_distance() -> None:
    full_near = _advise(moon=_moon(100), vis=_vis(sep=20.0)).total_hours
    full_far = _advise(moon=_moon(100), vis=_vis(sep=120.0)).total_hours
    quarter = _advise(moon=_moon(50), vis=_vis(sep=120.0)).total_hours
    assert full_near > full_far > quarter >= 4.5
    assert _advise(moon=_moon(100), vis=_vis(sep=20.0)).moonless_hours == 4.5


def test_slot_avoids_the_moon_when_the_moonless_part_is_long_enough() -> None:
    moon = _moon(80, up_to=6.0)
    short = _advise(_target(surface_brightness=22.0), moon=moon, vis=_vis(sep=60.0))
    assert short.total_hours == 2.5
    assert short.slot_start_utc == _at(6.0)  # au plus près du méridien, une fois la Lune couchée
    long = _advise(_target(surface_brightness=25.0), moon=moon, vis=_vis(sep=60.0))
    assert "Lune" in long.rationale_fr
    assert long.slot_minutes == 600.0


def test_slot_without_transit_goes_to_the_highest_end() -> None:
    rising = _advise(vis=_vis(transit=None, az_start=60.0, az_end=120.0))
    setting = _advise(vis=_vis(transit=None, az_start=240.0, az_end=300.0))
    assert rising.slot_end_utc == _at(10.0)
    assert setting.slot_start_utc == _at(0.0)


def test_low_target_needs_more_time() -> None:
    assert _advise(vis=_vis(mean_alt=30.0)).total_hours > 4.5


def test_several_nights_journal_and_invisible_target() -> None:
    faint = _target(integration_hours=[10, 10])
    night4h = _vis(3.0, 7.0)
    advice = _advise(faint, vis=night4h)
    assert (advice.total_hours, advice.nights, advice.tonight_pct) == (10.0, 3, 40.0)
    after = _advise(faint, vis=night4h, logged=7.0)
    assert (after.remaining_hours, after.nights, after.slot_minutes) == (3.0, 1, 180.0)
    done = _advise(faint, vis=night4h, logged=12.0)
    assert (done.remaining_hours, done.nights, done.slot_start_utc) == (0.0, None, None)
    hidden = _advise(faint, vis=_vis(0.0, 0.0))
    assert (hidden.total_hours, hidden.nights, hidden.tonight_pct) == (10.0, None, 0.0)


def test_mosaic_multiplies_and_total_is_capped() -> None:
    wide = _target(major_axis_arcmin=400.0, minor_axis_arcmin=150.0)
    framing = analyze_framing(wide, _rig())
    assert framing.total_panels == 2
    assert _advise(wide).total_hours == 1.5  # 2 × 0,75 h (minimum d'une galaxie)
    assert "2 panneaux de 0,8 h" in _advise(wide).rationale_fr
    dn = _target("DN", difficulty="difficile")
    slow = _rig(aperture_mm=20.0)
    assert _advise(dn, slow, bortle=9).total_hours == MAX_TOTAL_HOURS


# Temps d'intégration réels d'images terminées (Bortle 6), moyenne géométrique des versions :
# identifiant, instrument (S50, S50 Pro, S30 Pro), heures.
SEESTAR = {
    "S50": {"focal_length_mm": 250.0, "sensor_width_mm": 3.13, "sensor_height_mm": 5.57},
    "S50P": {"sensor_width_mm": 6.26, "sensor_height_mm": 11.14},
    "S30P": {
        "focal_length_mm": 160.0,
        "aperture_mm": 30.0,
        "sensor_width_mm": 6.26,
        "sensor_height_mm": 11.14,
    },
}
LIBRARY = [
    ("IC342", "S50", 4.9),
    ("M101", "S50", 3.6),
    ("M101", "S30P", 3.1),
    ("M106", "S30P", 9.8),
    ("M108", "S50", 4.0),
    ("M81", "S50", 4.8),
    ("M86", "S30P", 12.7),
    ("NGC4236", "S50", 7.5),
    ("NGC4449", "S50", 6.2),
    ("NGC4631", "S50", 4.6),
    ("IC1318", "S30P", 4.3),
    ("M16", "S50", 4.5),
    ("M20", "S50", 4.2),
    ("M27", "S50P", 3.6),
    ("M45", "S30P", 4.6),
    ("M8", "S30P", 2.3),
    ("NGC1499", "S50", 2.5),
    ("NGC7000", "S50", 2.1),
    ("VEIL_FULL", "S50P", 1.7),
    ("IC1848", "S30P", 10.3),
    ("IC405", "S50P", 2.7),
    ("IC410", "S50", 7.2),
    ("IC417", "S50", 4.8),
    ("NGC2264", "S30P", 2.2),
    ("NGC6888", "S50", 15.0),
    ("NGC7380", "S50P", 6.1),
    ("NGC7635", "S30P", 13.6),
    ("SH2-101", "S50", 7.5),
    ("SH2-132", "S50P", 8.0),
    ("B150", "S50P", 9.3),
    ("LDN1235", "S50P", 8.1),
    ("SH2-129", "S30P", 11.0),
    ("VDB141", "S50", 7.0),
]


def _seestar(scope: str) -> Rig:
    return _rig(allow_camera_rotation=False, **SEESTAR[scope])


def _library_ratio(target_id: str, scope: str, hours: float) -> float:
    target = get_default_catalog().get(target_id)
    assert target is not None
    return _advise(target, _seestar(scope)).total_hours / hours


def test_calibration_matches_real_library() -> None:
    ratios = sorted(_library_ratio(*row) for row in LIBRARY)
    assert 0.75 <= ratios[len(ratios) // 2] <= 1.33  # pas de biais d'ensemble
    within = sum(1 / 2.5 <= r <= 2.5 for r in ratios)
    assert within / len(ratios) >= 0.9


def test_andromeda_takes_about_one_hour_per_field() -> None:
    m31 = get_default_catalog().get("M31")
    assert m31 is not None
    assert _advise(m31, _seestar("S30P")).total_hours <= 1.0  # tient dans un champ
    mosaic = _advise(m31, _seestar("S50P"))
    assert mosaic.total_hours <= 4.0
    assert "4 panneaux de 1,0 h" in mosaic.rationale_fr


def _plan(**kw: Any) -> PlanRequest:
    return PlanRequest.model_validate(
        {
            "site": Site(name="S", latitude_deg=45.764, longitude_deg=4.8357, bortle_class=6),
            "rig": _rig(aperture_mm=25.0),
            "night_date": date(2026, 12, 9),
            "target_count": 2,
            **kw,
        }
    )


def test_fit_exposure_criterion_plans_targets_that_can_be_finished() -> None:
    curated = get_default_catalog().list_curated()

    def worst_share(fit: bool) -> float:
        slots = plan_night(_plan(fit_exposure=fit), curated).plans[0].slots
        shares = []
        for sl in slots:
            assert sl.exposure is not None
            shares.append(sl.duration_minutes / 60 / sl.exposure.remaining_hours)
        return min(shares)

    default, fit = worst_share(False), worst_share(True)
    assert fit >= 0.95
    assert fit > default


def test_fit_exposure_keeps_displayed_scores_intrinsic() -> None:
    curated = get_default_catalog().list_curated()
    pins = {"pinned_target_ids": ["M31"], "target_count": 1}
    base = plan_night(_plan(**pins), curated).plans[0]
    fit = plan_night(_plan(**pins, fit_exposure=True), curated).plans[0]
    assert fit.slots[0].score == base.slots[0].score
