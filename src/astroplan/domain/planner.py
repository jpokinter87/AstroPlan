"""Scoring multi-critères et planificateur optimal de nuit (1 à 4 objets)."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from pydantic import AwareDatetime, BaseModel, Field

from astroplan.domain.astronomy import (
    compute_moon_ephemeris,
    compute_night_bounds,
    compute_targets_visibility,
)
from astroplan.domain.exposure import NARROWBAND_FILTERS, advise_exposure
from astroplan.domain.filters import (
    BROADBAND_FAINT_TYPES,
    NARROWBAND_TYPES,
    compute_moon_severity,
    recommend_filters,
)
from astroplan.domain.models import (
    ExposureAdvice,
    FramingAnalysis,
    FramingStatus,
    MoonSummary,
    NightBounds,
    NightPlan,
    ObjectType,
    OpticsSummary,
    PlannedSlot,
    ProjectStatus,
    Rig,
    RigCategory,
    ScoreBreakdown,
    Site,
    Target,
    TargetVisibility,
    TwilightMode,
)
from astroplan.domain.optics import analyze_framing, compute_optics

# Poids de l'éloignement de la Lune (180° = tous les points) quand `far_from_moon` est demandé :
# 10° de plus valent ~5,5 points, de quoi l'emporter sur les autres critères sans les ignorer.
FAR_FROM_MOON_WEIGHT = 100.0
# Poids de la part du temps de pose conseillé tenue dans le créneau, quand `fit_exposure` est
# demandé. La part plafonne à 100 % : l'optimiseur donne alors le reste de la nuit aux autres.
FIT_EXPOSURE_WEIGHT = 40.0


class PlanRequest(BaseModel):
    site: Site
    rig: Rig
    night_date: date
    target_count: int = Field(default=1, ge=1, le=4)
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL
    min_slot_minutes: int = Field(default=90, ge=30, le=600)
    transition_minutes: int = Field(default=5, ge=0, le=60)
    allow_mosaics: bool = True
    pinned_target_ids: list[str] = Field(default_factory=list)
    excluded_target_ids: list[str] = Field(default_factory=list)
    object_types: list[ObjectType] | None = None
    # Abréviations IAU (« Cep », « Cas ») ; vide = tout le ciel
    constellations: list[str] | None = None
    # Privilégier les cibles les plus éloignées de la Lune (Pleine Lune)
    far_from_moon: bool = False
    # Privilégier les cibles dont le temps de pose conseillé tient dans leur créneau
    fit_exposure: bool = False
    # Stratégie mixte sur nuit à Lune partielle : large bande sans Lune, bande étroite sous Lune
    mixed_moon_strategy: bool = False
    exclude_completed: bool = False
    meridian_flip_margin_min: int = Field(default=10, ge=0, le=30)
    # Fenêtre optionnelle (ex. fenêtre dégagée météo) à laquelle restreindre la planification
    window_start_utc: datetime | None = None
    window_end_utc: datetime | None = None
    # Angle du capteur mémorisé par cible (rigs rotatifs) ; cible absente = choix automatique
    camera_pa_by_target: dict[str, float] = Field(default_factory=dict)
    # Centre de cadrage décentré mémorisé par cible (AD, Déc J2000) ; absent = centré sur la cible
    framing_center_by_target: dict[str, tuple[float, float]] = Field(default_factory=dict)
    # Minutes déjà consignées par cible et par filtre (guidage de répartition)
    logged_minutes_by_filter: dict[str, dict[str, float]] = Field(default_factory=dict)


class CustomSlotSpec(BaseModel):
    target_id: str
    start_utc: AwareDatetime
    end_utc: AwareDatetime
    camera_pa_deg: float | None = Field(default=None, ge=0.0, lt=180.0, allow_inf_nan=False)
    center_ra_deg: float | None = Field(default=None, ge=0.0, lt=360.0, allow_inf_nan=False)
    center_dec_deg: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)


class PlanResponse(BaseModel):
    night_bounds: NightBounds
    moon: MoonSummary
    optics: OpticsSummary
    plans: list[NightPlan]
    candidate_count: int
    warnings_fr: list[str] = Field(default_factory=list)


def _score_framing(framing: FramingAnalysis, slot_minutes: float) -> float:
    if framing.status == FramingStatus.OPTIMAL:
        return 100.0
    if framing.status == FramingStatus.TIGHT:
        return 82.0
    if framing.status == FramingStatus.MOSAIC_REQUIRED:
        base = max(38.0, 86.0 - 10.0 * (framing.total_panels - 1))
        per_panel = slot_minutes / max(1, framing.total_panels)
        if per_panel < 30.0:
            base *= 0.65
        elif per_panel < 45.0:
            base *= 0.85
        return round(base, 1)
    if framing.status == FramingStatus.TOO_SMALL:
        return 25.0
    return 15.0  # MOSAIC_TOO_LARGE


def _score_conditions(
    target: Target,
    rig: Rig,
    site: Site,
    moon: MoonSummary,
    vis: TargetVisibility,
) -> float:
    severity = compute_moon_severity(
        moon.illumination_pct,
        vis.min_moon_separation_deg,
        vis.moon_up_during_visibility,
    )
    has_nb = bool(set(rig.owned_filters) & NARROWBAND_FILTERS)
    bortle_pen = max(0.0, (site.bortle_class - 4) * 5.0)

    if target.object_type in NARROWBAND_TYPES:
        moon_pen = severity * (18.0 if has_nb else 42.0)
        pl_pen = bortle_pen * (0.25 if has_nb else 0.7)
    elif target.object_type in BROADBAND_FAINT_TYPES:
        moon_pen = severity * 82.0
        pl_pen = bortle_pen * 1.15
    elif target.object_type == ObjectType.MIX:
        moon_pen = severity * (48.0 if has_nb else 65.0)
        pl_pen = bortle_pen * 0.8
    else:  # Amas
        moon_pen = severity * 35.0
        pl_pen = bortle_pen * 0.5

    return round(max(5.0, min(100.0, 100.0 - moon_pen - pl_pen)), 1)


def _score_interest(target: Target) -> float:
    if target.curated_rank is not None:
        if target.curated_rank <= 15:
            return 100.0
        if target.curated_rank <= 40:
            return 90.0
        if target.curated_rank <= 100:
            return 78.0
        return 70.0
    if target.magnitude is not None:
        return round(max(35.0, min(75.0, 90.0 - target.magnitude * 4.0)), 1)
    return 50.0


def _score_journal(status: ProjectStatus | None) -> float:
    if status == ProjectStatus.IN_PROGRESS:
        return 100.0
    if status == ProjectStatus.COMPLETED:
        return 10.0
    return 50.0


def score_target_slot(
    target: Target,
    rig: Rig,
    site: Site,
    moon: MoonSummary,
    vis: TargetVisibility,
    framing: FramingAnalysis,
    slot_minutes: float,
    mean_altitude_deg: float,
    max_altitude_deg: float,
    target_count: int,
    project_status: ProjectStatus | None = None,
) -> ScoreBreakdown:
    """Calcule le score composite transparent (0..100) d'une cible sur un créneau donné."""
    ideal_minutes = {1: 240.0, 2: 180.0, 3: 130.0, 4: 100.0}.get(target_count, 180.0)
    dur_score = min(100.0, (slot_minutes / ideal_minutes) * 100.0)
    alt_score = max(0.0, min(100.0, ((mean_altitude_deg - 15.0) / 50.0) * 80.0 + 20.0))
    if max_altitude_deg < 30.0:
        alt_score *= 0.75
    vis_score = round(0.6 * dur_score + 0.4 * alt_score, 1)

    frame_score = _score_framing(framing, slot_minutes)
    cond_score = _score_conditions(target, rig, site, moon, vis)
    interest_score = _score_interest(target)
    journal_score = _score_journal(project_status)

    total = round(
        0.35 * vis_score
        + 0.25 * frame_score
        + 0.20 * cond_score
        + 0.15 * interest_score
        + 0.05 * journal_score,
        1,
    )
    return ScoreBreakdown(
        total=total,
        visibility=vis_score,
        framing=frame_score,
        conditions=cond_score,
        interest=interest_score,
        journal=journal_score,
    )


@dataclass
class _CandidateData:
    target: Target
    vis: TargetVisibility
    framing: FramingAnalysis
    # framing + conditions + interest + journal (indépendant des bornes), + éloignement de la
    # Lune si demandé : ce bonus oriente le choix, il n'entre pas dans la note affichée
    static_score: float
    intervals_min: list[tuple[float, float]]  # intervalles [start_min, end_min] depuis night_start
    alt_samples: list[float]  # altitudes échantillonnées
    step_minutes: float
    project_status: ProjectStatus | None
    logged_hours: float
    exposure: ExposureAdvice
    # 0 si le critère n'est pas demandé ; comme `static_score`, hors de la note affichée
    fit_weight: float = 0.0
    # Stratégie mixte Lune / sans-Lune : sommes préfixes des échantillons où la Lune est levée
    moon_up_prefix: list[int] | None = None
    moon_prefix_step_min: float = 5.0

    def fit_bonus(self, slot_minutes: float) -> float:
        needed = self.exposure.remaining_hours * 60.0
        return self.fit_weight * min(1.0, slot_minutes / needed) if needed > 0.0 else 0.0

    def mixed_moon_bonus(self, s_min: float, e_min: float) -> float:
        """Oriente large bande sur les heures sans Lune et bande étroite/amas sous la Lune."""
        if not self.moon_up_prefix or len(self.moon_up_prefix) < 2:
            return 0.0
        n = len(self.moon_up_prefix) - 1
        i0 = max(0, min(n - 1, round(s_min / self.moon_prefix_step_min)))
        i1 = max(i0 + 1, min(n, round(e_min / self.moon_prefix_step_min) + 1))
        moon_frac = (self.moon_up_prefix[i1] - self.moon_up_prefix[i0]) / (i1 - i0)
        if self.target.object_type in BROADBAND_FAINT_TYPES or self.target.object_type == (
            ObjectType.MIX
        ):
            return 28.0 * (1.0 - moon_frac) - 22.0 * moon_frac
        return 20.0 * moon_frac


def _build_moon_up_prefix(
    night_bounds: NightBounds, moon: MoonSummary, step_minutes: float = 5.0
) -> tuple[list[int] | None, float]:
    """Sommes préfixes de présence lunaire si la nuit alterne phases avec et sans Lune."""
    if (
        moon.illumination_pct < 25.0
        or len(moon.sample_times_utc) < 2
        or night_bounds.duration_minutes <= 0.0
    ):
        return None, step_minutes
    n_samples = max(2, int(round(night_bounds.duration_minutes / step_minutes)) + 1)
    real_step = night_bounds.duration_minutes / (n_samples - 1)
    m_times = [t.timestamp() for t in moon.sample_times_utc]
    m_alts = moon.sample_altitudes_deg
    t0 = night_bounds.night_start_utc.timestamp()

    prefix = [0]
    up_count = 0
    j = 0
    last_idx = len(m_times) - 1
    for k in range(n_samples):
        ts = t0 + k * real_step * 60.0
        while j < last_idx - 1 and m_times[j + 1] < ts:
            j += 1
        t_a, t_b = m_times[j], m_times[j + 1]
        if ts <= t_a:
            alt = m_alts[j]
        elif ts >= t_b or t_b <= t_a:
            alt = m_alts[j + 1]
        else:
            frac = (ts - t_a) / (t_b - t_a)
            alt = m_alts[j] + frac * (m_alts[j + 1] - m_alts[j])
        is_up = 1 if alt > 0.0 else 0
        up_count += is_up
        prefix.append(prefix[-1] + is_up)

    # N'activer le guidage mixte que s'il y a au moins 60 min avec Lune ET 60 min sans Lune
    up_minutes = up_count * real_step
    dark_minutes = (n_samples - up_count) * real_step
    if up_minutes < 60.0 or dark_minutes < 60.0:
        return None, real_step
    return prefix, real_step


def _slot_moon_up(
    moon: MoonSummary, start_utc: datetime, end_utc: datetime, fallback: bool
) -> bool:
    """Vrai si la Lune passe au-dessus de 0° pendant le créneau `[start_utc, end_utc]`."""
    if len(moon.sample_times_utc) < 2:
        return fallback
    t_s = start_utc.timestamp()
    t_e = end_utc.timestamp()
    m_times = [t.timestamp() for t in moon.sample_times_utc]
    m_alts = moon.sample_altitudes_deg
    # Vérifie les échantillons intérieurs + bornes interpolées
    for ts, alt in zip(m_times, m_alts, strict=False):
        if t_s <= ts <= t_e and alt > 0.0:
            return True
    for probe in (t_s, (t_s + t_e) / 2.0, t_e):
        if probe <= m_times[0]:
            if m_alts[0] > 0.0:
                return True
        elif probe >= m_times[-1]:
            if m_alts[-1] > 0.0:
                return True
        else:
            for idx in range(len(m_times) - 1):
                if m_times[idx] <= probe <= m_times[idx + 1]:
                    span = m_times[idx + 1] - m_times[idx]
                    frac = (probe - m_times[idx]) / span if span > 0 else 0.0
                    if m_alts[idx] + frac * (m_alts[idx + 1] - m_alts[idx]) > 0.0:
                        return True
                    break
    return False


def _sample_step_minutes(duration_minutes: float, sample_count: int) -> float:
    """Calcule le pas réel (min) entre échantillons linspace de `compute_targets_visibility`."""
    if sample_count <= 1 or duration_minutes <= 0.0:
        return 5.0
    return duration_minutes / (sample_count - 1)


def _best_subinterval(
    cand: _CandidateData,
    win_start_min: float,
    win_end_min: float,
    min_slot_min: float,
) -> tuple[float, float, float, float] | None:
    """Meilleur créneau visible (s_min, e_min, mean_alt, max_alt) dans [win_start, win_end]."""
    best: tuple[float, float, float, float] | None = None
    best_dur = 0.0
    for iv_s, iv_e in cand.intervals_min:
        s = max(iv_s, win_start_min)
        e = min(iv_e, win_end_min)
        dur = e - s
        if dur >= min_slot_min - 1e-6 and dur > best_dur:
            i0 = max(0, round(s / cand.step_minutes))
            i1 = min(len(cand.alt_samples), max(i0 + 1, round(e / cand.step_minutes) + 1))
            seg = cand.alt_samples[i0:i1]
            mean_alt = sum(seg) / len(seg) if seg else cand.vis.max_altitude_deg
            max_alt = max(seg) if seg else cand.vis.max_altitude_deg
            best = (s, e, mean_alt, max_alt)
            best_dur = dur
    return best


def _eval_cand_on_window(
    cand: _CandidateData,
    win_start_min: float,
    win_end_min: float,
    min_slot_min: float,
    target_count: int,
) -> tuple[float, float, float, float, float] | None:
    """Retourne (score_total, s_min, e_min, mean_alt, max_alt) ou None si non plaçable."""
    sub = _best_subinterval(cand, win_start_min, win_end_min, min_slot_min)
    if sub is None:
        return None
    s, e, mean_alt, max_alt = sub
    dur = e - s
    ideal_minutes = {1: 240.0, 2: 180.0, 3: 130.0, 4: 100.0}.get(target_count, 180.0)
    dur_score = min(100.0, (dur / ideal_minutes) * 100.0)
    alt_score = max(0.0, min(100.0, ((mean_alt - 15.0) / 50.0) * 80.0 + 20.0))
    if max_alt < 30.0:
        alt_score *= 0.75
    vis_score = 0.6 * dur_score + 0.4 * alt_score

    # Ajuste léger si mosaïque trop courte par panneau
    frame_adj = 0.0
    if cand.framing.status == FramingStatus.MOSAIC_REQUIRED:
        per_panel = dur / max(1, cand.framing.total_panels)
        if per_panel < 30.0:
            frame_adj = -7.0
        elif per_panel < 45.0:
            frame_adj = -3.0

    total = (
        0.35 * vis_score
        + cand.static_score
        + frame_adj
        + cand.fit_bonus(dur)
        + cand.mixed_moon_bonus(s, e)
    )
    return (total, s, e, mean_alt, max_alt)


def _build_planned_slot(
    cand: _CandidateData,
    s_min: float,
    e_min: float,
    mean_alt: float,
    max_alt: float,
    request: PlanRequest,
    night_bounds: NightBounds,
    moon: MoonSummary,
    custom_pa_deg: float | None = None,
) -> PlannedSlot:
    start_utc = night_bounds.night_start_utc + timedelta(minutes=s_min)
    end_utc = night_bounds.night_start_utc + timedelta(minutes=e_min)
    dur = round(e_min - s_min, 1)

    center = request.framing_center_by_target.get(cand.target.id)
    framing = analyze_framing(
        cand.target,
        request.rig,
        slot_minutes=dur,
        custom_pa_deg=custom_pa_deg,
        center_ra_deg=center[0] if center else None,
        center_dec_deg=center[1] if center else None,
    )
    slot_moon_up = _slot_moon_up(moon, start_utc, end_utc, cand.vis.moon_up_during_visibility)
    filters = recommend_filters(
        target_type=cand.target.object_type,
        sensor_type=request.rig.sensor_type,
        bortle_class=request.site.bortle_class,
        moon_illumination_pct=moon.illumination_pct,
        moon_separation_deg=cand.vis.min_moon_separation_deg,
        moon_up=slot_moon_up,
        owned_filters=request.rig.owned_filters,
        slot_minutes=dur,
        logged_minutes_by_filter=request.logged_minutes_by_filter.get(cand.target.id),
    )
    score = score_target_slot(
        target=cand.target,
        rig=request.rig,
        site=request.site,
        moon=moon,
        vis=cand.vis,
        framing=framing,
        slot_minutes=dur,
        mean_altitude_deg=mean_alt,
        max_altitude_deg=max_alt,
        target_count=request.target_count,
        project_status=cand.project_status,
    )

    transit = cand.vis.transit_utc
    requires_meridian_flip = request.rig.category != RigCategory.SMART_TELESCOPE
    meridian_in_slot = (
        requires_meridian_flip and transit is not None and start_utc < transit < end_utc
    )
    warnings: list[str] = []
    if meridian_in_slot and transit is not None:
        warnings.append(
            f"Passage au méridien pendant le créneau "
            f"(prévoir ~{request.meridian_flip_margin_min} min de retournement)."
        )
    if filters.moon_warning:
        warnings.append(filters.moon_warning)
    if framing.status in (FramingStatus.MOSAIC_TOO_LARGE, FramingStatus.TOO_SMALL):
        warnings.append(framing.note_fr)
    elif (
        framing.status == FramingStatus.MOSAIC_REQUIRED
        and framing.minutes_per_panel is not None
        and framing.minutes_per_panel < 30.0
    ):
        warnings.append(
            f"Temps par panneau court ({framing.minutes_per_panel:.0f} min/panneau) : "
            "envisager de répartir la mosaïque sur plusieurs nuits."
        )

    return PlannedSlot(
        target=cand.target,
        start_utc=start_utc,
        end_utc=end_utc,
        duration_minutes=dur,
        max_altitude_deg=round(max_alt, 1),
        mean_altitude_deg=round(mean_alt, 1),
        transit_utc=transit,
        meridian_flip_in_slot=meridian_in_slot,
        min_moon_separation_deg=cand.vis.min_moon_separation_deg,
        framing=framing,
        filters=filters,
        score=score,
        warnings_fr=warnings,
        project_status=cand.project_status,
        logged_hours=round(cand.logged_hours, 2),
        exposure=cand.exposure,
    )


def _select_diverse_pool(
    candidates: list[_CandidateData],
    night_dur: float,
    pinned_ids: set[str],
    max_pool: int = 40,
) -> list[_CandidateData]:
    """Sélectionne un pool diversifié sur toute la nuit (+ épinglées) pour l'optimiseur."""
    if len(candidates) <= max_pool:
        return candidates

    selected: dict[str, _CandidateData] = {}
    for c in candidates:
        if c.target.id in pinned_ids:
            selected[c.target.id] = c

    # 4 tranches de la nuit pour garantir de bons candidats du début à la fin (1 à 4 cibles)
    quarter = night_dur / 4.0
    slices = [(k * quarter, (k + 1) * quarter) for k in range(4)]
    per_slice = max(8, max_pool // 4)
    for w_s, w_e in slices:
        scored: list[tuple[float, _CandidateData]] = []
        for c in candidates:
            ev = _eval_cand_on_window(c, w_s, w_e, 30.0, 4)
            if ev is not None:
                scored.append((ev[0], c))
        scored.sort(key=lambda x: x[0], reverse=True)
        for _, c in scored[:per_slice]:
            selected[c.target.id] = c

    # Compléter avec les meilleurs globaux sur la nuit entière
    if len(selected) < max_pool:
        by_global = sorted(
            candidates,
            key=lambda c: (
                c.static_score
                + min(35.0, c.vis.total_visible_minutes / 8.0)
                + c.fit_bonus(c.vis.total_visible_minutes)
            ),
            reverse=True,
        )
        for c in by_global:
            selected[c.target.id] = c
            if len(selected) >= max_pool:
                break

    return list(selected.values())


def _optimize_schedule(
    pool: list[_CandidateData],
    night_dur: float,
    target_count: int,
    min_slot_min: float,
    transition_min: float,
    pinned_ids: set[str],
    excluded_ids: set[str],
) -> list[tuple[_CandidateData, float, float, float, float]] | None:
    """Recherche heuristique (grille ≤ 15 min + top-K par fenêtre) pour 1 à 4 cibles sur la nuit."""
    active = [c for c in pool if c.target.id not in excluded_ids]
    if len(active) < target_count:
        return None
    if not pinned_ids.issubset({c.target.id for c in active}):
        return None

    # Mode 1 objet
    if target_count == 1:
        best_1: tuple[float, _CandidateData, float, float, float, float] | None = None
        for c in active:
            if pinned_ids and c.target.id not in pinned_ids:
                continue
            ev = _eval_cand_on_window(c, 0.0, night_dur, min_slot_min, 1)
            if ev is not None and (best_1 is None or ev[0] > best_1[0]):
                best_1 = (ev[0], c, ev[1], ev[2], ev[3], ev[4])
        if best_1 is None:
            return None
        return [(best_1[1], best_1[2], best_1[3], best_1[4], best_1[5])]

    # Discrétisation en pas d'au plus 15 minutes, choisi pour que (créneau + transition) en
    # soit un multiple : des créneaux minimaux accolés tombent alors exactement sur la grille
    # (sinon 4 x 45 min + 3 x 5 min = 195 min exigeaient 215 min de nuit, audit R1).
    period = min_slot_min + transition_min
    tick = period / math.ceil(period / 15.0)
    ticks: list[float] = []
    n = 0
    while min_slot_min + n * tick <= night_dur - min_slot_min + 1e-6:
        ticks.append(min_slot_min + n * tick)
        n += 1
    if not ticks:
        return None

    # Mode 2 objets : exactement 1 point de coupure `cut`
    if target_count == 2:
        best_2_obj = -1.0
        best_2_res: list[tuple[_CandidateData, float, float, float, float]] | None = None

        for cut in ticks:
            if cut + transition_min + min_slot_min > night_dur + 1e-6:
                continue
            first_cands: list[tuple[float, _CandidateData, float, float, float, float]] = []
            second_cands: list[tuple[float, _CandidateData, float, float, float, float]] = []
            for c in active:
                ev1 = _eval_cand_on_window(c, 0.0, cut, min_slot_min, 2)
                if ev1 is not None:
                    first_cands.append((ev1[0], c, ev1[1], ev1[2], ev1[3], ev1[4]))
                ev2 = _eval_cand_on_window(c, cut + transition_min, night_dur, min_slot_min, 2)
                if ev2 is not None:
                    second_cands.append((ev2[0], c, ev2[1], ev2[2], ev2[3], ev2[4]))
            if not first_cands or not second_cands:
                continue

            # Garder top 4 + toutes les cibles épinglées dans chaque moitié
            first_cands.sort(key=lambda x: x[0], reverse=True)
            second_cands.sort(key=lambda x: x[0], reverse=True)
            top1 = first_cands[:4] + [x for x in first_cands[4:] if x[1].target.id in pinned_ids]
            top2 = second_cands[:4] + [x for x in second_cands[4:] if x[1].target.id in pinned_ids]

            for a in top1:
                for b in top2:
                    if a[1].target.id == b[1].target.id:
                        continue
                    ids = {a[1].target.id, b[1].target.id}
                    if not pinned_ids.issubset(ids):
                        continue
                    coverage = ((a[3] - a[2]) + (b[3] - b[2])) / max(1.0, night_dur)
                    obj = (a[0] + b[0]) / 2.0 + 12.0 * coverage
                    if obj > best_2_obj:
                        best_2_obj = obj
                        best_2_res = [
                            (a[1], a[2], a[3], a[4], a[5]),
                            (b[1], b[2], b[3], b[4], b[5]),
                        ]
        return best_2_res

    # Mode 3 objets : 2 points de coupure (cut1, cut2) avec pré-calcul O(T*N + T^2*N)
    if target_count == 3:
        first_by_cut: dict[
            float, list[tuple[float, _CandidateData, float, float, float, float]]
        ] = {}
        last_by_cut: dict[
            float, list[tuple[float, _CandidateData, float, float, float, float]]
        ] = {}

        for cut in ticks:
            f_list: list[tuple[float, _CandidateData, float, float, float, float]] = []
            l_list: list[tuple[float, _CandidateData, float, float, float, float]] = []
            for c in active:
                ev_f = _eval_cand_on_window(c, 0.0, cut, min_slot_min, 3)
                if ev_f is not None:
                    f_list.append((ev_f[0], c, ev_f[1], ev_f[2], ev_f[3], ev_f[4]))
                if cut + transition_min + min_slot_min <= night_dur + 1e-6:
                    ev_l = _eval_cand_on_window(c, cut + transition_min, night_dur, min_slot_min, 3)
                    if ev_l is not None:
                        l_list.append((ev_l[0], c, ev_l[1], ev_l[2], ev_l[3], ev_l[4]))
            f_list.sort(key=lambda x: x[0], reverse=True)
            l_list.sort(key=lambda x: x[0], reverse=True)
            first_by_cut[cut] = f_list[:3] + [x for x in f_list[3:] if x[1].target.id in pinned_ids]
            last_by_cut[cut] = l_list[:3] + [x for x in l_list[3:] if x[1].target.id in pinned_ids]

        best_3_obj = -1.0
        best_3_res: list[tuple[_CandidateData, float, float, float, float]] | None = None

        for i, cut1 in enumerate(ticks):
            first_opts = first_by_cut.get(cut1)
            if not first_opts:
                continue
            for cut2 in ticks[i + 1 :]:
                if cut2 - (cut1 + transition_min) < min_slot_min - 1e-6:
                    continue
                last_opts = last_by_cut.get(cut2)
                if not last_opts:
                    continue

                mid_list: list[tuple[float, _CandidateData, float, float, float, float]] = []
                for c in active:
                    ev_m = _eval_cand_on_window(c, cut1 + transition_min, cut2, min_slot_min, 3)
                    if ev_m is not None:
                        mid_list.append((ev_m[0], c, ev_m[1], ev_m[2], ev_m[3], ev_m[4]))
                if not mid_list:
                    continue
                mid_list.sort(key=lambda x: x[0], reverse=True)
                mid_opts = mid_list[:3] + [x for x in mid_list[3:] if x[1].target.id in pinned_ids]

                for a in first_opts:
                    for b in mid_opts:
                        if b[1].target.id == a[1].target.id:
                            continue
                        for d in last_opts:
                            if d[1].target.id in (a[1].target.id, b[1].target.id):
                                continue
                            ids = {a[1].target.id, b[1].target.id, d[1].target.id}
                            if not pinned_ids.issubset(ids):
                                continue
                            used = (a[3] - a[2]) + (b[3] - b[2]) + (d[3] - d[2])
                            coverage = used / max(1.0, night_dur)
                            obj = (a[0] + b[0] + d[0]) / 3.0 + 12.0 * coverage
                            if obj > best_3_obj:
                                best_3_obj = obj
                                best_3_res = [
                                    (a[1], a[2], a[3], a[4], a[5]),
                                    (b[1], b[2], b[3], b[4], b[5]),
                                    (d[1], d[2], d[3], d[4], d[5]),
                                ]

        return best_3_res

    # Mode 4 objets : meet-in-the-middle exact autour du point de coupure médian `cut2`
    # L'objectif (somme scores/4 + 12*couverture) est strictement additif entre paires G et D.
    pinned_list = sorted(pinned_ids)
    pin_bit = {tid: (1 << idx) for idx, tid in enumerate(pinned_list)}
    full_pin_mask = (1 << len(pinned_list)) - 1
    inv_night = 12.0 / max(1.0, night_dur)

    EvalRec = tuple[float, _CandidateData, float, float, float, float]
    PairRec = tuple[float, EvalRec, EvalRec]

    # k = 4 : chaque créneau doit éviter les 3 autres cibles du plan (principe des tiroirs).
    def _top_on_window(w_start: float, w_end: float, k: int = 4) -> list[EvalRec]:
        out: list[EvalRec] = []
        for c in active:
            ev = _eval_cand_on_window(c, w_start, w_end, min_slot_min, 4)
            if ev is not None:
                out.append((ev[0], c, ev[1], ev[2], ev[3], ev[4]))
        if not out:
            return []
        out.sort(key=lambda x: x[0], reverse=True)
        return out[:k] + [x for x in out[k:] if x[1].target.id in pinned_ids]

    first4_by_cut: dict[float, list[EvalRec]] = {}
    last4_by_cut: dict[float, list[EvalRec]] = {}
    for cut in ticks:
        first4_by_cut[cut] = _top_on_window(0.0, cut)
        if cut + transition_min + min_slot_min <= night_dur + 1e-6:
            last4_by_cut[cut] = _top_on_window(cut + transition_min, night_dur)

    mid4_by_pair: dict[tuple[float, float], list[EvalRec]] = {}
    for i, c1 in enumerate(ticks):
        for c2 in ticks[i + 1 :]:
            if c2 - (c1 + transition_min) >= min_slot_min - 1e-6:
                mid4_by_pair[(c1, c2)] = _top_on_window(c1 + transition_min, c2)

    def _pair_score(x: EvalRec, y: EvalRec) -> float:
        return (x[0] + y[0]) / 4.0 + inv_night * ((x[3] - x[2]) + (y[3] - y[2]))

    def _pick_pairs(
        lst: list[PairRec],
        excluded: frozenset[str],
        depth: int,
        kept: dict[tuple[str, str], PairRec],
    ) -> None:
        for item in lst:
            ids = (item[1][1].target.id, item[2][1].target.id)
            if excluded.isdisjoint(ids):
                kept.setdefault(ids, item)
                if depth < 2:
                    for tid in ids:
                        _pick_pairs(lst, excluded | {tid}, depth + 1, kept)
                return

    def _keep_top_pairs(pairs_by_mask: dict[int, list[PairRec]]) -> None:
        """Garde, par masque, les paires utiles quelle que soit la paire d'en face.

        La paire d'en face exclut 2 cibles : on garde la meilleure paire, puis récursivement
        (profondeur 2) la meilleure qui évite chacune de ses cibles. Pour toute exclusion de
        2 cibles, la meilleure paire compatible est ainsi conservée (au plus 7 paires).
        """
        for mask, lst in list(pairs_by_mask.items()):
            lst.sort(key=lambda p: p[0], reverse=True)
            kept: dict[tuple[str, str], PairRec] = {}
            _pick_pairs(lst, frozenset(), 0, kept)
            pairs_by_mask[mask] = sorted(kept.values(), key=lambda p: p[0], reverse=True)

    best_4_obj = -1.0
    best_4_res: list[tuple[_CandidateData, float, float, float, float]] | None = None

    for j, cut2 in enumerate(ticks):
        # Construire les meilleures paires gauche (A, B) dans [0, cut2] par masque d'épinglées
        left_by_mask: dict[int, list[PairRec]] = {}
        for cut1 in ticks[:j]:
            f_opts = first4_by_cut.get(cut1)
            m_opts = mid4_by_pair.get((cut1, cut2))
            if not f_opts or not m_opts:
                continue
            for a in f_opts:
                a_id = a[1].target.id
                a_bit = pin_bit.get(a_id, 0)
                for b in m_opts:
                    b_id = b[1].target.id
                    if b_id == a_id:
                        continue
                    mask = a_bit | pin_bit.get(b_id, 0)
                    left_by_mask.setdefault(mask, []).append((_pair_score(a, b), a, b))
        if not left_by_mask:
            continue
        _keep_top_pairs(left_by_mask)

        # Construire les meilleures paires droite (C, D) dans [cut2 + tr, night_dur]
        right_by_mask: dict[int, list[PairRec]] = {}
        for cut3 in ticks[j + 1 :]:
            m_opts = mid4_by_pair.get((cut2, cut3))
            l_opts = last4_by_cut.get(cut3)
            if not m_opts or not l_opts:
                continue
            for c_rec in m_opts:
                c_id = c_rec[1].target.id
                c_bit = pin_bit.get(c_id, 0)
                for d_rec in l_opts:
                    d_id = d_rec[1].target.id
                    if d_id == c_id:
                        continue
                    mask = c_bit | pin_bit.get(d_id, 0)
                    right_by_mask.setdefault(mask, []).append(
                        (_pair_score(c_rec, d_rec), c_rec, d_rec)
                    )
        if not right_by_mask:
            continue
        _keep_top_pairs(right_by_mask)

        # Combiner gauche + droite en couvrant toutes les cibles épinglées sans doublon
        for mask_l, l_pairs in left_by_mask.items():
            for mask_r, r_pairs in right_by_mask.items():
                if (mask_l | mask_r) != full_pin_mask:
                    continue
                if l_pairs[0][0] + r_pairs[0][0] <= best_4_obj:
                    continue
                for val_l, a, b in l_pairs:
                    a_id = a[1].target.id
                    b_id = b[1].target.id
                    for val_r, c_rec, d_rec in r_pairs:
                        obj = val_l + val_r
                        if obj <= best_4_obj:
                            break
                        c_id = c_rec[1].target.id
                        d_id = d_rec[1].target.id
                        if c_id in (a_id, b_id) or d_id in (a_id, b_id):
                            continue
                        best_4_obj = obj
                        best_4_res = [
                            (a[1], a[2], a[3], a[4], a[5]),
                            (b[1], b[2], b[3], b[4], b[5]),
                            (c_rec[1], c_rec[2], c_rec[3], c_rec[4], c_rec[5]),
                            (d_rec[1], d_rec[2], d_rec[3], d_rec[4], d_rec[5]),
                        ]

    return best_4_res


def _build_candidates(
    request: PlanRequest,
    targets: Sequence[Target],
    night_bounds: NightBounds,
    moon: MoonSummary,
    project_statuses: dict[str, tuple[ProjectStatus, float]],
) -> tuple[list[_CandidateData], list[str]]:
    warnings: list[str] = []
    pinned_set = set(request.pinned_target_ids)
    excluded_set = set(request.excluded_target_ids)
    type_filter = set(request.object_types) if request.object_types else None
    const_filter = set(request.constellations) if request.constellations else None

    filtered_targets: list[Target] = []
    for t in targets:
        is_pinned = t.id in pinned_set
        if not is_pinned:
            if t.id in excluded_set:
                continue
            if type_filter is not None and t.object_type not in type_filter:
                continue
            if const_filter is not None and t.constellation not in const_filter:
                continue
            proj = project_statuses.get(t.id)
            if (
                request.exclude_completed
                and proj is not None
                and proj[0] == ProjectStatus.COMPLETED
            ):
                continue
        filtered_targets.append(t)

    vis_map = compute_targets_visibility(
        request.site,
        filtered_targets,
        night_bounds,
        step_minutes=5,
        include_samples=True,
    )
    moon_prefix, moon_prefix_step = (
        _build_moon_up_prefix(night_bounds, moon, step_minutes=5.0)
        if request.mixed_moon_strategy
        else (None, 5.0)
    )

    candidates: list[_CandidateData] = []
    for t in filtered_targets:
        vis = vis_map[t.id]
        is_pinned = t.id in pinned_set
        intervals_min: list[tuple[float, float]] = [
            (
                (iv.start_utc - night_bounds.night_start_utc).total_seconds() / 60.0,
                (iv.end_utc - night_bounds.night_start_utc).total_seconds() / 60.0,
            )
            for iv in vis.intervals
        ]
        max_iv_dur = max((e - s for s, e in intervals_min), default=0.0)
        if max_iv_dur < request.min_slot_minutes:
            if is_pinned:
                warnings.append(
                    f"La cible épinglée {t.id} n'est visible hors-horizon que "
                    f"{max_iv_dur:.0f} min (minimum demandé : {request.min_slot_minutes} min)."
                )
            continue

        center = request.framing_center_by_target.get(t.id)
        framing = analyze_framing(
            t,
            request.rig,
            custom_pa_deg=request.camera_pa_by_target.get(t.id),
            center_ra_deg=center[0] if center else None,
            center_dec_deg=center[1] if center else None,
        )
        if not is_pinned:
            if not request.allow_mosaics and framing.total_panels > 1:
                continue
            if framing.status == FramingStatus.MOSAIC_TOO_LARGE:
                continue

        proj = project_statuses.get(t.id)
        p_status = proj[0] if proj is not None else None
        p_hours = proj[1] if proj is not None else 0.0

        static = (
            0.25 * _score_framing(framing, max_iv_dur)
            + 0.20 * _score_conditions(t, request.rig, request.site, moon, vis)
            + 0.15 * _score_interest(t)
            + 0.05 * _score_journal(p_status)
        )
        if request.far_from_moon:
            # None : Lune couchée tant que la cible est visible, donc aucune gêne
            sep = vis.min_moon_separation_deg
            static += FAR_FROM_MOON_WEIGHT * (180.0 if sep is None else sep) / 180.0
        candidates.append(
            _CandidateData(
                target=t,
                vis=vis,
                framing=framing,
                static_score=static,
                intervals_min=intervals_min,
                alt_samples=vis.sample_altitudes_deg,
                step_minutes=_sample_step_minutes(
                    night_bounds.duration_minutes, len(vis.sample_altitudes_deg)
                ),
                project_status=p_status,
                logged_hours=p_hours,
                exposure=advise_exposure(t, request.rig, request.site, moon, vis, framing, p_hours),
                fit_weight=FIT_EXPOSURE_WEIGHT if request.fit_exposure else 0.0,
                moon_up_prefix=moon_prefix,
                moon_prefix_step_min=moon_prefix_step,
            )
        )

    return candidates, warnings


def _restrict_to_window(night_bounds: NightBounds, start: datetime, end: datetime) -> NightBounds:
    """Bornes de nuit restreintes à leur intersection avec [start, end] (durée 0 si disjointes)."""
    new_start = max(night_bounds.night_start_utc, start)
    new_end = max(new_start, min(night_bounds.night_end_utc, end))
    return night_bounds.model_copy(
        update={
            "night_start_utc": new_start,
            "night_end_utc": new_end,
            "duration_minutes": (new_end - new_start).total_seconds() / 60.0,
        }
    )


def plan_night(
    request: PlanRequest,
    targets: Sequence[Target],
    project_statuses: dict[str, tuple[ProjectStatus, float]] | None = None,
    max_alternatives: int = 3,
) -> PlanResponse:
    """Calcule le plan optimal (et jusqu'à 2 alternatives diversifiées) pour 1 à 4 cibles."""
    night_bounds = compute_night_bounds(request.site, request.night_date, request.twilight_mode)
    moon = compute_moon_ephemeris(request.site, night_bounds)
    optics = compute_optics(request.rig)
    statuses = project_statuses or {}
    display_bounds = night_bounds  # la réponse décrit toujours la nuit entière

    warnings: list[str] = []
    if night_bounds.warning_fr:
        warnings.append(night_bounds.warning_fr)

    if (
        night_bounds.duration_minutes > 0.0
        and request.window_start_utc is not None
        and request.window_end_utc is not None
    ):
        night_bounds = _restrict_to_window(
            night_bounds, request.window_start_utc, request.window_end_utc
        )
        if night_bounds.duration_minutes < request.min_slot_minutes:
            warnings.append(
                f"La fenêtre dégagée ne laisse que {night_bounds.duration_minutes:.0f} min de nuit "
                f"(minimum {request.min_slot_minutes} min par cible) : aucun plan possible."
            )
            night_bounds = night_bounds.model_copy(update={"duration_minutes": 0.0})

    if night_bounds.duration_minutes <= 0.0:
        return PlanResponse(
            night_bounds=display_bounds,
            moon=moon,
            optics=optics,
            plans=[],
            candidate_count=0,
            warnings_fr=warnings,
        )

    if len(request.pinned_target_ids) > request.target_count:
        warnings.append(
            f"Plus de cibles épinglées ({len(request.pinned_target_ids)}) que le nombre demandé "
            f"({request.target_count}) : seules les {request.target_count} premières sont retenues."
        )
    pinned_ids = set(request.pinned_target_ids[: request.target_count])

    candidates, cand_warnings = _build_candidates(request, targets, night_bounds, moon, statuses)
    warnings.extend(cand_warnings)

    pool = _select_diverse_pool(candidates, night_bounds.duration_minutes, pinned_ids)

    plans: list[NightPlan] = []
    excluded: set[str] = set()
    for rank in range(1, max_alternatives + 1):
        chosen = _optimize_schedule(
            pool=pool,
            night_dur=night_bounds.duration_minutes,
            target_count=request.target_count,
            min_slot_min=float(request.min_slot_minutes),
            transition_min=float(request.transition_minutes),
            pinned_ids=pinned_ids,
            excluded_ids=excluded,
        )
        if chosen is None:
            break

        slots = [
            _build_planned_slot(
                c,
                s,
                e,
                m_alt,
                mx_alt,
                request,
                night_bounds,
                moon,
                custom_pa_deg=request.camera_pa_by_target.get(c.target.id),
            )
            for c, s, e, m_alt, mx_alt in chosen
        ]
        used_min = sum(sl.duration_minutes for sl in slots)
        coverage = round(
            min(100.0, (used_min / max(1.0, night_bounds.duration_minutes)) * 100.0), 1
        )
        avg_score = round(sum(sl.score.total for sl in slots) / len(slots), 1)

        plans.append(
            NightPlan(
                rank=rank,
                total_score=avg_score,
                coverage_pct=coverage,
                slots=slots,
            )
        )

        # Diversifier l'alternative suivante en écartant une cible non épinglée du plan trouvé
        non_pinned = [c.target.id for c, *_ in chosen if c.target.id not in pinned_ids]
        if not non_pinned:
            break
        excluded.add(non_pinned[0])

    if not plans:
        warnings.append(
            "Aucun plan ne satisfait tous les critères pour cette nuit "
            "(vérifier la durée minimale par objet, l'horizon ou les cibles épinglées)."
        )
        if request.constellations and len(candidates) < request.target_count:
            warnings.append(
                f"Cibles possibles dans les constellations choisies : {len(candidates)}, pour "
                f"{request.target_count} demandée(s). Ajouter une constellation ou réduire le "
                "nombre d'objets."
            )

    return PlanResponse(
        night_bounds=display_bounds,
        moon=moon,
        optics=optics,
        plans=plans,
        candidate_count=len(candidates),
        warnings_fr=warnings,
    )


def evaluate_custom_plan(
    request: PlanRequest,
    slot_specs: Sequence[CustomSlotSpec],
    targets_by_id: dict[str, Target],
    project_statuses: dict[str, tuple[ProjectStatus, float]] | None = None,
    night_bounds: NightBounds | None = None,
) -> NightPlan:
    """Réévalue un plan édité manuellement (scores, alertes d'horizon, chevauchement, méridien)."""
    night_bounds = night_bounds or compute_night_bounds(
        request.site, request.night_date, request.twilight_mode
    )
    # Même garde que plan_night : sans nuit (jour polaire), aucun créneau n'est noté.
    night_warnings = [night_bounds.warning_fr] if night_bounds.warning_fr else []
    if night_bounds.duration_minutes <= 0.0:
        return NightPlan(
            rank=1, total_score=0.0, coverage_pct=0.0, slots=[], warnings_fr=night_warnings
        )
    moon = compute_moon_ephemeris(request.site, night_bounds)
    statuses = project_statuses or {}

    targets = [targets_by_id[s.target_id] for s in slot_specs if s.target_id in targets_by_id]
    vis_map = compute_targets_visibility(
        request.site, targets, night_bounds, step_minutes=5, include_samples=True
    )

    slots: list[PlannedSlot] = []
    plan_warnings: list[str] = list(night_warnings)

    ordered = sorted(slot_specs, key=lambda s: s.start_utc)
    for idx, spec in enumerate(ordered):
        target = targets_by_id.get(spec.target_id)
        if target is None:
            plan_warnings.append(f"Cible inconnue : {spec.target_id}")
            continue
        vis = vis_map[target.id]
        s_min = (spec.start_utc - night_bounds.night_start_utc).total_seconds() / 60.0
        e_min = (spec.end_utc - night_bounds.night_start_utc).total_seconds() / 60.0
        if e_min <= s_min:
            plan_warnings.append(f"Créneau invalide pour {target.id} (fin <= début).")
            continue

        real_step = _sample_step_minutes(
            night_bounds.duration_minutes, len(vis.sample_altitudes_deg)
        )
        i0 = max(0, round(max(0.0, s_min) / real_step))
        i1 = min(
            len(vis.sample_altitudes_deg),
            max(i0 + 1, round(min(night_bounds.duration_minutes, e_min) / real_step) + 1),
        )
        seg = vis.sample_altitudes_deg[i0:i1]
        mean_alt = sum(seg) / len(seg) if seg else vis.max_altitude_deg
        max_alt = max(seg) if seg else vis.max_altitude_deg

        proj = statuses.get(target.id)
        # Angle et centre du créneau, sinon ceux mémorisés pour ce rig et cette cible
        pa = (
            spec.camera_pa_deg
            if spec.camera_pa_deg is not None
            else request.camera_pa_by_target.get(target.id)
        )
        saved_center = request.framing_center_by_target.get(target.id)
        c_ra = (
            spec.center_ra_deg
            if spec.center_ra_deg is not None and spec.center_dec_deg is not None
            else (saved_center[0] if saved_center else None)
        )
        c_dec = (
            spec.center_dec_deg
            if spec.center_ra_deg is not None and spec.center_dec_deg is not None
            else (saved_center[1] if saved_center else None)
        )
        framing = analyze_framing(
            target,
            request.rig,
            custom_pa_deg=pa,
            center_ra_deg=c_ra,
            center_dec_deg=c_dec,
        )
        slot_req = (
            request.model_copy(
                update={
                    "framing_center_by_target": {
                        **request.framing_center_by_target,
                        target.id: (c_ra, c_dec),
                    }
                }
            )
            if c_ra is not None and c_dec is not None
            else request
        )
        logged = proj[1] if proj else 0.0
        cand = _CandidateData(
            target=target,
            vis=vis,
            framing=framing,
            static_score=0.0,
            intervals_min=[],
            alt_samples=vis.sample_altitudes_deg,
            step_minutes=real_step,
            project_status=proj[0] if proj else None,
            logged_hours=logged,
            exposure=advise_exposure(target, request.rig, request.site, moon, vis, framing, logged),
        )
        slot = _build_planned_slot(
            cand,
            s_min,
            e_min,
            mean_alt,
            max_alt,
            slot_req,
            night_bounds,
            moon,
            custom_pa_deg=pa,
        )

        # Vérifie que le créneau reste inclus dans un intervalle hors-horizon
        covered_by_horizon = any(
            iv.start_utc - timedelta(minutes=1) <= spec.start_utc
            and spec.end_utc <= iv.end_utc + timedelta(minutes=1)
            for iv in vis.intervals
        )
        if not covered_by_horizon:
            slot.warnings_fr.append(
                "Attention : une partie du créneau sort de la fenêtre visible hors-horizon."
            )

        if idx > 0:
            prev = ordered[idx - 1]
            gap_min = (spec.start_utc - prev.end_utc).total_seconds() / 60.0
            if gap_min < 0:
                plan_warnings.append(f"Chevauchement entre {prev.target_id} et {spec.target_id}.")
            elif gap_min < request.transition_minutes:
                plan_warnings.append(
                    f"Transition courte ({gap_min:.0f} min) entre {prev.target_id} "
                    f"et {spec.target_id}."
                )

        slots.append(slot)

    used_min = sum(sl.duration_minutes for sl in slots)
    coverage = round(min(100.0, (used_min / max(1.0, night_bounds.duration_minutes)) * 100.0), 1)
    avg_score = round(sum(sl.score.total for sl in slots) / len(slots), 1) if slots else 0.0

    return NightPlan(
        rank=1,
        total_score=avg_score,
        coverage_pct=coverage,
        slots=slots,
        warnings_fr=plan_warnings,
    )
