"""Routes REST pour les sites d'observation et l'import/export d'horizon."""

from __future__ import annotations

import base64
import binascii
import re

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.horizon import parse_horizon_file, serialize_hrz
from astroplan.domain.models import HorizonPoint, Site
from astroplan.services.geocoding import GeocodeResult

router = APIRouter(prefix="/sites", tags=["sites"])


class ParseHorizonRequest(BaseModel):
    filename: str
    content_base64: str


class ParseHorizonResponse(BaseModel):
    points: list[HorizonPoint]


@router.get("", response_model=list[Site])
def list_sites(c: AppContainer = Depends(get_container)) -> list[Site]:  # noqa: B008
    return c.sites.list_all()


@router.post("", response_model=Site, status_code=201)
def create_site(site: Site, c: AppContainer = Depends(get_container)) -> Site:  # noqa: B008
    return c.sites.create(site)


@router.get("/geocode", response_model=list[GeocodeResult])
async def geocode(
    q: str = Query(min_length=1, max_length=100),
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[GeocodeResult]:
    """Recherche de ville : seul le texte saisi est transmis au service de géocodage."""
    query = q.strip()
    if not query:
        raise HTTPException(status_code=422, detail="Saisis un nom de ville.")
    results = await c.geocoding.search(query)
    if results is None:
        raise HTTPException(
            status_code=503,
            detail="Recherche de ville indisponible (hors ligne) : saisis les coordonnées "
            "à la main ou utilise « Ma position ».",
        )
    return results


@router.get("/{site_id}", response_model=Site)
def get_site(site_id: str, c: AppContainer = Depends(get_container)) -> Site:  # noqa: B008
    found = c.sites.get(site_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return found


@router.put("/{site_id}", response_model=Site)
def update_site(
    site_id: str,
    site: Site,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Site:
    updated = c.sites.update(site_id, site)
    if updated is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return updated


@router.post("/{site_id}/set-default", response_model=Site)
def set_default_site(
    site_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Site:
    updated = c.sites.set_default(site_id)
    if updated is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return updated


@router.delete("/{site_id}", status_code=204)
def delete_site(site_id: str, c: AppContainer = Depends(get_container)) -> Response:  # noqa: B008
    if not c.sites.delete(site_id):
        raise HTTPException(status_code=404, detail="Site introuvable.")
    return Response(status_code=204)


@router.post("/parse-horizon", response_model=ParseHorizonResponse)
def parse_horizon_endpoint(payload: ParseHorizonRequest) -> ParseHorizonResponse:
    """Lit un fichier d'horizon .hrz, .txt, .csv ou .xlsx envoyé en base64."""
    try:
        data = base64.b64decode(payload.content_base64, validate=True)
        pts = parse_horizon_file(payload.filename, data)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return ParseHorizonResponse(points=pts)


@router.get("/{site_id}/export-hrz")
def export_hrz_endpoint(
    site_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    content = serialize_hrz(site.horizon_points, header=f"AstroPlan horizon — {site.name}")
    safe_id = re.sub(r"[^A-Za-z0-9_-]", "_", site.id)  # jamais de guillemet dans l'en-tête
    filename = f"horizon_{safe_id}.hrz"
    return Response(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
