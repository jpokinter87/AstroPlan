"""Tests des exigences par cible : ciel minimum et temps d'intégration (lot L4)."""

from __future__ import annotations

import pytest

from astroplan.domain.models import Difficulty, ObjectType, SkyLevel, Target
from astroplan.domain.requirements import estimate_requirements, is_sky_compatible


def _target(
    object_type: ObjectType,
    difficulty: Difficulty = Difficulty.MEDIUM,
    magnitude: float | None = None,
    surface_brightness: float | None = None,
    **extra: object,
) -> Target:
    return Target.model_validate(
        {
            "id": "T1",
            "ra_deg": 10.0,
            "dec_deg": 20.0,
            "major_axis_arcmin": 10.0,
            "minor_axis_arcmin": 5.0,
            "object_type": object_type,
            "difficulty": difficulty,
            "magnitude": magnitude,
            "surface_brightness": surface_brightness,
            **extra,
        }
    )


@pytest.mark.parametrize(
    ("object_type", "difficulty", "expected"),
    [
        (ObjectType.OCL, Difficulty.HARD, SkyLevel.CITY),
        (ObjectType.GCL, Difficulty.MEDIUM, SkyLevel.CITY),
        (ObjectType.HII, Difficulty.MEDIUM, SkyLevel.CITY),
        (ObjectType.SNR, Difficulty.EASY, SkyLevel.CITY),
        (ObjectType.PN, Difficulty.HARD, SkyLevel.SUBURBAN),
        (ObjectType.SNR, Difficulty.HARD, SkyLevel.SUBURBAN),
        (ObjectType.RN, Difficulty.MEDIUM, SkyLevel.RURAL),
        (ObjectType.MIX, Difficulty.HARD, SkyLevel.RURAL),
        (ObjectType.RN, Difficulty.EASY, SkyLevel.SUBURBAN),
        (ObjectType.DN, Difficulty.EASY, SkyLevel.DARK),
    ],
)
def test_min_sky_by_type(
    object_type: ObjectType, difficulty: Difficulty, expected: SkyLevel
) -> None:
    req = estimate_requirements(_target(object_type, difficulty))
    assert req.min_sky == expected
    assert req.source == "estimate"


@pytest.mark.parametrize(
    ("magnitude", "surface_brightness", "expected"),
    [
        # Brillance de surface (mag/arcsec²) prioritaire sur la magnitude.
        (12.5, 22.9, SkyLevel.SUBURBAN),
        (6.0, 23.5, SkyLevel.RURAL),
        (6.0, 24.0, SkyLevel.DARK),
        # Repli sur la magnitude intégrée.
        (8.0, None, SkyLevel.SUBURBAN),
        (10.0, None, SkyLevel.RURAL),
        (10.5, None, SkyLevel.DARK),
        # Aucune photométrie : ciel noir par prudence.
        (None, None, SkyLevel.DARK),
    ],
)
def test_galaxy_photometry(
    magnitude: float | None, surface_brightness: float | None, expected: SkyLevel
) -> None:
    req = estimate_requirements(
        _target(ObjectType.G, magnitude=magnitude, surface_brightness=surface_brightness)
    )
    assert req.min_sky == expected


def test_hard_galaxy_is_one_step_stricter() -> None:
    assert (
        estimate_requirements(_target(ObjectType.G, Difficulty.HARD, magnitude=8.0)).min_sky
        == SkyLevel.RURAL
    )
    assert (
        estimate_requirements(_target(ObjectType.G, Difficulty.HARD, magnitude=11.0)).min_sky
        == SkyLevel.DARK
    )


@pytest.mark.parametrize(
    ("object_type", "difficulty", "expected"),
    [
        (ObjectType.HII, Difficulty.EASY, (1.0, 3.0)),
        (ObjectType.HII, Difficulty.MEDIUM, (3.0, 6.0)),
        (ObjectType.SNR, Difficulty.HARD, (6.0, 15.0)),
        # Ciel noir exigé : borne haute × 1,5.
        (ObjectType.DN, Difficulty.EASY, (1.0, 4.5)),
    ],
)
def test_integration_hours(
    object_type: ObjectType, difficulty: Difficulty, expected: tuple[float, float]
) -> None:
    assert estimate_requirements(_target(object_type, difficulty)).integration_hours == expected


def test_catalog_override() -> None:
    target = _target(ObjectType.DN, min_sky="SUBURBAN", integration_hours=[2, 5])
    req = estimate_requirements(target)
    assert req.min_sky == SkyLevel.SUBURBAN
    assert req.max_bortle == 7
    assert req.integration_hours == (2.0, 5.0)
    assert req.source == "catalog"


def test_partial_override_keeps_estimate_for_the_rest() -> None:
    req = estimate_requirements(_target(ObjectType.OCL, Difficulty.EASY, min_sky="DARK"))
    assert req.min_sky == SkyLevel.DARK
    assert req.integration_hours == (1.0, 4.5)
    assert req.source == "catalog"


@pytest.mark.parametrize(
    ("min_sky", "bortle", "expected"),
    [
        (SkyLevel.CITY, 9, True),
        (SkyLevel.SUBURBAN, 7, True),
        (SkyLevel.SUBURBAN, 8, False),
        (SkyLevel.RURAL, 4, True),
        (SkyLevel.RURAL, 5, False),
        (SkyLevel.DARK, 2, True),
        (SkyLevel.DARK, 3, False),
    ],
)
def test_sky_compatibility(min_sky: SkyLevel, bortle: int, expected: bool) -> None:
    assert is_sky_compatible(min_sky, bortle) is expected


def test_andromeda_is_reachable_from_suburban_sky() -> None:
    """Audit croisé I4 : M31 (noyau très brillant) se photographie en périurbain."""
    from astroplan.catalog.repository import get_default_catalog

    m31 = get_default_catalog().get("M31")
    assert m31 is not None
    assert estimate_requirements(m31).min_sky is SkyLevel.SUBURBAN
