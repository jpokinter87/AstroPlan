"""Tests unitaires pour les calculs optiques, cadrage et mosaïques."""

from __future__ import annotations

import pytest

from astroplan.domain.models import FramingStatus, ObjectType, Rig, SensorType, Target
from astroplan.domain.optics import (
    analyze_framing,
    asiair_angle_deg,
    compute_optics,
    find_nearby_targets,
)


def _redcat51_asi533() -> Rig:
    return Rig(
        id="redcat",
        name="RedCat 51 + ASI533MC",
        focal_length_mm=250.0,
        aperture_mm=51.0,
        reducer_factor=1.0,
        sensor_width_mm=11.31,
        sensor_height_mm=11.31,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
        mosaic_overlap_pct=15.0,
        max_mosaic_panels=4,
    )


def _newton200_asi2600() -> Rig:
    return Rig(
        id="n200",
        name="Newton 200/800 + ASI2600MM",
        focal_length_mm=800.0,
        aperture_mm=200.0,
        reducer_factor=1.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        sensor_type=SensorType.MONO,
        mosaic_overlap_pct=20.0,
        max_mosaic_panels=6,
    )


def test_compute_optics_redcat51_asi533() -> None:
    optics = compute_optics(_redcat51_asi533())
    assert optics.effective_focal_length_mm == pytest.approx(250.0)
    assert optics.f_ratio == pytest.approx(4.90, abs=0.02)
    # 2 * atan(11.31 / 500) ≈ 2.5916°
    assert optics.fov_width_deg == pytest.approx(2.5916, abs=0.01)
    assert optics.fov_height_deg == pytest.approx(2.5916, abs=0.01)
    # 206.265 * 3.76 / 250 ≈ 3.102 "/px
    assert optics.pixel_scale_arcsec == pytest.approx(3.102, abs=0.01)


def test_compute_optics_with_reducer() -> None:
    rig = _newton200_asi2600().model_copy(update={"reducer_factor": 0.75})
    optics = compute_optics(rig)
    assert optics.effective_focal_length_mm == pytest.approx(600.0)
    assert optics.f_ratio == pytest.approx(3.0)
    assert optics.pixel_scale_arcsec == pytest.approx(1.293, abs=0.01)


def test_framing_optimal_single_panel() -> None:
    m42 = Target(
        id="M42",
        ra_deg=83.822,
        dec_deg=-5.391,
        major_axis_arcmin=85.0,
        minor_axis_arcmin=60.0,
        position_angle_deg=0.0,
        object_type=ObjectType.MIX,
    )
    framing = analyze_framing(m42, _redcat51_asi533(), slot_minutes=180.0)
    assert framing.status == FramingStatus.OPTIMAL
    assert framing.rows == 1
    assert framing.cols == 1
    assert framing.total_panels == 1
    assert framing.minutes_per_panel == pytest.approx(180.0)
    assert len(framing.panels) == 1
    assert framing.panels[0].ra_deg == pytest.approx(m42.ra_deg, abs=1e-4)
    assert framing.panels[0].dec_deg == pytest.approx(m42.dec_deg, abs=1e-4)


def test_framing_too_small_warning() -> None:
    m57 = Target(
        id="M57",
        ra_deg=283.396,
        dec_deg=33.029,
        major_axis_arcmin=1.4,
        minor_axis_arcmin=1.0,
        object_type=ObjectType.PN,
    )
    framing = analyze_framing(m57, _redcat51_asi533())
    assert framing.status == FramingStatus.TOO_SMALL
    assert framing.total_panels == 1


def test_framing_mosaic_required_and_panel_symmetry() -> None:
    # M31 (178' x 63', PA 35°) sur Newton 200/800 + ASI2600 (FOV ≈ 1.68° x 1.12°)
    m31 = Target(
        id="M31",
        ra_deg=10.6847,
        dec_deg=41.2687,
        major_axis_arcmin=178.0,
        minor_axis_arcmin=63.0,
        position_angle_deg=35.0,
        object_type=ObjectType.G,
    )
    framing = analyze_framing(m31, _newton200_asi2600(), slot_minutes=240.0)
    assert framing.status == FramingStatus.MOSAIC_REQUIRED
    assert framing.total_panels == framing.rows * framing.cols
    assert 2 <= framing.total_panels <= 6
    assert len(framing.panels) == framing.total_panels
    assert framing.minutes_per_panel == pytest.approx(240.0 / framing.total_panels, abs=0.1)
    # Le barycentre des panneaux doit rester centré sur M31
    mean_dec = sum(p.dec_deg for p in framing.panels) / len(framing.panels)
    assert mean_dec == pytest.approx(m31.dec_deg, abs=0.05)


def test_framing_mosaic_too_large() -> None:
    rig = _newton200_asi2600().model_copy(update={"max_mosaic_panels": 2})
    m31 = Target(
        id="M31",
        ra_deg=10.6847,
        dec_deg=41.2687,
        major_axis_arcmin=178.0,
        minor_axis_arcmin=63.0,
        position_angle_deg=35.0,
        object_type=ObjectType.G,
    )
    framing = analyze_framing(m31, rig)
    assert framing.status == FramingStatus.MOSAIC_TOO_LARGE
    assert framing.total_panels > 2


def test_framing_rotation_reduces_panels() -> None:
    # Cible allongée 110' x 25' à PA 0° sur capteur rectangulaire 1.68° x 1.12°
    rig_rot = _newton200_asi2600().model_copy(update={"allow_camera_rotation": True})
    rig_fixed = _newton200_asi2600().model_copy(update={"allow_camera_rotation": False})
    elongated = Target(
        id="ELONG",
        ra_deg=100.0,
        dec_deg=20.0,
        major_axis_arcmin=80.0,
        minor_axis_arcmin=20.0,
        position_angle_deg=0.0,
        object_type=ObjectType.G,
    )
    f_rot = analyze_framing(elongated, rig_rot)
    f_fixed = analyze_framing(elongated, rig_fixed)
    assert f_rot.total_panels == 1
    assert f_fixed.total_panels == 2
    # Si la rotation est désactivée, custom_pa_deg est ignoré (cadrage fixe à 0°)
    f_fixed_custom = analyze_framing(elongated, rig_fixed, custom_pa_deg=90.0)
    assert f_fixed_custom.camera_pa_deg == 0.0


def test_seestar_s30_pro_fits_m31_single_frame() -> None:
    """Le Seestar S30 Pro (portrait 9:16, 2.24°×3.99°) cadre M31 en 1 pose (pas le S50 Pro)."""
    from astroplan.storage.presets import SMART_TELESCOPE_PRESETS

    by_id = {p.id: p for p in SMART_TELESCOPE_PRESETS}
    s30_pro = by_id["seestar_s30_pro"]
    s50_pro = by_id["seestar_s50_pro"]

    # Les deux modèles Pro ont un capteur portrait natif 9:16 (6.26 × 11.14 mm)
    assert s30_pro.sensor_width_mm < s30_pro.sensor_height_mm
    assert s50_pro.sensor_width_mm < s50_pro.sensor_height_mm

    m31 = Target(
        id="M31",
        ra_deg=10.6847,
        dec_deg=41.2687,
        major_axis_arcmin=178.0,
        minor_axis_arcmin=63.0,
        position_angle_deg=35.0,
        object_type=ObjectType.G,
    )
    rig_s30 = Rig(
        id="s30p",
        name=s30_pro.name,
        focal_length_mm=s30_pro.focal_length_mm,
        aperture_mm=s30_pro.aperture_mm,
        sensor_width_mm=s30_pro.sensor_width_mm,
        sensor_height_mm=s30_pro.sensor_height_mm,
        pixel_size_um=s30_pro.pixel_size_um,
        sensor_type=s30_pro.sensor_type,
        allow_camera_rotation=s30_pro.allow_camera_rotation,
    )
    rig_s50 = Rig(
        id="s50p",
        name=s50_pro.name,
        focal_length_mm=s50_pro.focal_length_mm,
        aperture_mm=s50_pro.aperture_mm,
        sensor_width_mm=s50_pro.sensor_width_mm,
        sensor_height_mm=s50_pro.sensor_height_mm,
        pixel_size_um=s50_pro.pixel_size_um,
        sensor_type=s50_pro.sensor_type,
        allow_camera_rotation=s50_pro.allow_camera_rotation,
    )
    f_s30 = analyze_framing(m31, rig_s30)
    f_s50 = analyze_framing(m31, rig_s50)
    assert f_s30.total_panels == 1
    assert f_s30.status in (FramingStatus.OPTIMAL, FramingStatus.TIGHT)
    assert f_s50.total_panels > 1
    assert f_s50.status == FramingStatus.MOSAIC_REQUIRED


def test_framing_huge_mosaic_does_not_list_every_panel() -> None:
    """Audit v0.26.0 M1 : une mosaïque démesurée ne matérialise pas ses milliers de panneaux."""
    lmc = Target(
        id="LMC",
        ra_deg=80.9,
        dec_deg=-69.8,
        major_axis_arcmin=646.0,
        minor_axis_arcmin=550.0,
        object_type=ObjectType.G,
    )
    framing = analyze_framing(lmc, _newton200_asi2600())
    assert framing.status == FramingStatus.MOSAIC_TOO_LARGE
    assert framing.total_panels > 100
    assert framing.panels == []


@pytest.mark.parametrize(
    ("camera_pa", "asiair"),
    [
        (125.0, 35.0),  # NGC 3432 cadrée par Serge : AstroPlan 125°, ASIAIR 35° (05/12/2026)
        (0.0, 90.0),
        (90.0, 0.0),
        (45.0, 135.0),
        (179.0, 89.0),
    ],
)
def test_asiair_angle_is_camera_pa_minus_90_modulo_180(camera_pa: float, asiair: float) -> None:
    assert asiair_angle_deg(camera_pa) == pytest.approx(asiair)


@pytest.mark.parametrize("camera_pa", [0.0, 35.0, 90.0, 125.0])
def test_gnomonic_offset_matches_astropy_directions(camera_pa: float) -> None:
    """Audit C1 : haut capteur = PA (Nord vers Est), droite capteur = PA − 90° (Ouest à PA 0).

    Convention de l'aperçu (Nord en haut, Est à gauche, cadre tourné de −PA).
    """
    import astropy.units as u
    from astropy.coordinates import SkyCoord

    from astroplan.domain.optics import _gnomonic_offset_to_radec

    center = SkyCoord(83.82 * u.deg, -5.39 * u.deg)
    for dx, dy, direction in ((1.0, 0.0, camera_pa - 90.0), (0.0, 1.0, camera_pa)):
        ra, dec = _gnomonic_offset_to_radec(83.82, -5.39, dx, dy, camera_pa)
        # Décalage gnomonique tan(1°) ≈ 1,0001° : on compare la direction et la distance.
        got = SkyCoord(ra * u.deg, dec * u.deg)
        assert center.position_angle(got).deg % 360 == pytest.approx(direction % 360, abs=1e-3)
        assert center.separation(got).deg == pytest.approx(1.0, abs=1e-3)


def test_mosaic_first_panel_is_east_at_pa_zero() -> None:
    """Audit C1 : P1 (haut-gauche de l'aperçu) est à l'Est (AD plus grande) de P2 à PA 0°."""
    m31 = Target(
        id="M31",
        ra_deg=10.6847,
        dec_deg=41.2687,
        major_axis_arcmin=178.0,
        minor_axis_arcmin=63.0,
        position_angle_deg=90.0,
        object_type=ObjectType.G,
    )
    rig = _newton200_asi2600().model_copy(update={"allow_camera_rotation": False})
    framing = analyze_framing(m31, rig)
    assert framing.camera_pa_deg == 0.0
    assert framing.cols >= 2
    p1, p2 = framing.panels[0], framing.panels[1]
    assert (p1.row, p1.col, p2.row, p2.col) == (1, 1, 1, 2)
    assert p1.ra_deg > p2.ra_deg


def test_auto_orientation_puts_major_axis_on_long_side() -> None:
    """Audit M2 : en 1 panneau, le grand axe de l'objet va sur le grand côté du capteur."""
    galaxy = Target(
        id="G",
        ra_deg=10.0,
        dec_deg=40.0,
        major_axis_arcmin=45.0,
        minor_axis_arcmin=8.0,
        position_angle_deg=0.0,  # grand axe Nord-Sud
        object_type=ObjectType.G,
    )
    rig = _newton200_asi2600()  # paysage : 101′ × 67,5′
    framing = analyze_framing(galaxy, rig)
    assert framing.total_panels == 1
    assert framing.camera_pa_deg == 90.0
    assert framing.fill_ratio < 0.6


def test_fixed_sensor_tight_uses_real_orientation() -> None:
    """Audit m1 : capteur fixe portrait, objet Est-Ouest occupant 86 % de la largeur → TIGHT."""
    s50 = Rig(
        id="s50",
        name="Seestar S50",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        allow_camera_rotation=False,
    )
    target = Target(
        id="T",
        ra_deg=10.0,
        dec_deg=40.0,
        major_axis_arcmin=37.0,
        minor_axis_arcmin=10.0,
        position_angle_deg=90.0,
        object_type=ObjectType.G,
    )
    framing = analyze_framing(target, s50)
    assert framing.total_panels == 1
    assert framing.status == FramingStatus.TIGHT


def test_custom_framing_center_shifts_all_panels() -> None:
    m81 = Target(
        id="M81",
        ra_deg=148.888,
        dec_deg=69.065,
        major_axis_arcmin=26.9,
        minor_axis_arcmin=14.1,
        object_type=ObjectType.G,
    )
    shifted = analyze_framing(m81, _redcat51_asi533(), center_ra_deg=148.95, center_dec_deg=69.37)
    assert shifted.center_ra_deg == pytest.approx(148.95, abs=1e-4)
    assert shifted.center_dec_deg == pytest.approx(69.37, abs=1e-4)
    assert shifted.panels[0].ra_deg == pytest.approx(148.95, abs=1e-4)
    assert shifted.panels[0].dec_deg == pytest.approx(69.37, abs=1e-4)


def test_find_nearby_targets_computes_gnomonic_offset_and_midpoint() -> None:
    m81 = Target(
        id="M81",
        ra_deg=148.888,
        dec_deg=69.065,
        major_axis_arcmin=26.9,
        minor_axis_arcmin=14.1,
        object_type=ObjectType.G,
        curated_rank=5,
    )
    m82 = Target(
        id="M82",
        ra_deg=148.968,
        dec_deg=69.680,
        major_axis_arcmin=11.2,
        minor_axis_arcmin=4.3,
        object_type=ObjectType.G,
        curated_rank=6,
    )
    far = Target(
        id="M42",
        ra_deg=83.822,
        dec_deg=-5.391,
        major_axis_arcmin=85.0,
        minor_axis_arcmin=60.0,
        object_type=ObjectType.MIX,
        curated_rank=1,
    )
    nearby = find_nearby_targets(m81, [m81, m82, far], radius_deg=1.5)
    assert [n.id for n in nearby] == ["M82"]
    n = nearby[0]
    assert n.separation_arcmin == pytest.approx(36.9, abs=0.5)
    assert n.eta_deg > 0.5  # M82 est au Nord de M81
    assert n.mid_dec_deg == pytest.approx((m81.dec_deg + m82.dec_deg) / 2.0, abs=0.02)
