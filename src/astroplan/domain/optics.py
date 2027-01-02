"""Calculs optiques : champ de vision (FOV), échantillonnage, cadrage et mosaïque."""

from __future__ import annotations

import math
from collections.abc import Sequence

from astroplan.domain.models import (
    FramingAnalysis,
    FramingStatus,
    MosaicPanel,
    NearbyTarget,
    OpticsSummary,
    Rig,
    Target,
)

RAD_TO_ARCSEC = 206264.80624709636
# Au-delà, les panneaux d'une mosaïque (de toute façon trop grande) ne sont pas listés
MAX_LISTED_PANELS = 100


def compute_optics(rig: Rig) -> OpticsSummary:
    """Calcule les caractéristiques optiques exactes d'un rig (télescope + capteur)."""
    eff_fl = rig.focal_length_mm * rig.reducer_factor
    f_ratio = eff_fl / rig.aperture_mm
    fov_w_deg = math.degrees(2.0 * math.atan(rig.sensor_width_mm / (2.0 * eff_fl)))
    fov_h_deg = math.degrees(2.0 * math.atan(rig.sensor_height_mm / (2.0 * eff_fl)))
    fov_diag_deg = math.hypot(fov_w_deg, fov_h_deg)
    pixel_scale_arcsec = (rig.pixel_size_um * 1e-3 / eff_fl) * RAD_TO_ARCSEC
    return OpticsSummary(
        effective_focal_length_mm=round(eff_fl, 2),
        f_ratio=round(f_ratio, 2),
        fov_width_deg=round(fov_w_deg, 4),
        fov_height_deg=round(fov_h_deg, 4),
        fov_diagonal_deg=round(fov_diag_deg, 4),
        pixel_scale_arcsec=round(pixel_scale_arcsec, 3),
    )


def asiair_angle_deg(camera_pa_deg: float) -> float:
    """Angle affiché par l'ASIAIR pour ce cadrage : PA du haut du capteur − 90°, modulo 180°.

    Relevé terrain (NGC 3432, 05/12/2026) : AstroPlan 125°, ASIAIR 35° pour le même cadrage.
    L'ASIAIR compte sur 0–360° : il peut afficher cette valeur + 180° (même cadrage).
    """
    return (camera_pa_deg - 90.0) % 180.0


def _projected_ellipse_spans(
    major_deg: float,
    minor_deg: float,
    target_pa_deg: float,
    camera_pa_deg: float,
) -> tuple[float, float]:
    """Projette l'enveloppe d'une ellipse sur les axes (largeur, hauteur) de la caméra.

    Convention astronomique :
    - PA = 0° : axe hauteur (+Y) de la caméra orienté Nord, axe largeur (+X) orienté Est-Ouest.
    - `target_pa_deg` : angle du grand axe de l'objet Est du Nord.
    """
    theta = math.radians(target_pa_deg - camera_pa_deg)
    a = major_deg / 2.0
    b = minor_deg / 2.0
    cos_t = math.cos(theta)
    sin_t = math.sin(theta)
    span_h = 2.0 * math.hypot(a * cos_t, b * sin_t)
    span_w = 2.0 * math.hypot(a * sin_t, b * cos_t)
    return span_w, span_h


def _panels_for_axis(required_deg: float, fov_deg: float, overlap_frac: float) -> int:
    if required_deg <= fov_deg:
        return 1
    step = fov_deg * (1.0 - overlap_frac)
    if step <= 0:
        return 1
    return 1 + math.ceil((required_deg - fov_deg) / step - 1e-9)


def _gnomonic_offset_to_radec(
    ra0_deg: float,
    dec0_deg: float,
    dx_deg: float,
    dy_deg: float,
    camera_pa_deg: float,
) -> tuple[float, float]:
    """Convertit un décalage (dx, dy) en degrés dans le repère caméra vers (RA, Dec) J2000.

    - dy > 0 : direction haut capteur (PA = camera_pa_deg).
    - dx > 0 : direction droite capteur (PA − 90°, vers l'Ouest à PA 0), comme dans l'aperçu
      (Nord en haut, Est à gauche).
    """
    pa = math.radians(camera_pa_deg)
    # Coordonnées plan tangent : xi = Est (+RA), eta = Nord (+Dec)
    xi = math.radians(dy_deg * math.sin(pa) - dx_deg * math.cos(pa))
    eta = math.radians(dy_deg * math.cos(pa) + dx_deg * math.sin(pa))

    ra0 = math.radians(ra0_deg)
    dec0 = math.radians(dec0_deg)
    rho = math.hypot(xi, eta)
    if rho < 1e-12:
        return ra0_deg % 360.0, dec0_deg

    c = math.atan(rho)
    sin_c = math.sin(c)
    cos_c = math.cos(c)
    sin_dec0 = math.sin(dec0)
    cos_dec0 = math.cos(dec0)

    sin_dec = cos_c * sin_dec0 + (eta * sin_c * cos_dec0) / rho
    sin_dec = max(-1.0, min(1.0, sin_dec))
    dec = math.asin(sin_dec)

    ra = ra0 + math.atan2(xi * sin_c, rho * cos_dec0 * cos_c - eta * sin_dec0 * sin_c)
    return math.degrees(ra) % 360.0, math.degrees(dec)


def _build_mosaic_panels(
    center_ra_deg: float,
    center_dec_deg: float,
    rows: int,
    cols: int,
    fov_w_deg: float,
    fov_h_deg: float,
    overlap_frac: float,
    camera_pa_deg: float,
) -> list[MosaicPanel]:
    step_w = fov_w_deg * (1.0 - overlap_frac)
    step_h = fov_h_deg * (1.0 - overlap_frac)
    panels: list[MosaicPanel] = []
    idx = 1
    for r in range(rows):
        # Du haut vers le bas
        dy = ((rows - 1) / 2.0 - r) * step_h
        for c in range(cols):
            dx = (c - (cols - 1) / 2.0) * step_w
            ra, dec = _gnomonic_offset_to_radec(
                center_ra_deg, center_dec_deg, dx, dy, camera_pa_deg
            )
            panels.append(
                MosaicPanel(
                    label=f"P{idx}",
                    row=r + 1,
                    col=c + 1,
                    ra_deg=round(ra, 5),
                    dec_deg=round(dec, 5),
                )
            )
            idx += 1
    return panels


def _radec_to_gnomonic_deg(
    ra0_deg: float,
    dec0_deg: float,
    ra_deg: float,
    dec_deg: float,
) -> tuple[float, float, float] | None:
    """Projette `(ra_deg, dec_deg)` sur le plan tangent centré en `(ra0_deg, dec0_deg)`.

    Retourne `(xi_deg, eta_deg, sep_deg)` avec `xi > 0` vers l'Est (+AD) et `eta > 0` vers
    le Nord (+Déc), ou `None` si le point est dans l'hémisphère opposé.
    """
    ra0 = math.radians(ra0_deg)
    dec0 = math.radians(dec0_deg)
    ra = math.radians(ra_deg)
    dec = math.radians(dec_deg)
    dra = ra - ra0
    sin_dec0, cos_dec0 = math.sin(dec0), math.cos(dec0)
    sin_dec, cos_dec = math.sin(dec), math.cos(dec)
    cos_c = sin_dec0 * sin_dec + cos_dec0 * cos_dec * math.cos(dra)
    if cos_c <= 0.05:
        return None
    xi = (cos_dec * math.sin(dra)) / cos_c
    eta = (cos_dec0 * sin_dec - sin_dec0 * cos_dec * math.cos(dra)) / cos_c
    sep = math.acos(max(-1.0, min(1.0, cos_c)))
    return math.degrees(xi), math.degrees(eta), math.degrees(sep)


def find_nearby_targets(
    target: Target,
    catalog_targets: Sequence[Target],
    radius_deg: float,
    limit: int = 12,
) -> list[NearbyTarget]:
    """Trouve les objets du catalogue voisins de `target` dans `radius_deg` degrés."""
    if radius_deg <= 0.0:
        return []
    cos_dec = max(0.05, math.cos(math.radians(target.dec_deg)))
    ra_window = min(180.0, radius_deg / cos_dec + 0.5)

    matches: list[tuple[bool, float, NearbyTarget]] = []
    for cand in catalog_targets:
        if cand.id == target.id:
            continue
        if abs(cand.dec_deg - target.dec_deg) > radius_deg + 0.1:
            continue
        dra = abs(((cand.ra_deg - target.ra_deg + 180.0) % 360.0) - 180.0)
        if dra > ra_window:
            continue
        proj = _radec_to_gnomonic_deg(target.ra_deg, target.dec_deg, cand.ra_deg, cand.dec_deg)
        if proj is None:
            continue
        xi_deg, eta_deg, sep_deg = proj
        if sep_deg > radius_deg or sep_deg < 1e-4:
            continue
        # Point milieu exact sur la sphère dans le plan tangent (PA = 0° : dx = -xi, dy = eta)
        mid_ra, mid_dec = _gnomonic_offset_to_radec(
            target.ra_deg, target.dec_deg, -xi_deg / 2.0, eta_deg / 2.0, 0.0
        )
        matches.append(
            (
                cand.curated_rank is None,
                sep_deg,
                NearbyTarget(
                    id=cand.id,
                    common_name_fr=cand.common_name_fr,
                    object_type=cand.object_type,
                    ra_deg=cand.ra_deg,
                    dec_deg=cand.dec_deg,
                    major_axis_arcmin=cand.major_axis_arcmin,
                    minor_axis_arcmin=cand.minor_axis_arcmin,
                    position_angle_deg=cand.position_angle_deg,
                    separation_arcmin=round(sep_deg * 60.0, 1),
                    xi_deg=round(xi_deg, 4),
                    eta_deg=round(eta_deg, 4),
                    mid_ra_deg=round(mid_ra, 5),
                    mid_dec_deg=round(mid_dec, 5),
                ),
            )
        )

    matches.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in matches[:limit]]


def analyze_framing(
    target: Target,
    rig: Rig,
    slot_minutes: float | None = None,
    custom_pa_deg: float | None = None,
    framing_margin: float = 1.15,
    center_ra_deg: float | None = None,
    center_dec_deg: float | None = None,
) -> FramingAnalysis:
    """Analyse le cadrage d'un objet pour un rig et calcule la mosaïque si nécessaire."""
    optics = compute_optics(rig)
    fov_w = optics.fov_width_deg
    fov_h = optics.fov_height_deg
    overlap_frac = rig.mosaic_overlap_pct / 100.0

    major_deg = target.major_axis_arcmin / 60.0
    minor_deg = min(target.minor_axis_arcmin, target.major_axis_arcmin) / 60.0
    req_maj = major_deg * framing_margin
    req_min = minor_deg * framing_margin
    target_pa = target.position_angle_deg if target.position_angle_deg is not None else 0.0

    if not rig.allow_camera_rotation:
        candidate_pas = [0.0]
    elif custom_pa_deg is not None:
        candidate_pas = [custom_pa_deg % 180.0]
    else:
        candidate_pas = [
            target_pa % 180.0,
            (target_pa + 90.0) % 180.0,
        ]

    best_choice: tuple[int, float, float, int, int, float, float] | None = None
    for pa in candidate_pas:
        span_w, span_h = _projected_ellipse_spans(req_maj, req_min, target_pa, pa)
        cols = _panels_for_axis(span_w, fov_w, overlap_frac)
        rows = _panels_for_axis(span_h, fov_h, overlap_frac)
        total = rows * cols
        eff_w = fov_w + (cols - 1) * fov_w * (1.0 - overlap_frac)
        eff_h = fov_h + (rows - 1) * fov_h * (1.0 - overlap_frac)
        fill = max(span_w / eff_w, span_h / eff_h)
        # Préférer le minimum de panneaux, puis la plus grande marge (grand axe sur le grand côté)
        key = (total, fill)
        if best_choice is None or key < (best_choice[0], best_choice[1]):
            best_choice = (total, fill, pa, rows, cols, eff_w, eff_h)

    assert best_choice is not None
    total_panels, fill_ratio, chosen_pa, rows, cols, eff_w, eff_h = best_choice

    target_pixels_major = (target.major_axis_arcmin * 60.0) / optics.pixel_scale_arcsec
    # Occupation sans marge à l'orientation retenue (capteur fixe ou angle imposé compris)
    raw_w, raw_h = _projected_ellipse_spans(major_deg, minor_deg, target_pa, chosen_pa)
    raw_fill_single = max(raw_w / fov_w, raw_h / fov_h)

    if total_panels > 1:
        if total_panels > rig.max_mosaic_panels:
            status = FramingStatus.MOSAIC_TOO_LARGE
            note = (
                f"Mosaïque {rows}×{cols} ({total_panels} panneaux) supérieure à la limite "
                f"configurée ({rig.max_mosaic_panels} panneaux)."
            )
        else:
            status = FramingStatus.MOSAIC_REQUIRED
            note = (
                f"Champ trop étroit pour 1 pose : mosaïque {rows}×{cols} ({total_panels} panneaux, "
                f"recouvrement {rig.mosaic_overlap_pct:.0f} %)."
            )
    elif major_deg < 0.06 * min(fov_w, fov_h) or target_pixels_major < 25.0:
        status = FramingStatus.TOO_SMALL
        note = (
            f"Objet très petit pour cette focale (~{target_pixels_major:.0f} px de grand axe). "
            "Privilégier une focale plus longue ou un cadrage grand champ."
        )
    elif raw_fill_single > 0.85:
        status = FramingStatus.TIGHT
        note = "Cadrage serré en 1 panneau : vérifier la marge autour des extensions faibles."
    else:
        status = FramingStatus.OPTIMAL
        note = "Cadrage optimal en 1 seul panneau."

    has_custom_center = center_ra_deg is not None and center_dec_deg is not None
    eff_center_ra = (
        center_ra_deg % 360.0 if has_custom_center and center_ra_deg is not None else target.ra_deg
    )
    eff_center_dec = (
        max(-90.0, min(90.0, center_dec_deg))
        if has_custom_center and center_dec_deg is not None
        else target.dec_deg
    )

    panels = (
        _build_mosaic_panels(
            center_ra_deg=eff_center_ra,
            center_dec_deg=eff_center_dec,
            rows=rows,
            cols=cols,
            fov_w_deg=fov_w,
            fov_h_deg=fov_h,
            overlap_frac=overlap_frac,
            camera_pa_deg=chosen_pa,
        )
        if total_panels <= MAX_LISTED_PANELS
        else []
    )
    minutes_per_panel = round(slot_minutes / total_panels, 1) if slot_minutes is not None else None

    return FramingAnalysis(
        status=status,
        rows=rows,
        cols=cols,
        total_panels=total_panels,
        camera_pa_deg=round(chosen_pa, 1),
        fill_ratio=round(min(fill_ratio, 1.0), 3),
        target_pixels_major=round(target_pixels_major, 1),
        effective_fov_width_deg=round(eff_w, 4),
        effective_fov_height_deg=round(eff_h, 4),
        overlap_pct=rig.mosaic_overlap_pct,
        minutes_per_panel=minutes_per_panel,
        panels=panels,
        note_fr=note,
        center_ra_deg=round(eff_center_ra, 5) if has_custom_center else None,
        center_dec_deg=round(eff_center_dec, 5) if has_custom_center else None,
    )
