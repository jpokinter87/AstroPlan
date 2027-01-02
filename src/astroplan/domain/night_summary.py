"""Synthèse lunaire de la nuit : catégorie, heures sans Lune, filtres et types conseillés."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

from astroplan.domain.filters import BROADBAND_FAINT_TYPES, CLUSTER_TYPES, NARROWBAND_TYPES
from astroplan.domain.models import MoonSummary, NightBounds, ObjectType

# Calibrage initial (spec 2026-11-29 §4.2). Sévérité s = illumination × part de nuit lunaire.
DARK_MAX_ILLUMINATION_PCT = 15.0
DARK_MIN_MOON_FREE_RATIO = 0.8
MOONLIT_MIN_ILLUMINATION_PCT = 60.0
MOONLIT_MAX_MOON_FREE_RATIO = 0.3
BROADBAND_IDEAL_MAX_SEVERITY = 0.15
BROADBAND_OK_MAX_SEVERITY = 0.4
NARROWBAND_IDEAL_MAX_SEVERITY = 0.4
OIII_IDEAL_MAX_SEVERITY = 0.15
OIII_OK_MAX_SEVERITY = 0.3
FAINT_TYPES_DISCOURAGED_MIN_SEVERITY = 0.4


class NightCategory(StrEnum):
    DARK = "DARK"
    PARTIAL = "PARTIAL"
    MOONLIT = "MOONLIT"


class FilterFamily(StrEnum):
    BROADBAND = "BROADBAND"
    DUAL_BAND = "DUAL_BAND"
    HA_SII = "HA_SII"
    OIII = "OIII"


class FilterVerdict(StrEnum):
    IDEAL = "IDEAL"
    OK = "OK"
    NOT_IDEAL = "NOT_IDEAL"


FAMILY_LABELS_FR = {
    FilterFamily.BROADBAND: "Large bande (L, RGB, UV/IR, anti-pollution)",
    FilterFamily.DUAL_BAND: "Bi-bande Ha/OIII",
    FilterFamily.HA_SII: "Ha / SII",
    FilterFamily.OIII: "OIII",
}

HEADLINES_FR = {
    NightCategory.DARK: "Nuit noire : idéale pour les galaxies et nébuleuses faibles",
    NightCategory.PARTIAL: (
        "Lune partielle : objets faibles pendant les heures sans Lune, bande étroite sinon"
    ),
    NightCategory.MOONLIT: "Nuit lunaire : privilégier la bande étroite et les amas",
}
PARTIAL_MOON_ALL_NIGHT_HEADLINE_FR = (
    "Lune partielle levée toute la nuit : privilégier la bande étroite et les amas"
)


class NightSegment(BaseModel):
    kind: Literal["twilight", "dark", "moon"]
    start_utc: datetime
    end_utc: datetime


class FamilyVerdict(BaseModel):
    family: FilterFamily
    label_fr: str
    verdict: FilterVerdict


class MixedMoonPhase(BaseModel):
    """Phase d'une nuit mixte (Lune levée vs sans Lune) avec conseils dédiés."""

    kind: Literal["dark", "moon"]
    start_utc: datetime
    end_utc: datetime
    duration_minutes: float
    label_fr: str
    recommended_filters_fr: str
    recommended_types_fr: str


class MixedMoonStrategy(BaseModel):
    """Stratégie en deux temps lorsque la nuit alterne heures lunaires et heures noires."""

    summary_fr: str
    phases: list[MixedMoonPhase] = Field(default_factory=list)


class NightSummary(BaseModel):
    category: NightCategory
    headline_fr: str
    illumination_pct: float
    dark_minutes: float
    moon_free_dark_minutes: float
    severity: float
    segments: list[NightSegment] = Field(default_factory=list)
    filter_verdicts: list[FamilyVerdict] = Field(default_factory=list)
    favored_types: list[ObjectType] = Field(default_factory=list)
    discouraged_types: list[ObjectType] = Field(default_factory=list)
    mixed_strategy: MixedMoonStrategy | None = None


def _band(sev: float, ideal_max: float, ok_max: float | None) -> FilterVerdict:
    if sev < ideal_max:
        return FilterVerdict.IDEAL
    if ok_max is None or sev < ok_max:
        return FilterVerdict.OK
    return FilterVerdict.NOT_IDEAL


def filter_verdicts_for(severity: float) -> list[FamilyVerdict]:
    """Verdict par famille de filtres pour une sévérité lunaire de nuit dans [0, 1]."""
    verdicts = {
        FilterFamily.BROADBAND: _band(
            severity, BROADBAND_IDEAL_MAX_SEVERITY, BROADBAND_OK_MAX_SEVERITY
        ),
        FilterFamily.DUAL_BAND: _band(severity, NARROWBAND_IDEAL_MAX_SEVERITY, None),
        FilterFamily.HA_SII: _band(severity, NARROWBAND_IDEAL_MAX_SEVERITY, None),
        FilterFamily.OIII: _band(severity, OIII_IDEAL_MAX_SEVERITY, OIII_OK_MAX_SEVERITY),
    }
    return [
        FamilyVerdict(family=f, label_fr=FAMILY_LABELS_FR[f], verdict=v)
        for f, v in verdicts.items()
    ]


def _moon_pieces(
    night_bounds: NightBounds, moon: MoonSummary
) -> list[tuple[datetime, datetime, bool]]:
    """Découpe la nuit noire en morceaux (début, fin, Lune levée), par interpolation linéaire."""
    ns, ne = night_bounds.night_start_utc, night_bounds.night_end_utc
    if ne <= ns:
        return []
    times, alts = moon.sample_times_utc, moon.sample_altitudes_deg
    if len(times) < 2:
        return [(ns, ne, moon.max_altitude_deg > 0.0)]

    raw: list[tuple[datetime, datetime, bool]] = []
    for t0, t1, a0, a1 in zip(times, times[1:], alts, alts[1:], strict=False):
        if (a0 > 0.0) == (a1 > 0.0):
            raw.append((t0, t1, a0 > 0.0))
        else:
            cross = t0 + (t1 - t0) * (a0 / (a0 - a1))
            raw.extend([(t0, cross, a0 > 0.0), (cross, t1, a1 > 0.0)])

    pieces: list[tuple[datetime, datetime, bool]] = []
    for start, end, up in raw:
        start, end = max(start, ns), min(end, ne)
        if end <= start:
            continue
        if pieces and pieces[-1][2] == up and pieces[-1][1] == start:
            pieces[-1] = (pieces[-1][0], end, up)
        else:
            pieces.append((start, end, up))
    return pieces


MIXED_MIN_ILLUMINATION_PCT = 25.0
MIXED_MIN_PHASE_MINUTES = 60.0


def _build_mixed_strategy(
    pieces: list[tuple[datetime, datetime, bool]],
    illumination_pct: float,
) -> MixedMoonStrategy | None:
    """Propose une stratégie en 2 phases si la nuit alterne ≥ 60 min avec Lune et ≥ 60 min sans."""
    if illumination_pct < MIXED_MIN_ILLUMINATION_PCT:
        return None
    phases: list[MixedMoonPhase] = []
    for s, e, up in pieces:
        dur = round((e - s).total_seconds() / 60.0, 1)
        if dur < MIXED_MIN_PHASE_MINUTES:
            continue
        if up:
            phases.append(
                MixedMoonPhase(
                    kind="moon",
                    start_utc=s,
                    end_utc=e,
                    duration_minutes=dur,
                    label_fr=f"Lune levée ({illumination_pct:.0f} %)",
                    recommended_filters_fr="Bande étroite (Ha / SII / Dual Ha-OIII)",
                    recommended_types_fr="Nébuleuses en émission, rémanents, amas",
                )
            )
        else:
            phases.append(
                MixedMoonPhase(
                    kind="dark",
                    start_utc=s,
                    end_utc=e,
                    duration_minutes=dur,
                    label_fr="Nuit noire sans Lune",
                    recommended_filters_fr="Large bande (L, RGB, UV/IR Cut) et OIII",
                    recommended_types_fr="Galaxies, nébuleuses par réflexion et obscures",
                )
            )
    kinds = {p.kind for p in phases}
    if kinds != {"dark", "moon"}:
        return None
    first = phases[0]
    if first.kind == "moon":
        summary = (
            "Nuit mixte : commencer en bande étroite / amas tant que la Lune est levée, "
            "puis basculer sur les galaxies et objets faibles après son coucher."
        )
    else:
        summary = (
            "Nuit mixte : profiter des premières heures sans Lune pour les galaxies et "
            "objets faibles, puis passer en bande étroite / amas après le lever de la Lune."
        )
    return MixedMoonStrategy(summary_fr=summary, phases=phases)


def summarize_night(night_bounds: NightBounds, moon: MoonSummary) -> NightSummary:
    """Synthèse de la nuit : catégorie lunaire, frise, verdicts de filtres et types conseillés."""
    pieces = _moon_pieces(night_bounds, moon)
    dark_minutes = max(0.0, night_bounds.duration_minutes)
    moon_free = sum((e - s).total_seconds() / 60.0 for s, e, up in pieces if not up)
    moon_free = min(round(moon_free, 1), dark_minutes)
    ratio = moon_free / dark_minutes if dark_minutes > 0.0 else 0.0
    illum = moon.illumination_pct
    severity = round((illum / 100.0) * (1.0 - ratio), 3)

    if illum < DARK_MAX_ILLUMINATION_PCT or ratio >= DARK_MIN_MOON_FREE_RATIO:
        category = NightCategory.DARK
    elif illum >= MOONLIT_MIN_ILLUMINATION_PCT and ratio < MOONLIT_MAX_MOON_FREE_RATIO:
        category = NightCategory.MOONLIT
    else:
        category = NightCategory.PARTIAL

    segments: list[NightSegment] = []
    if night_bounds.sunset_utc and night_bounds.sunset_utc < night_bounds.night_start_utc:
        segments.append(
            NightSegment(
                kind="twilight",
                start_utc=night_bounds.sunset_utc,
                end_utc=night_bounds.night_start_utc,
            )
        )
    segments.extend(
        NightSegment(kind="moon" if up else "dark", start_utc=s, end_utc=e) for s, e, up in pieces
    )
    if night_bounds.sunrise_utc and night_bounds.sunrise_utc > night_bounds.night_end_utc:
        tail = NightSegment(
            kind="twilight", start_utc=night_bounds.night_end_utc, end_utc=night_bounds.sunrise_utc
        )
        if segments and segments[-1].kind == "twilight" and segments[-1].end_utc == tail.start_utc:
            segments[-1] = segments[-1].model_copy(update={"end_utc": tail.end_utc})
        else:
            segments.append(tail)

    favored = sorted(CLUSTER_TYPES | NARROWBAND_TYPES)
    discouraged: list[ObjectType] = []
    if severity >= FAINT_TYPES_DISCOURAGED_MIN_SEVERITY:
        discouraged = sorted(BROADBAND_FAINT_TYPES)
    else:
        # Nébuleuses mixtes : la partie réflexion demande un ciel sans Lune forte
        favored = sorted(set(favored) | BROADBAND_FAINT_TYPES | {ObjectType.MIX})

    if dark_minutes <= 0.0:
        headline = "Aucune nuit noire à cette date (le Soleil ne descend pas assez bas)"
    elif category is NightCategory.PARTIAL and moon_free <= 0.0:
        headline = PARTIAL_MOON_ALL_NIGHT_HEADLINE_FR
    else:
        headline = HEADLINES_FR[category]
    mixed = _build_mixed_strategy(pieces, illum) if category is NightCategory.PARTIAL else None
    return NightSummary(
        category=category,
        headline_fr=headline,
        illumination_pct=illum,
        dark_minutes=dark_minutes,
        moon_free_dark_minutes=moon_free,
        severity=severity,
        segments=segments,
        filter_verdicts=filter_verdicts_for(severity),
        favored_types=favored,
        discouraged_types=discouraged,
        mixed_strategy=mixed,
    )
