"""Temps de pose total conseillé d'une cible, et créneau à lui consacrer dans la nuit.

Le catalogue ne donne une brillance de surface que pour les galaxies : un calcul photonique
absolu est donc impossible pour les nébuleuses. On part d'une durée de référence par objet et
par champ (Bortle 6, sans Lune, Seestar S50 Pro, objet haut), corrigée par des rapports
physiques : lumière reçue par pixel, fond de ciel, extinction atmosphérique, panneaux.

Les durées de référence sont calées sur les temps d'intégration réels d'une bibliothèque
d'images Seestar S50 / S50 Pro / S30 Pro prises sous un ciel Bortle 6 (décembre 2026) : cf.
`test_calibration_matches_real_library`. Ce sont des ordres de grandeur, pas une mesure du
signal/bruit.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from astroplan.domain.filters import CLUSTER_TYPES, NARROWBAND_TYPES, compute_moon_severity
from astroplan.domain.models import (
    Difficulty,
    ExposureAdvice,
    FilterCode,
    FramingAnalysis,
    FramingStatus,
    MoonSummary,
    ObjectType,
    Rig,
    Site,
    Target,
    TargetVisibility,
    VisibilityInterval,
)
from astroplan.domain.optics import compute_optics

NARROWBAND_FILTERS = {
    FilterCode.DUAL_HA_OIII,
    FilterCode.DUAL_SII_OIII,
    FilterCode.HA,
    FilterCode.OIII,
    FilterCode.SII,
}

# --- Durée de référence (heures par champ) ---
CLUSTER_HOURS = 1.5
NEBULA_HOURS = {Difficulty.EASY: 3.0, Difficulty.MEDIUM: 6.0, Difficulty.HARD: 10.0}
# Nébuleuses obscures : jamais faciles (les « faciles » d'OpenNGC viennent d'une magnitude
# qui est celle des étoiles du champ).
DARK_NEBULA_HOURS = 4.0
DARK_NEBULA_HARD_HOURS = 10.0
# Galaxies : ×2 par magnitude de brillance de surface en moins, et d'autant moins de pose que
# la galaxie est grande (ses détails couvrent plus de pixels, son cœur est bien plus brillant
# que la moyenne du catalogue : M31).
GALAXY_REF_SB = 23.0
GALAXY_REF_SIZE_ARCMIN = 15.0
GALAXY_SIZE_EXPONENT = 0.8
GALAXY_MAX_SIZE_FACTOR = 2.5
GALAXY_REF_HOURS = 4.5
GALAXY_HOURS_RANGE = (0.75, 15.0)

# --- Matériel : diamètre² × échantillonnage² (lumière reçue par pixel) ---
REF_LIGHT_GRASP = 13_230.0  # mm² × (″/px)² : 50 mm f/5,2, pixels de 2,9 µm (S50 Pro)
# Un suréchantillonnage plus fin est supposé regroupé (binning) au traitement.
MIN_PIXEL_SCALE_ARCSEC = 0.7
OPTICS_FACTOR_RANGE = (0.25, 5.0)

# --- Fond de ciel (mag/arcsec² au zénith selon la classe de Bortle) ---
BORTLE_SQM = {1: 21.9, 2: 21.7, 3: 21.45, 4: 20.9, 5: 19.9, 6: 19.0, 7: 18.3, 8: 17.9, 9: 17.5}
REF_SQM = BORTLE_SQM[6]
# Fond ajouté par la Pleine Lune proche, en multiples du fond de référence (~18 mag/arcsec²).
FULL_MOON_SKY = 2.5
# Temps ∝ fond^exposant. En théorie 1 pour un objet noyé dans le ciel ; adouci, car on accepte
# en pratique une image moins profonde sous un ciel clair plutôt que de multiplier les nuits.
BROADBAND_SKY_EXPONENT = 0.6
MIXED_SKY_EXPONENT = 0.45
NARROWBAND_SKY_EXPONENT = 0.3
CLUSTER_SKY_EXPONENT = 0.2
# Nébuleuse facile = brillante : son propre signal domine en partie le ciel, qui pèse donc moins.
BRIGHT_SKY_RELIEF = 0.6
# Nébuleuse en émission photographiée sans filtre à bande étroite.
NO_NARROWBAND_FACTOR = 2.0

EXTINCTION_MAG_PER_AIRMASS = 0.2
MAX_AIRMASS = 3.0
MIN_FIELD_HOURS = 0.25
# Au-delà, le chiffre n'a plus de sens pratique.
MAX_TOTAL_HOURS = 100.0


def _reference_hours(target: Target) -> float:
    if target.integration_hours is not None:  # précisé dans le catalogue
        low, high = target.integration_hours
        return math.sqrt(max(0.25, low) * max(0.25, high))
    if target.object_type in CLUSTER_TYPES:
        return CLUSTER_HOURS
    if target.object_type == ObjectType.COMET:
        return 1.0
    if target.object_type == ObjectType.DN:
        hard = target.difficulty == Difficulty.HARD
        return DARK_NEBULA_HARD_HOURS if hard else DARK_NEBULA_HOURS
    if target.object_type == ObjectType.G and target.surface_brightness is not None:
        brightness = 0.3 * (target.surface_brightness - GALAXY_REF_SB)
        hours = GALAXY_REF_HOURS * 10**brightness
        size = max(0.1, target.major_axis_arcmin) / GALAXY_REF_SIZE_ARCMIN
        hours = float(hours * min(GALAXY_MAX_SIZE_FACTOR, size**-GALAXY_SIZE_EXPONENT))
        return min(GALAXY_HOURS_RANGE[1], max(GALAXY_HOURS_RANGE[0], hours))
    return NEBULA_HOURS[target.difficulty]


def _optics_factor(rig: Rig) -> float:
    scale = max(MIN_PIXEL_SCALE_ARCSEC, compute_optics(rig).pixel_scale_arcsec)
    grasp = (rig.aperture_mm * scale) ** 2
    return min(OPTICS_FACTOR_RANGE[1], max(OPTICS_FACTOR_RANGE[0], REF_LIGHT_GRASP / grasp))


def _sky_exponent(target: Target, has_narrowband: bool) -> float:
    if target.object_type in CLUSTER_TYPES:
        return CLUSTER_SKY_EXPONENT
    exponent = BROADBAND_SKY_EXPONENT
    if has_narrowband and target.object_type in NARROWBAND_TYPES:
        exponent = NARROWBAND_SKY_EXPONENT
    elif has_narrowband and target.object_type == ObjectType.MIX:
        exponent = MIXED_SKY_EXPONENT
    bright = target.difficulty == Difficulty.EASY and target.object_type not in (
        ObjectType.G,  # brillance de surface déjà prise en compte
        ObjectType.DN,
    )
    return exponent * BRIGHT_SKY_RELIEF if bright else exponent


def _moon_up_fraction(moon: MoonSummary, start: datetime, end: datetime) -> float:
    alts = [
        a
        for t, a in zip(moon.sample_times_utc, moon.sample_altitudes_deg, strict=False)
        if start <= t <= end
    ]
    if not alts:  # plage plus courte que le pas d'échantillonnage
        return 1.0
    return sum(a > 0.0 for a in alts) / len(alts)


def _moon_sky(moon: MoonSummary, vis: TargetVisibility, fraction: float) -> float:
    """Fond ajouté par la Lune : cube de l'éclairement (un quartier éclaire ~10 fois moins)."""
    if not vis.moon_up_during_visibility:
        return 0.0
    # Facteur d'éloignement partagé avec les conseils de filtres (éclairement neutralisé à 100 %)
    distance = compute_moon_severity(100.0, vis.min_moon_separation_deg, True)
    return float(FULL_MOON_SKY * distance * (moon.illumination_pct / 100.0) ** 3 * fraction)


def _moonless_part(iv: VisibilityInterval, moon: MoonSummary) -> VisibilityInterval | None:
    """Plus longue partie de l'intervalle avant le lever ou après le coucher de la Lune."""
    parts: list[tuple[datetime, datetime]] = []
    if moon.rise_utc is not None and iv.start_utc < moon.rise_utc < iv.end_utc:
        parts.append((iv.start_utc, moon.rise_utc))
    if moon.set_utc is not None and iv.start_utc < moon.set_utc < iv.end_utc:
        parts.append((moon.set_utc, iv.end_utc))
    if not parts:
        return None
    start, end = max(parts, key=lambda p: p[1] - p[0])
    if _moon_up_fraction(moon, start, end) > 0.2:  # la Lune s'est levée ET couchée entre-temps
        return None
    return iv.model_copy(
        update={
            "start_utc": start,
            "end_utc": end,
            "duration_minutes": (end - start).total_seconds() / 60.0,
        }
    )


def _altitude_factor(mean_altitude_deg: float) -> float:
    airmass = min(MAX_AIRMASS, 1.0 / math.sin(math.radians(max(5.0, mean_altitude_deg))))
    return float(10 ** (0.8 * EXTINCTION_MAG_PER_AIRMASS * (airmass - 1.0)))


def _round_hours(hours: float) -> float:
    step = 0.25 if hours < 2.0 else 0.5 if hours < 10.0 else 1.0
    return max(0.25, round(hours / step) * step)


def _best_window(
    iv: VisibilityInterval, vis: TargetVisibility, minutes: float
) -> tuple[datetime, datetime]:
    """Créneau de `minutes` le plus haut dans l'intervalle : centré sur le méridien si possible."""
    length = timedelta(minutes=minutes)
    latest = max(iv.start_utc, iv.end_utc - length)
    if vis.transit_utc is not None:
        start = min(latest, max(iv.start_utc, vis.transit_utc - length / 2))
    else:  # pas de méridien dans la nuit : l'objet monte à l'Est ou descend à l'Ouest
        start = latest if iv.end_azimuth_deg < 180.0 else iv.start_utc
    return start, min(iv.end_utc, start + length)


def _times(label: str, factor: float) -> str:
    return f"{label} ×{factor:.1f}".replace(".", ",")


def advise_exposure(
    target: Target,
    rig: Rig,
    site: Site,
    moon: MoonSummary,
    vis: TargetVisibility,
    framing: FramingAnalysis,
    logged_hours: float = 0.0,
) -> ExposureAdvice:
    """Temps de pose total conseillé dans les conditions de cette nuit, et créneau à lui donner."""
    base = _reference_hours(target)
    optics = _optics_factor(rig)
    has_nb = bool(set(rig.owned_filters) & NARROWBAND_FILTERS)
    exponent = _sky_exponent(target, has_nb)
    site_sky = 10 ** (0.4 * (REF_SQM - BORTLE_SQM[site.bortle_class]))
    sky = site_sky**exponent
    no_filter = target.object_type in NARROWBAND_TYPES and not has_nb

    # Mosaïque irréalisable avec ce rig : on conseille un seul champ sur une partie de l'objet
    panels = framing.total_panels if framing.status == FramingStatus.MOSAIC_REQUIRED else 1
    field_hours = base * optics * sky * (NO_NARROWBAND_FACTOR if no_filter else 1.0)
    dark_hours = max(MIN_FIELD_HOURS, field_hours) * panels

    iv = max(vis.intervals, key=lambda i: i.duration_minutes, default=None)
    moon_factor = altitude = 1.0
    if iv is not None:
        altitude = _altitude_factor(iv.mean_altitude_deg)
        moonless = _moonless_part(iv, moon)
        needed_dark = (dark_hours * altitude - logged_hours) * 60.0
        if moonless is not None and moonless.duration_minutes >= needed_dark:
            iv = moonless  # la partie sans Lune suffit : autant y placer toute la pose
        else:
            added = _moon_sky(moon, vis, _moon_up_fraction(moon, iv.start_utc, iv.end_utc))
            moon_factor = (1.0 + added / site_sky) ** exponent
    total = _round_hours(min(MAX_TOTAL_HOURS, dark_hours * moon_factor * altitude))
    remaining = max(0.0, total - logged_hours)

    reasons = [f"Référence {base:.1f} h".replace(".", ","), _times("matériel", optics)]
    reasons.append(_times(f"ciel Bortle {site.bortle_class}", sky))
    if no_filter:
        reasons.append(_times("sans filtre bande étroite", NO_NARROWBAND_FACTOR))
    if moon_factor >= 1.05:
        reasons.append(_times("Lune", moon_factor))
    if altitude >= 1.05:
        reasons.append(_times("hauteur", altitude))
    if panels > 1:
        reasons.append(f"{panels} panneaux de {total / panels:.1f} h".replace(".", ","))
    elif framing.status == FramingStatus.MOSAIC_TOO_LARGE:
        reasons.append("pour un seul champ (mosaïque trop grande)")

    advice = ExposureAdvice(
        total_hours=total,
        moonless_hours=_round_hours(min(MAX_TOTAL_HOURS, dark_hours * altitude)),
        remaining_hours=round(remaining, 2),
        rationale_fr=" · ".join(reasons),
    )
    if iv is None or iv.duration_minutes <= 0.0 or remaining <= 0.0:
        return advice
    needed = remaining * 60.0
    start, end = _best_window(iv, vis, min(needed, iv.duration_minutes))
    return advice.model_copy(
        update={
            "slot_start_utc": start,
            "slot_end_utc": end,
            "slot_minutes": round((end - start).total_seconds() / 60.0, 1),
            "tonight_pct": round(min(100.0, 100.0 * iv.duration_minutes / needed), 1),
            # À 5 % près, une nuit suffit : inutile d'en annoncer une de plus
            "nights": max(1, math.ceil(needed / iv.duration_minutes - 0.05)),
        }
    )
