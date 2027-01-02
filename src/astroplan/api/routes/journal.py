"""Routes REST pour le journal d'observations multi-nuits."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.campaigns import (
    ChallengeCollection,
    ProjectSeasonAlert,
    compute_collections,
    compute_project_season_alerts,
)
from astroplan.domain.models import (
    ObservationLog,
    ObservationProject,
    ProjectStatus,
    TwilightMode,
)
from astroplan.services.fits_import import (
    FitsHeaderInput,
    ParseFitsResponse,
    parse_fits_headers,
)

router = APIRouter(prefix="/journal", tags=["journal"])


class ParseFitsRequest(BaseModel):
    files: list[FitsHeaderInput] = Field(min_length=1, max_length=2000)


class UpsertProjectRequest(BaseModel):
    status: ProjectStatus = ProjectStatus.TODO
    goal_hours: float = Field(default=4.0, ge=0.0, le=500.0)
    notes: str = ""


class CreateProjectRequest(UpsertProjectRequest):
    target_id: str = Field(min_length=1, max_length=64)


@router.get("/projects", response_model=list[ObservationProject])
def list_projects(
    status: ProjectStatus | None = None,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[ObservationProject]:
    return c.journal.list_projects(status=status)


@router.post("/projects", response_model=ObservationProject, status_code=201)
def create_project(
    req: CreateProjectRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ObservationProject:
    target = c.resolve_target(req.target_id)
    resolved_id = target.id if target else req.target_id.strip().upper()
    if c.journal.get_project(resolved_id) is not None:
        raise HTTPException(
            status_code=409,
            detail=f"Le projet {resolved_id} existe déjà dans le journal.",
        )
    return c.journal.upsert_project(
        target_id=resolved_id,
        status=req.status,
        goal_hours=req.goal_hours,
        notes=req.notes,
    )


@router.put("/projects/{target_id}", response_model=ObservationProject)
def upsert_project(
    target_id: str,
    req: UpsertProjectRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ObservationProject:
    target = c.catalog.get(target_id)
    resolved_id = target.id if target else target_id.upper()
    return c.journal.upsert_project(
        target_id=resolved_id,
        status=req.status,
        goal_hours=req.goal_hours,
        notes=req.notes,
    )


@router.delete("/projects/{target_id}", status_code=204)
def delete_project(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    if not c.journal.delete_project(target_id):
        raise HTTPException(status_code=404, detail="Projet introuvable.")
    return Response(status_code=204)


@router.post("/logs", response_model=ObservationProject, status_code=201)
def add_log(
    log: ObservationLog,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ObservationProject:
    target = c.resolve_target(log.target_id)
    resolved = log.model_copy(update={"target_id": target.id if target else log.target_id.upper()})
    return c.journal.add_log(resolved)


@router.delete("/logs/{log_id}", status_code=204)
def delete_log(
    log_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    if not c.journal.delete_log(log_id):
        raise HTTPException(status_code=404, detail="Entrée de journal introuvable.")
    return Response(status_code=204)


@router.post("/parse-fits", response_model=ParseFitsResponse)
def parse_fits(
    req: ParseFitsRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> ParseFitsResponse:
    return parse_fits_headers(req.files, c.catalog, c.rigs.list_all())


@router.get("/season-alerts", response_model=list[ProjectSeasonAlert])
def get_season_alerts(
    site_id: str,
    reference_date: date | None = None,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[ProjectSeasonAlert]:
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    ref = reference_date or date.today()
    return compute_project_season_alerts(
        c.journal.list_projects(), c.catalog, site, ref, twilight_mode
    )


@router.get("/collections", response_model=list[ChallengeCollection])
def get_collections(
    site_id: str | None = None,
    night_date: date | None = None,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[ChallengeCollection]:
    site = c.sites.get(site_id) if site_id else None
    if site_id and site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return compute_collections(
        c.catalog,
        c.journal.list_projects(),
        site=site,
        night_date=night_date,
        twilight_mode=twilight_mode,
    )
