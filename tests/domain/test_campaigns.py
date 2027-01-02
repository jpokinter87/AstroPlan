"""Tests unitaires pour les campagnes multi-nuits (alertes fin de saison & collections)."""

from __future__ import annotations

from datetime import date

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.campaigns import (
    compute_collections,
    compute_project_season_alerts,
)
from astroplan.domain.models import ObservationProject, ProjectStatus, Site
from astroplan.domain.season import compute_season

LYON = Site(
    id="s1",
    name="Lyon",
    latitude_deg=45.764,
    longitude_deg=4.8357,
    timezone="Europe/Paris",
)


def test_season_alerts_detect_ending_this_month_and_off_season() -> None:
    cat = get_default_catalog()
    m42 = cat.get("M42")
    assert m42 is not None
    season = compute_season(LYON, [m42], 2026)["M42"]
    assert season.good_months
    # Trouver le dernier mois d'un bloc favorable (suivi d'un mois non favorable)
    good_set = set(season.good_months)
    last_good = next(m for m in season.good_months if ((m % 12) + 1) not in good_set)
    prev_good = ((last_good - 2) % 12) + 1
    off_month = (last_good % 12) + 1

    projects = [
        ObservationProject(
            target_id="M42", status=ProjectStatus.IN_PROGRESS, goal_hours=6.0, total_minutes=120.0
        ),
        ObservationProject(
            target_id="M31", status=ProjectStatus.COMPLETED, goal_hours=4.0, total_minutes=240.0
        ),
    ]

    alerts_end = compute_project_season_alerts(projects, cat, LYON, date(2026, last_good, 10))
    # Les projets terminés sont exclus
    assert [a.target_id for a in alerts_end] == ["M42"]
    assert alerts_end[0].urgency == "ending_this_month"
    assert alerts_end[0].remaining_hours == 4.0
    assert "Dernier mois favorable" in alerts_end[0].message_fr

    if prev_good in good_set:
        alerts_soon = compute_project_season_alerts(projects, cat, LYON, date(2026, prev_good, 10))
        assert alerts_soon[0].urgency == "ending_soon"

    alerts_off = compute_project_season_alerts(projects, cat, LYON, date(2026, off_month, 10))
    assert alerts_off[0].urgency == "off_season"
    assert alerts_off[0].next_good_month is not None
    assert "Hors saison" in alerts_off[0].message_fr


def test_collections_link_journal_progress_and_tonight_visibility() -> None:
    cat = get_default_catalog()
    projects = [
        ObservationProject(
            target_id="M31", status=ProjectStatus.COMPLETED, goal_hours=4.0, total_minutes=240.0
        ),
        ObservationProject(
            target_id="M42", status=ProjectStatus.IN_PROGRESS, goal_hours=5.0, total_minutes=90.0
        ),
    ]
    collections = compute_collections(cat, projects, site=LYON, night_date=date(2026, 12, 15))
    by_id = {c.id: c for c in collections}

    assert {"debutant", "messier", "caldwell", "galaxies_faciles", "sharpless"} == set(by_id)
    messier = by_id["messier"]
    assert messier.total_count == 109
    assert messier.completed_count == 1
    assert messier.in_progress_count == 1
    assert messier.progress_pct > 0.0
    assert messier.visible_tonight_remaining_count > 0

    m42_item = next(i for i in messier.items if i.target_id == "M42")
    assert m42_item.status == ProjectStatus.IN_PROGRESS
    assert m42_item.visible_tonight is True

    m31_item = next(i for i in messier.items if i.target_id == "M31")
    assert m31_item.status == ProjectStatus.COMPLETED

    # Sans site : visible_tonight reste False mais la progression est calculée
    offline_col = compute_collections(cat, projects)
    assert all(c.visible_tonight_remaining_count == 0 for c in offline_col)
    assert next(c for c in offline_col if c.id == "debutant").completed_count == 1


def test_mixed_moon_strategy_aligns_broadband_to_dark_phase_and_narrowband_to_moon() -> None:
    """Sur une nuit mixte (Lune levée en 1re partie puis couchée), la stratégie mixte place
    la cible bande étroite pendant la Lune et la galaxie pendant les heures sans Lune."""
    from astroplan.domain.astronomy import compute_moon_ephemeris, compute_night_bounds
    from astroplan.domain.models import FilterCode, ObjectType, Rig, SensorType, Target
    from astroplan.domain.planner import PlanRequest, plan_night

    # Chercher une date d'hiver 2026 où la Lune se couche en milieu de nuit (1er quartier)
    mixed_date = date(2026, 12, 17)
    nb = compute_night_bounds(LYON, mixed_date)
    moon = compute_moon_ephemeris(LYON, nb)
    assert moon.illumination_pct >= 30.0
    assert moon.sample_altitudes_deg[0] > 0.0 and moon.sample_altitudes_deg[-1] < 0.0

    # Deux cibles circumpolaires identiques en visibilité : une HII (bande étroite) et une G (large)
    neb = Target(
        id="TEST_HII",
        common_name_fr="Nébuleuse test",
        ra_deg=15.0,
        dec_deg=65.0,
        major_axis_arcmin=45.0,
        minor_axis_arcmin=35.0,
        object_type=ObjectType.HII,
        curated_rank=10,
    )
    gal = Target(
        id="TEST_GAL",
        common_name_fr="Galaxie test",
        ra_deg=15.0,
        dec_deg=65.0,
        major_axis_arcmin=45.0,
        minor_axis_arcmin=35.0,
        object_type=ObjectType.G,
        curated_rank=10,
    )
    rig = Rig(
        name="Test 400mm",
        focal_length_mm=400.0,
        aperture_mm=80.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
        owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
    )
    req = PlanRequest(
        site=LYON,
        rig=rig,
        night_date=mixed_date,
        target_count=2,
        min_slot_minutes=120,
        mixed_moon_strategy=True,
    )
    resp = plan_night(req, [neb, gal], max_alternatives=1)
    assert resp.plans
    slots = resp.plans[0].slots
    assert [s.target.id for s in slots] == ["TEST_HII", "TEST_GAL"]
    # La galaxie est placée après le coucher de la Lune → pas d'avertissement lunaire injustifié
    assert slots[1].filters.moon_warning is None
