"""Exigences d'une cible : ciel minimum et temps d'intégration conseillé (piste 5).

Heuristique de calibrage initial, surchargeable cible par cible dans le catalogue curé
(champs `min_sky` et `integration_hours` de `Target`).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from astroplan.domain.models import Difficulty, ObjectType, SkyLevel, Target

# Bortle maximal compatible avec chaque niveau de ciel.
SKY_MAX_BORTLE: dict[SkyLevel, int] = {
    SkyLevel.CITY: 9,
    SkyLevel.SUBURBAN: 7,
    SkyLevel.RURAL: 4,
    SkyLevel.DARK: 2,
}
SKY_ORDER: list[SkyLevel] = [SkyLevel.CITY, SkyLevel.SUBURBAN, SkyLevel.RURAL, SkyLevel.DARK]

# Galaxies : brillance de surface moyenne du catalogue, en mag/arcsec² (OpenNGC). Seuils
# recalibrés (validés le 2026-11-29) : ceux de la spec (13/14 mag/arcmin², soit 21,9/22,9
# mag/arcsec²) classaient M31, M33 ou M51 en ciel noir, la moyenne sous-estimant leur cœur.
GALAXY_SB_SUBURBAN = 23.0
GALAXY_SB_RURAL = 24.0
# Repli sur la magnitude intégrée quand la brillance de surface est inconnue.
GALAXY_MAG_SUBURBAN = 8.0
GALAXY_MAG_RURAL = 10.0

INTEGRATION_HOURS_BY_DIFFICULTY: dict[Difficulty, tuple[float, float]] = {
    Difficulty.EASY: (1.0, 3.0),
    Difficulty.MEDIUM: (3.0, 6.0),
    Difficulty.HARD: (6.0, 15.0),
}
# Ciel noir exigé : objet très faible, borne haute du temps d'intégration multipliée.
DARK_SKY_INTEGRATION_FACTOR = 1.5

_NARROWBAND_TYPES = {ObjectType.HII, ObjectType.SNR, ObjectType.PN}
_REFLECTION_TYPES = {ObjectType.RN, ObjectType.MIX}
_CLUSTER_TYPES = {ObjectType.OCL, ObjectType.GCL}


class TargetRequirements(BaseModel):
    min_sky: SkyLevel
    max_bortle: int
    integration_hours: tuple[float, float]
    source: Literal["catalog", "estimate"]


def _stricter(level: SkyLevel) -> SkyLevel:
    return SKY_ORDER[min(SKY_ORDER.index(level) + 1, len(SKY_ORDER) - 1)]


def _galaxy_sky(target: Target) -> SkyLevel:
    sb, mag = target.surface_brightness, target.magnitude
    if sb is not None:
        level = (
            SkyLevel.SUBURBAN
            if sb < GALAXY_SB_SUBURBAN
            else SkyLevel.RURAL
            if sb < GALAXY_SB_RURAL
            else SkyLevel.DARK
        )
    elif mag is not None:
        level = (
            SkyLevel.SUBURBAN
            if mag <= GALAXY_MAG_SUBURBAN
            else SkyLevel.RURAL
            if mag <= GALAXY_MAG_RURAL
            else SkyLevel.DARK
        )
    else:
        level = SkyLevel.DARK
    return _stricter(level) if target.difficulty == Difficulty.HARD else level


def _estimate_min_sky(target: Target) -> SkyLevel:
    t, hard = target.object_type, target.difficulty == Difficulty.HARD
    if t in _CLUSTER_TYPES:
        return SkyLevel.CITY
    if t in _NARROWBAND_TYPES:
        return SkyLevel.SUBURBAN if hard else SkyLevel.CITY
    if t == ObjectType.G:
        return _galaxy_sky(target)
    if t in _REFLECTION_TYPES:
        return SkyLevel.SUBURBAN if target.difficulty == Difficulty.EASY else SkyLevel.RURAL
    if t == ObjectType.COMET:
        if target.magnitude is not None and target.magnitude <= 9.0:
            return SkyLevel.SUBURBAN
        return SkyLevel.RURAL
    return SkyLevel.DARK  # DN


def estimate_requirements(target: Target) -> TargetRequirements:
    """Ciel minimum et temps d'intégration : surcharge du catalogue sinon heuristique."""
    min_sky = target.min_sky or _estimate_min_sky(target)
    if target.integration_hours is not None:
        low, high = target.integration_hours
    elif target.object_type == ObjectType.COMET:
        low, high = (0.5, 2.0)
    else:
        low, high = INTEGRATION_HOURS_BY_DIFFICULTY[target.difficulty]
        if min_sky == SkyLevel.DARK:
            high *= DARK_SKY_INTEGRATION_FACTOR
    overridden = target.min_sky is not None or target.integration_hours is not None
    return TargetRequirements(
        min_sky=min_sky,
        max_bortle=SKY_MAX_BORTLE[min_sky],
        integration_hours=(low, high),
        source="catalog" if overridden else "estimate",
    )


def is_sky_compatible(min_sky: SkyLevel, bortle_class: int) -> bool:
    """Vrai si un site de cette classe de Bortle satisfait le ciel minimum demandé."""
    return bortle_class <= SKY_MAX_BORTLE[min_sky]
