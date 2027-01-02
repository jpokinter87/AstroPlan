"""Routes REST pour le planificateur de nuit (1 à 4 objets) et sessions sauvegardées."""

from __future__ import annotations

import math
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, model_validator

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.astronomy import (
    compute_next_new_moon_date,
    compute_night_bounds,
    compute_targets_visibility,
)
from astroplan.domain.models import (
    NightPlan,
    ObjectType,
    Target,
    TargetVisibility,
    TwilightMode,
)
from astroplan.domain.night_summary import NightSummary, summarize_night
from astroplan.domain.planner import (
    CustomSlotSpec,
    PlanRequest,
    PlanResponse,
    evaluate_custom_plan,
    plan_night,
)
from astroplan.storage.repositories import SavedSession

router = APIRouter(prefix="/planner", tags=["planner"])


class FreeTargetSpec(BaseModel):
    """Cible donnée par son AD/Déc J2000, absente ou non du catalogue (intégration DriftApp).

    Un nom connu du catalogue reprend sa fiche ; sinon une cible ad hoc est créée, son
    identifiant étant ce nom.
    """

    # Espaces retirés avant le contrôle de longueur : un nom blanc est refusé (audit v0.26.0 m2)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    ra_deg: float = Field(ge=0.0, lt=360.0, allow_inf_nan=False)
    dec_deg: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    object_type: ObjectType = ObjectType.MIX
    # 720′ = 12° : au-delà du plus grand objet du catalogue (LMC, 646′) ; borne les mosaïques
    major_axis_arcmin: float = Field(default=10.0, gt=0.0, le=720.0, allow_inf_nan=False)

    def to_target(self) -> Target:
        return Target(
            id=self.name,
            ra_deg=self.ra_deg,
            dec_deg=self.dec_deg,
            major_axis_arcmin=self.major_axis_arcmin,
            minor_axis_arcmin=self.major_axis_arcmin,
            object_type=self.object_type,
        )


def _separation_deg(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    """Séparation angulaire (formule de haversine), en degrés."""
    p1, p2 = math.radians(dec1), math.radians(dec2)
    h = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(ra2 - ra1) / 2) ** 2
    )
    return math.degrees(2 * math.asin(min(1.0, math.sqrt(h))))


def _resolve_free_target(c: AppContainer, free: FreeTargetSpec) -> Target:
    """Fiche du catalogue si le nom la désigne et qu'elle est bien aux coordonnées données.

    Un nom qui n'est qu'un alias d'un objet éloigné (« C 1 » = NGC188) reste une cible libre ;
    l'identifiant exact d'une fiche éloignée est ambigu et refusé (audit v0.26.0 M2).
    """
    own = free.to_target()
    found = c.catalog.get(own.id)
    if found is None:
        return own
    sep = _separation_deg(own.ra_deg, own.dec_deg, found.ra_deg, found.dec_deg)
    if sep <= max(1.0, found.major_axis_arcmin / 60.0):
        return found
    if found.id == own.id:
        raise HTTPException(
            status_code=400,
            detail=(
                f"La cible libre « {own.id} » porte le nom d'un objet du catalogue situé à "
                f"{sep:.1f}° des coordonnées fournies : la renommer."
            ),
        )
    return own


def _resolve_free_targets(c: AppContainer, frees: list[FreeTargetSpec]) -> dict[str, Target]:
    """Cibles libres par identifiant ; deux cibles différentes de même nom sont refusées."""
    resolved: dict[str, Target] = {}
    for free in frees:
        target = _resolve_free_target(c, free)
        if resolved.setdefault(target.id, target) != target:
            raise HTTPException(
                status_code=400,
                detail=f"Deux cibles libres différentes portent le nom « {target.id} ».",
            )
    return resolved


class ApiPlanRequest(BaseModel):
    site_id: str
    rig_id: str
    night_date: date
    target_count: int = Field(default=1, ge=1, le=4)
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL
    min_slot_minutes: int = Field(default=90, ge=30, le=600)
    transition_minutes: int = Field(default=5, ge=0, le=60)
    allow_mosaics: bool = True
    pinned_target_ids: list[str] = Field(default_factory=list)
    pinned_free_targets: list[FreeTargetSpec] = Field(default_factory=list, max_length=4)
    excluded_target_ids: list[str] = Field(default_factory=list)
    object_types: list[ObjectType] | None = None
    constellations: list[str] | None = None
    far_from_moon: bool = False
    fit_exposure: bool = False
    mixed_moon_strategy: bool = False
    exclude_completed: bool = False
    meridian_flip_margin_min: int = Field(default=10, ge=0, le=30)
    window_start_utc: AwareDatetime | None = None
    window_end_utc: AwareDatetime | None = None

    @model_validator(mode="after")
    def _window_has_both_bounds(self) -> ApiPlanRequest:
        if (self.window_start_utc is None) != (self.window_end_utc is None):
            raise ValueError("La fenêtre dégagée exige window_start_utc et window_end_utc.")
        return self


class ApiPlanResponse(PlanResponse):
    curves_by_target: dict[str, TargetVisibility] = Field(default_factory=dict)
    night_summary: NightSummary
    next_new_moon_date: date | None = None


class ApiEvaluateRequest(BaseModel):
    site_id: str
    rig_id: str
    night_date: date
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL
    transition_minutes: int = Field(default=5, ge=0, le=60)
    meridian_flip_margin_min: int = Field(default=10, ge=0, le=30)
    slots: list[CustomSlotSpec]
    # Cibles libres du plan à réévaluer, résolues comme dans /plan (audit v0.26.0 m1)
    free_targets: list[FreeTargetSpec] = Field(default_factory=list, max_length=4)


class ApiEvaluateResponse(BaseModel):
    plan: NightPlan
    curves_by_target: dict[str, TargetVisibility]


@router.post("/plan", response_model=ApiPlanResponse)
def generate_plan(
    req: ApiPlanRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ApiPlanResponse:
    site = c.sites.get(req.site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    rig = c.rigs.get(req.rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")

    # Cibles candidates = catalogue curaté + cibles perso/comètes/OpenNGC épinglées
    targets_map: dict[str, Target] = {t.id: t for t in c.catalog.list_curated()}
    nb_ref = compute_night_bounds(site, req.night_date, req.twilight_mode)
    mid_utc = nb_ref.night_start_utc + ((nb_ref.night_end_utc - nb_ref.night_start_utc) / 2)
    resolved_pins: list[str] = []
    for raw_pin in req.pinned_target_ids:
        found = c.resolve_target(raw_pin, night_date=req.night_date, when_utc=mid_utc)
        if found is None:
            raise HTTPException(status_code=400, detail=f"Cible épinglée inconnue : {raw_pin}")
        targets_map[found.id] = found
        resolved_pins.append(found.id)
    for target in _resolve_free_targets(c, req.pinned_free_targets).values():
        targets_map[target.id] = target
        resolved_pins.append(target.id)
    # Une cible épinglée deux fois ne doit pas évincer les suivantes (audit v0.26.0 M3)
    resolved_pins = list(dict.fromkeys(resolved_pins))
    resolved_exclusions: list[str] = []
    for raw_excl in req.excluded_target_ids:
        found = c.catalog.get(raw_excl)
        resolved_exclusions.append(found.id if found is not None else raw_excl.strip())
    resolved_exclusions = list(dict.fromkeys(x for x in resolved_exclusions if x))

    plan_req = PlanRequest(
        site=site,
        rig=rig,
        night_date=req.night_date,
        target_count=req.target_count,
        twilight_mode=req.twilight_mode,
        min_slot_minutes=req.min_slot_minutes,
        transition_minutes=req.transition_minutes,
        allow_mosaics=req.allow_mosaics,
        pinned_target_ids=resolved_pins,
        excluded_target_ids=resolved_exclusions,
        object_types=req.object_types,
        constellations=req.constellations,
        far_from_moon=req.far_from_moon,
        fit_exposure=req.fit_exposure,
        mixed_moon_strategy=req.mixed_moon_strategy,
        exclude_completed=req.exclude_completed,
        meridian_flip_margin_min=req.meridian_flip_margin_min,
        window_start_utc=req.window_start_utc,
        window_end_utc=req.window_end_utc,
        camera_pa_by_target=c.rigs.camera_pa_map(rig.id),
        framing_center_by_target=c.rigs.framing_center_map(rig.id),
        logged_minutes_by_filter=c.journal.minutes_by_filter_map(),
    )
    resp = plan_night(plan_req, list(targets_map.values()), project_statuses=c.journal.status_map())

    # Courbes d'altitude complètes pour toutes les cibles présentes dans les plans retournés
    plan_targets_dict: dict[str, Target] = {}
    for p in resp.plans:
        for sl in p.slots:
            plan_targets_dict[sl.target.id] = sl.target
    curves = compute_targets_visibility(
        site,
        list(plan_targets_dict.values()),
        resp.night_bounds,
        step_minutes=10,
        include_samples=True,
    )
    return ApiPlanResponse(
        **resp.model_dump(),
        curves_by_target=curves,
        night_summary=summarize_night(resp.night_bounds, resp.moon),
        next_new_moon_date=compute_next_new_moon_date(req.night_date, site.longitude_deg),
    )


@router.post("/evaluate", response_model=ApiEvaluateResponse)
def evaluate_plan(
    req: ApiEvaluateRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ApiEvaluateResponse:
    site = c.sites.get(req.site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    rig = c.rigs.get(req.rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")

    free_by_id = _resolve_free_targets(c, req.free_targets)
    nb = compute_night_bounds(site, req.night_date, req.twilight_mode)
    mid_utc = nb.night_start_utc + ((nb.night_end_utc - nb.night_start_utc) / 2)
    targets_by_id: dict[str, Target] = {}
    normalized_specs: list[CustomSlotSpec] = []
    for spec in req.slots:
        found = free_by_id.get(spec.target_id.strip()) or c.resolve_target(
            spec.target_id, night_date=req.night_date, when_utc=mid_utc
        )
        if found is None:
            raise HTTPException(status_code=404, detail=f"Cible inconnue : {spec.target_id}")
        targets_by_id[found.id] = found
        normalized_specs.append(spec.model_copy(update={"target_id": found.id}))

    plan_req = PlanRequest(
        site=site,
        rig=rig,
        night_date=req.night_date,
        target_count=max(1, min(4, len(normalized_specs))),
        twilight_mode=req.twilight_mode,
        transition_minutes=req.transition_minutes,
        meridian_flip_margin_min=req.meridian_flip_margin_min,
        camera_pa_by_target=c.rigs.camera_pa_map(rig.id),
        framing_center_by_target=c.rigs.framing_center_map(rig.id),
        logged_minutes_by_filter=c.journal.minutes_by_filter_map(),
    )
    evaluated = evaluate_custom_plan(
        plan_req,
        normalized_specs,
        targets_by_id,
        project_statuses=c.journal.status_map(),
        night_bounds=nb,
    )
    curves = compute_targets_visibility(
        site, list(targets_by_id.values()), nb, step_minutes=10, include_samples=True
    )
    return ApiEvaluateResponse(plan=evaluated, curves_by_target=curves)


@router.get("/sessions", response_model=list[SavedSession])
def list_sessions(c: AppContainer = Depends(get_container)) -> list[SavedSession]:  # noqa: B008
    return c.sessions.list_all()


@router.post("/sessions", response_model=SavedSession, status_code=201)
def save_session(
    session: SavedSession,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> SavedSession:
    return c.sessions.create(session)


@router.delete("/sessions/{session_id}", status_code=204)
def delete_session(
    session_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    if not c.sessions.delete(session_id):
        raise HTTPException(status_code=404, detail="Session introuvable.")
    return Response(status_code=204)
