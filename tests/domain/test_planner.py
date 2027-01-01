"""Tests unitaires pour le scoring et le planificateur 1 / 2 / 3 objets."""

from __future__ import annotations

import time
from datetime import date, timedelta

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.models import (
    FilterCode,
    HorizonPoint,
    ObjectType,
    ProjectStatus,
    Rig,
    SensorType,
    Site,
    Target,
)
from astroplan.domain.planner import (
    CustomSlotSpec,
    PlanRequest,
    evaluate_custom_plan,
    plan_night,
)


def _site_france() -> Site:
    return Site(
        id="fr",
        name="Jardin Lyon",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        bortle_class=5,
        min_useful_altitude_deg=20.0,
        horizon_points=[
            HorizonPoint(azimuth_deg=0.0, altitude_deg=15.0),
            HorizonPoint(azimuth_deg=90.0, altitude_deg=20.0),
            HorizonPoint(azimuth_deg=180.0, altitude_deg=12.0),
            HorizonPoint(azimuth_deg=270.0, altitude_deg=22.0),
        ],
    )


def _rig_redcat() -> Rig:
    return Rig(
        id="redcat",
        name="RedCat 51 + ASI533MC",
        focal_length_mm=250.0,
        aperture_mm=51.0,
        sensor_width_mm=11.31,
        sensor_height_mm=11.31,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
        mosaic_overlap_pct=15.0,
        max_mosaic_panels=4,
    )


def test_plan_1_2_3_targets_non_overlapping_and_fast() -> None:
    catalog = get_default_catalog()
    curated = catalog.list_curated()
    site = _site_france()
    rig = _rig_redcat()

    for count, min_slot in [(1, 120), (2, 90), (3, 75), (4, 60)]:
        t0 = time.perf_counter()
        resp = plan_night(
            PlanRequest(
                site=site,
                rig=rig,
                night_date=date(2026, 11, 28),
                target_count=count,
                min_slot_minutes=min_slot,
                transition_minutes=15,
            ),
            curated,
        )
        elapsed = time.perf_counter() - t0
        assert elapsed < 1.0, f"Plan {count} objets trop lent : {elapsed:.3f}s"
        assert len(resp.plans) >= 1

        best = resp.plans[0]
        assert len(best.slots) == count
        ids = [sl.target.id for sl in best.slots]
        assert len(set(ids)) == count  # cibles distinctes

        for idx, slot in enumerate(best.slots):
            assert slot.duration_minutes >= min_slot - 0.5
            assert slot.start_utc >= resp.night_bounds.night_start_utc - timedelta(minutes=1)
            assert slot.end_utc <= resp.night_bounds.night_end_utc + timedelta(minutes=1)
            if idx > 0:
                gap = (slot.start_utc - best.slots[idx - 1].end_utc).total_seconds() / 60.0
                assert gap >= 14.5  # transition >= 15 min


def test_pinned_target_always_included() -> None:
    curated = get_default_catalog().list_curated()
    resp = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 12, 15),
            target_count=2,
            min_slot_minutes=90,
            pinned_target_ids=["M42"],
        ),
        curated,
    )
    assert resp.plans
    for plan in resp.plans:
        assert "M42" in [sl.target.id for sl in plan.slots]


def test_four_targets_with_three_pinned_fills_night() -> None:
    curated = get_default_catalog().list_curated()
    resp = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 11, 28),
            target_count=4,
            min_slot_minutes=60,
            transition_minutes=5,
            pinned_target_ids=["B150", "IC434", "NGC2238"],
        ),
        curated,
    )
    assert resp.plans
    best = resp.plans[0]
    ids = [sl.target.id for sl in best.slots]
    assert len(ids) == 4
    assert len(set(ids)) == 4
    assert {"B150", "IC434", "NGC2238"}.issubset(set(ids))
    assert best.coverage_pct > 75.0


def test_real_sample_step_used_for_altitude_indexing() -> None:
    """m6 : l'indexation des échantillons utilise le pas réel (linspace), pas 5.0 min fixe."""
    from astroplan.domain.planner import _sample_step_minutes

    # Nuit de 702.7 min -> 142 échantillons (141 intervalles), pas réel = 4.98368... min
    step = _sample_step_minutes(702.7, 142)
    assert abs(step - (702.7 / 141)) < 1e-9
    # À la fin de nuit (702.7 min), l'indice doit tomber exactement sur 141 (dernier échantillon)
    assert round(702.7 / step) == 141


def test_full_moon_prefers_emission_over_galaxies() -> None:
    curated = get_default_catalog().list_curated()
    # 2026-11-24 : Pleine Lune (~99 %)
    resp = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 11, 24),
            target_count=1,
            min_slot_minutes=120,
        ),
        curated,
    )
    assert resp.moon.illumination_pct > 90.0
    assert resp.plans
    top_target = resp.plans[0].slots[0].target
    assert top_target.object_type in {ObjectType.HII, ObjectType.SNR, ObjectType.PN}


def test_exclude_completed_and_custom_plan_evaluation() -> None:
    catalog = get_default_catalog()
    curated = catalog.list_curated()
    req = PlanRequest(
        site=_site_france(),
        rig=_rig_redcat(),
        night_date=date(2026, 12, 15),
        target_count=1,
        exclude_completed=True,
    )
    first = plan_night(req, curated)
    lead_id = first.plans[0].slots[0].target.id

    second = plan_night(
        req,
        curated,
        project_statuses={lead_id: (ProjectStatus.COMPLETED, 8.0)},
    )
    assert second.plans[0].slots[0].target.id != lead_id

    # Évaluation manuelle d'un plan personnalisé avec chevauchement volontaire
    nb = first.night_bounds
    custom = evaluate_custom_plan(
        req.model_copy(update={"target_count": 2}),
        [
            CustomSlotSpec(
                target_id="M31",
                start_utc=nb.night_start_utc,
                end_utc=nb.night_start_utc + timedelta(hours=3),
            ),
            CustomSlotSpec(
                target_id="M42",
                start_utc=nb.night_start_utc + timedelta(hours=2),
                end_utc=nb.night_start_utc + timedelta(hours=5),
            ),
        ],
        {t.id: t for t in curated},
    )
    assert len(custom.slots) == 2
    assert any("Chevauchement" in w for w in custom.warnings_fr)


def test_smart_telescope_disables_meridian_flip_warnings() -> None:
    from astroplan.domain.models import RigCategory

    catalog = get_default_catalog()
    curated = catalog.list_curated()
    site = _site_france()
    refractor = _rig_redcat().model_copy(update={"category": RigCategory.REFRACTOR})
    smartscope = _rig_redcat().model_copy(update={"category": RigCategory.SMART_TELESCOPE})

    # M42 transite au milieu de la nuit du 15 décembre -> créneau complet couvre le méridien
    req_eq = PlanRequest(
        site=site,
        rig=refractor,
        night_date=date(2026, 12, 15),
        target_count=1,
        pinned_target_ids=["M42"],
    )
    req_smart = req_eq.model_copy(update={"rig": smartscope})

    slot_eq = plan_night(req_eq, curated).plans[0].slots[0]
    slot_smart = plan_night(req_smart, curated).plans[0].slots[0]

    assert slot_eq.transit_utc is not None
    assert slot_eq.meridian_flip_in_slot is True
    assert any("retournement" in w for w in slot_eq.warnings_fr)

    assert slot_smart.transit_utc is not None
    assert slot_smart.meridian_flip_in_slot is False
    assert not any("retournement" in w or "méridien" in w.lower() for w in slot_smart.warnings_fr)


def test_plan_restricted_to_clear_window() -> None:
    """L1 : créneaux tous dans la fenêtre dégagée ; la nuit affichée reste entière."""
    curated = get_default_catalog().list_curated()
    base = PlanRequest(
        site=_site_france(),
        rig=_rig_redcat(),
        night_date=date(2026, 11, 28),
        target_count=2,
        min_slot_minutes=60,
    )
    full = plan_night(base, curated)
    ns = full.night_bounds.night_start_utc
    w_start, w_end = ns + timedelta(hours=2), ns + timedelta(hours=5)

    resp = plan_night(
        base.model_copy(update={"window_start_utc": w_start, "window_end_utc": w_end}), curated
    )
    assert resp.night_bounds == full.night_bounds
    assert resp.plans
    for plan in resp.plans:
        for slot in plan.slots:
            assert slot.start_utc >= w_start - timedelta(minutes=1)
            assert slot.end_utc <= w_end + timedelta(minutes=1)


def test_plan_window_outside_night_gives_no_plan_and_warning() -> None:
    curated = get_default_catalog().list_curated()
    base = PlanRequest(
        site=_site_france(), rig=_rig_redcat(), night_date=date(2026, 11, 28), min_slot_minutes=90
    )
    ne = plan_night(base, curated).night_bounds.night_end_utc
    resp = plan_night(
        base.model_copy(
            update={
                "window_start_utc": ne + timedelta(hours=1),
                "window_end_utc": ne + timedelta(hours=3),
            }
        ),
        curated,
    )
    assert resp.plans == []
    assert any("fenêtre dégagée" in w for w in resp.warnings_fr)


def test_custom_plan_evaluation_in_polar_day_scores_nothing() -> None:
    """Audit m7 : en jour polaire, un plan manuel n'est ni noté ni couvert, et l'on prévient."""
    from datetime import UTC, datetime

    catalog = get_default_catalog()
    tromso = _site_france().model_copy(
        update={"latitude_deg": 69.65, "longitude_deg": 18.96, "timezone": "Europe/Oslo"}
    )
    req = PlanRequest(site=tromso, rig=_rig_redcat(), night_date=date(2026, 6, 21))
    custom = evaluate_custom_plan(
        req,
        [
            CustomSlotSpec(
                target_id="M31",
                start_utc=datetime(2026, 6, 21, 22, 0, tzinfo=UTC),
                end_utc=datetime(2026, 6, 21, 23, 0, tzinfo=UTC),
            )
        ],
        {t.id: t for t in catalog.list_curated()},
    )
    assert custom.slots == []
    assert custom.total_score == 0.0
    assert custom.coverage_pct == 0.0
    assert any("Jour polaire" in w for w in custom.warnings_fr)


def test_plan_uses_saved_camera_pa_per_target() -> None:
    """Un angle de capteur mémorisé pour une cible remplace le choix automatique."""
    curated = get_default_catalog().list_curated()
    resp = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 12, 15),
            target_count=1,
            min_slot_minutes=90,
            pinned_target_ids=["M42"],
            camera_pa_by_target={"M42": 55.0},
        ),
        curated,
    )
    slot = resp.plans[0].slots[0]
    assert slot.target.id == "M42"
    assert slot.framing.camera_pa_deg == 55.0


def test_four_targets_when_three_targets_dominate_every_window() -> None:
    """Audit M1 : 3 cibles meilleures partout ne doivent pas empêcher un plan à 4 cibles."""
    site = Site(
        id="lyon",
        name="Lyon",
        latitude_deg=45.75,
        longitude_deg=4.85,
        horizon_points=[HorizonPoint(azimuth_deg=0.0, altitude_deg=20.0)],
    )
    rig = Rig(
        id="s50",
        name="Seestar S50",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        allow_camera_rotation=False,
    )
    targets = [
        Target(
            id=f"T{i}",
            object_type=ObjectType.HII,
            ra_deg=0.0,
            dec_deg=65.0,
            major_axis_arcmin=30.0,
            minor_axis_arcmin=25.0,
            magnitude=7.0,
            curated_rank=i if i <= 3 else 100 + i,
        )
        for i in range(1, 7)
    ]
    resp = plan_night(
        PlanRequest(site=site, rig=rig, night_date=date(2026, 12, 19), target_count=4),
        targets,
    )
    assert resp.plans
    for plan in resp.plans:
        ids = [sl.target.id for sl in plan.slots]
        assert len(ids) == 4
        assert len(set(ids)) == 4


def test_short_night_fits_back_to_back_slots() -> None:
    """Audit R1 : 4 x 45 min + 3 x 5 min = 195 min tiennent dans une nuit de 208 min.

    Même chose en mode 3 (3 x 60 min + 2 x 5 min = 190 min).
    """
    site = Site(
        id="lyon",
        name="Lyon",
        latitude_deg=45.75,
        longitude_deg=4.85,
        horizon_points=[HorizonPoint(azimuth_deg=0.0, altitude_deg=20.0)],
    )
    rig = Rig(
        id="s50",
        name="Seestar S50",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        allow_camera_rotation=False,
    )
    targets = [
        Target(
            id=f"T{i}",
            object_type=ObjectType.HII,
            ra_deg=270.0,
            dec_deg=65.0,
            major_axis_arcmin=30.0,
            minor_axis_arcmin=25.0,
            magnitude=7.0,
            curated_rank=i,
        )
        for i in range(1, 7)
    ]
    for count, slot_min in ((4, 45), (3, 60)):
        resp = plan_night(
            PlanRequest(
                site=site,
                rig=rig,
                night_date=date(2026, 7, 9),
                target_count=count,
                min_slot_minutes=slot_min,
            ),
            targets,
        )
        needed = count * slot_min + (count - 1) * 5
        assert needed <= resp.night_bounds.duration_minutes < needed + 20
        assert resp.plans, (count, slot_min, resp.night_bounds.duration_minutes)
        for plan in resp.plans:
            assert len({sl.target.id for sl in plan.slots}) == count


def _full_moon_request(**kw: object) -> PlanRequest:
    """Pleine Lune du 23/12/2026, haute toute la nuit (entre le Taureau et les Gémeaux)."""
    return PlanRequest.model_validate(
        {
            "site": _site_france(),
            "rig": _rig_redcat(),
            "night_date": date(2026, 12, 23),
            "target_count": 2,
            "min_slot_minutes": 90,
            **kw,
        }
    )


def test_far_from_moon_moves_plan_away_from_the_moon() -> None:
    """Retour de Serge : par Pleine Lune, viser « le plus loin possible de la Lune »."""
    curated = get_default_catalog().list_curated()

    def separations(far: bool) -> list[float]:
        resp = plan_night(_full_moon_request(far_from_moon=far), curated)
        return [
            180.0 if sl.min_moon_separation_deg is None else sl.min_moon_separation_deg
            for sl in resp.plans[0].slots
        ]

    default, far = separations(False), separations(True)
    assert sum(far) > sum(default)
    assert min(far) >= 80.0


def test_far_from_moon_keeps_displayed_scores_intrinsic() -> None:
    """Le critère change le choix des cibles, pas la note affichée d'une même cible."""
    curated = get_default_catalog().list_curated()
    pins = {"pinned_target_ids": ["M31"], "target_count": 1}
    base = plan_night(_full_moon_request(**pins), curated).plans[0]
    far = plan_night(_full_moon_request(**pins, far_from_moon=True), curated).plans[0]
    assert far.slots[0].score == base.slots[0].score


def test_constellation_filter_restricts_plan_but_keeps_pins() -> None:
    curated = get_default_catalog().list_curated()
    resp = plan_night(_full_moon_request(constellations=["Cep", "Cas"]), curated)
    assert resp.plans
    for plan in resp.plans:
        assert {sl.target.constellation for sl in plan.slots} <= {"Cep", "Cas"}

    pinned = plan_night(
        _full_moon_request(constellations=["Cep"], pinned_target_ids=["M42"]), curated
    ).plans[0]
    assert {sl.target.constellation for sl in pinned.slots} == {"Cep", "Ori"}


def test_constellation_without_enough_targets_is_explained() -> None:
    """La Croix du Sud ne se lève jamais à Lyon : l'avertissement nomme la vraie cause."""
    curated = get_default_catalog().list_curated()
    resp = plan_night(_full_moon_request(constellations=["Cru"]), curated)
    assert resp.plans == []
    assert any("constellation" in w for w in resp.warnings_fr)


def test_excluded_target_ids_omits_target_unless_pinned() -> None:
    curated = get_default_catalog().list_curated()
    base = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 12, 15),
            target_count=2,
            min_slot_minutes=90,
        ),
        curated,
    )
    assert base.plans
    rejected_id = base.plans[0].slots[0].target.id

    without = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 12, 15),
            target_count=2,
            min_slot_minutes=90,
            excluded_target_ids=[rejected_id],
        ),
        curated,
    )
    assert without.plans
    for plan in without.plans:
        assert rejected_id not in [sl.target.id for sl in plan.slots]

    # Une cible épinglée prime sur l'exclusion
    pinned = plan_night(
        PlanRequest(
            site=_site_france(),
            rig=_rig_redcat(),
            night_date=date(2026, 12, 15),
            target_count=2,
            min_slot_minutes=90,
            pinned_target_ids=[rejected_id],
            excluded_target_ids=[rejected_id],
        ),
        curated,
    )
    assert pinned.plans
    assert rejected_id in [sl.target.id for sl in pinned.plans[0].slots]
