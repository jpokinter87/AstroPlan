"""Routes REST pour le journal d'observations multi-nuits."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.models import ObservationLog, ObservationProject, ProjectStatus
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
    target = c.catalog.get(req.target_id)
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
    target = c.catalog.get(log.target_id)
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
