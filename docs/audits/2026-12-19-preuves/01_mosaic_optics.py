"""Preuves C1, M2 et m1 : géométrie des panneaux de mosaïque et cadrage optique.

Exécution depuis la racine du dépôt :
    uv run --extra dev python docs/audits/2026-12-19-preuves/01_mosaic_optics.py
"""

from __future__ import annotations

import math

import astropy.units as u
from astropy.coordinates import SkyCoord

from astroplan.catalog.repository import CatalogRepository
from astroplan.domain.models import ObjectType, Rig, Target
from astroplan.domain.optics import _gnomonic_offset_to_radec, analyze_framing, compute_optics


def prove_c1_vs_astropy() -> None:
    print("=== C1 (a) : _gnomonic_offset_to_radec vs Astropy directional_offset_by ===")
    center = SkyCoord(ra=83.82 * u.deg, dec=-5.39 * u.deg, frame="icrs")
    for pa in (0.0, 35.0, 90.0, 125.0):
        # Docstring optics.py:89 : « dx_deg vers la droite du capteur (+90° horaire) »
        # Sur le ciel (Nord haut, Est gauche, PA Est du Nord), la droite caméra est à PA - 90° (Ouest à PA=0°).
        expected = center.directional_offset_by((pa - 90.0) * u.deg, 1.0 * u.deg)
        ra_got, dec_got = _gnomonic_offset_to_radec(
            83.82, -5.39, dx_deg=1.0, dy_deg=0.0, camera_pa_deg=pa
        )
        got = SkyCoord(ra=ra_got * u.deg, dec=dec_got * u.deg, frame="icrs")
        sep_deg = got.separation(expected).deg
        print(
            f"  PA={pa:5.1f}° dx=+1° : attendu=({expected.ra.deg:8.4f}°, {expected.dec.deg:+8.4f}°) "
            f"obtenu=({ra_got:8.4f}°, {dec_got:+8.4f}°) -> erreur={sep_deg:.4f}°"
        )


def prove_c1_vs_ui_preview() -> None:
    print("\n=== C1 (b) : Panneaux J2000 backend vs aperçu visuel (MosaicPreview / FramingViewer) ===")
    repo = CatalogRepository.load_bundled()
    s50 = Rig(
        id="s50",
        name="Seestar S50",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        allow_camera_rotation=False,
        max_mosaic_panels=9,
    )
    n200 = Rig(
        id="n200",
        name="Newton 200/800 + ASI2600",
        focal_length_mm=800.0,
        aperture_mm=200.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        allow_camera_rotation=True,
        max_mosaic_panels=9,
    )

    for target_id, rig, pa_override in (
        ("M42", s50, None),
        ("NGC7000", n200, 90.0),
        ("M31", s50, None),
        ("IC1805", n200, 0.0),
    ):
        target = repo.get(target_id)
        assert target is not None
        optics = compute_optics(rig)
        fr = analyze_framing(target, rig, custom_pa_deg=pa_override)
        # Même géométrie que MosaicPreview.tsx:362 / FramingViewer.tsx:149 / framing.ts:58-66 :
        # caméra tournée de -PA dans le repère image (x droite = Ouest, y bas = Sud).
        center = SkyCoord(ra=target.ra_deg * u.deg, dec=target.dec_deg * u.deg, frame="icrs")
        step_x = optics.fov_width_deg * (1.0 - fr.overlap_pct / 100.0)
        step_y = optics.fov_height_deg * (1.0 - fr.overlap_pct / 100.0)
        max_sep = 0.0
        p1_info = ""
        for p in fr.panels:
            dx = ((p.col - 1) - (fr.cols - 1) / 2.0) * step_x
            dy = ((fr.rows - 1) / 2.0 - (p.row - 1)) * step_y
            # Vecteur déplacement ciel exact : dy le long de PA, dx le long de PA - 90°
            pa_rad = math.radians(fr.camera_pa_deg)
            xi = math.radians(dy * math.sin(pa_rad) - dx * math.cos(pa_rad))
            eta = math.radians(dy * math.cos(pa_rad) + dx * math.sin(pa_rad))
            dist = math.hypot(xi, eta)
            bearing = math.degrees(math.atan2(xi, eta)) % 360.0
            ui_sky = center.directional_offset_by(bearing * u.deg, math.degrees(dist) * u.deg)
            tbl_sky = SkyCoord(ra=p.ra_deg * u.deg, dec=p.dec_deg * u.deg, frame="icrs")
            sep = tbl_sky.separation(ui_sky).deg
            max_sep = max(max_sep, sep)
            if p.label == "P1":
                p1_info = (
                    f"P1 aperçu=({ui_sky.ra.deg:.3f}°, {ui_sky.dec.deg:+.3f}°) vs "
                    f"tableau=({p.ra_deg:.3f}°, {p.dec_deg:+.3f}°)"
                )
        print(
            f"  {target_id:7s} sur {rig.id:4s} ({fr.rows}x{fr.cols}, PA={fr.camera_pa_deg:5.1f}°) : "
            f"erreur max={max_sep:.2f}° ({max_sep * 60:.1f}′) | {p1_info}"
        )


def prove_m2_and_m1() -> None:
    print("\n=== M2 : Orientation auto inversée en 1 panneau ===")
    rig_land = Rig(
        id="n200",
        name="Newton 200/800 + ASI2600",
        focal_length_mm=800.0,
        aperture_mm=200.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        allow_camera_rotation=True,
    )
    opt_land = compute_optics(rig_land)
    print(f"  Capteur paysage : {opt_land.fov_width_deg*60:.1f}′ (largeur) × {opt_land.fov_height_deg*60:.1f}′ (hauteur)")
    for major, minor in ((45.0, 8.0), (55.0, 15.0)):
        tgt = Target(
            id=f"G_{int(major)}x{int(minor)}",
            common_name_fr="Galaxie allongée",
            object_type=ObjectType.G,
            ra_deg=180.0,
            dec_deg=30.0,
            major_axis_arcmin=major,
            minor_axis_arcmin=minor,
            position_angle_deg=0.0,  # grand axe Nord-Sud
        )
        auto = analyze_framing(tgt, rig_land)
        rot90 = analyze_framing(tgt, rig_land, custom_pa_deg=90.0)
        print(
            f"  Cible {major:.0f}′×{minor:.0f}′ (PA=0°) : "
            f"auto -> PA={auto.camera_pa_deg:.0f}°, fill={auto.fill_ratio:.3f}, status={auto.status.value} | "
            f"PA=90° (optimal) -> fill={rot90.fill_ratio:.3f}, status={rot90.status.value}"
        )

    print("\n=== m1 : raw_fill_single ignore l'orientation réelle sur télescope fixe ===")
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
    opt_s50 = compute_optics(s50)
    tgt_ew = Target(
        id="EW_37x10",
        common_name_fr="Cible Est-Ouest",
        object_type=ObjectType.G,
        ra_deg=180.0,
        dec_deg=30.0,
        major_axis_arcmin=37.0,
        minor_axis_arcmin=10.0,
        position_angle_deg=90.0,  # orientée Est-Ouest -> alignée sur le PETIT côté (43′) du S50
    )
    fr_s50 = analyze_framing(tgt_ew, s50)
    print(
        f"  S50 ({opt_s50.fov_width_deg*60:.1f}′×{opt_s50.fov_height_deg*60:.1f}′, PA fixe 0°), "
        f"cible 37′×10′ à PA=90° : occupation réelle largeur={37.0/(opt_s50.fov_width_deg*60)*100:.1f}%, "
        f"fill_ratio={fr_s50.fill_ratio:.3f} -> status={fr_s50.status.value} (attendu : TIGHT)"
    )


if __name__ == "__main__":
    prove_c1_vs_astropy()
    prove_c1_vs_ui_preview()
    prove_m2_and_m1()
