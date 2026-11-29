"""Routes REST pour l'export des sessions planifiées (PDF, JSON, CSV)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.astronomy import compute_moon_ephemeris, compute_night_bounds
from astroplan.domain.models import NightPlan, TwilightMode
from astroplan.domain.optics import compute_optics
from astroplan.services.exporter import (
    export_session_csv,
    export_session_json,
    export_session_pdf,
)

router = APIRouter(prefix="/exports", tags=["exports"])


class ExportSessionRequest(BaseModel):
    site_id: str
    rig_id: str
    night_date: date
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL
    plan: NightPlan


@router.post("/json")
def export_json(
    req: ExportSessionRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    site = c.sites.get(req.site_id)
    rig = c.rigs.get(req.rig_id)
    if site is None or rig is None:
        raise HTTPException(status_code=404, detail="Site ou rig introuvable.")
    bounds = compute_night_bounds(site, req.night_date, req.twilight_mode)
    moon = compute_moon_ephemeris(site, bounds)
    optics = compute_optics(rig)
    payload = export_session_json(site, rig, optics, bounds, moon, req.plan)
    fname = f"astroplan_{req.night_date.isoformat()}.json"
    return Response(
        content=payload,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/csv")
def export_csv(
    req: ExportSessionRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    site = c.sites.get(req.site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    payload = export_session_csv(site, req.plan)
    fname = f"astroplan_{req.night_date.isoformat()}.csv"
    return Response(
        content=payload,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/pdf")
def export_pdf(
    req: ExportSessionRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    site = c.sites.get(req.site_id)
    rig = c.rigs.get(req.rig_id)
    if site is None or rig is None:
        raise HTTPException(status_code=404, detail="Site ou rig introuvable.")
    bounds = compute_night_bounds(site, req.night_date, req.twilight_mode)
    moon = compute_moon_ephemeris(site, bounds)
    optics = compute_optics(rig)
    weather = c.weather.get_cached_night_weather(site, bounds)
    pdf_bytes = export_session_pdf(site, rig, optics, bounds, moon, req.plan, weather=weather)
    fname = f"astroplan_{req.night_date.isoformat()}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
