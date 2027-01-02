"""Routes REST pour les cibles personnalisées (AD/Déc) et les comètes brillantes (MPC)."""

from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.astronomy import compute_night_bounds, compute_targets_visibility
from astroplan.domain.comets import (
    MPC_COMETS_URL,
    CometElements,
    CometEphemeris,
    _earth_heliocentric_eq_j2000,
    comet_to_target,
    compute_comet_ephemeris,
    parse_mpc_soft00cmt,
)
from astroplan.domain.models import Target, TwilightMode
from astroplan.storage.repositories import CustomTarget

router = APIRouter(tags=["custom-targets-and-comets"])


# --- Cibles personnalisées ---------------------------------------------------------------


@router.get("/custom-targets", response_model=list[CustomTarget])
def list_custom_targets(
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[CustomTarget]:
    return c.custom_targets.list_all()


@router.post("/custom-targets", response_model=CustomTarget, status_code=201)
def create_custom_target(
    body: CustomTarget,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CustomTarget:
    return c.custom_targets.create(body)


@router.put("/custom-targets/{target_id}", response_model=CustomTarget)
def update_custom_target(
    target_id: str,
    body: CustomTarget,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CustomTarget:
    updated = c.custom_targets.update(target_id, body)
    if updated is None:
        raise HTTPException(status_code=404, detail="Cible personnalisée introuvable.")
    return updated


@router.delete("/custom-targets/{target_id}", status_code=204)
def delete_custom_target(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    if not c.custom_targets.delete(target_id):
        raise HTTPException(status_code=404, detail="Cible personnalisée introuvable.")
    return Response(status_code=204)


# --- Comètes (MPC Soft00Cmt.txt & éphémérides hors-ligne) -------------------------------


class CometTonightItem(BaseModel):
    comet: CometElements
    ephemeris: CometEphemeris
    target: Target
    total_visible_minutes: float = 0.0
    max_altitude_deg: float = 0.0
    best_azimuth_deg: float | None = None
    transit_utc: str | None = None


class CometsNightResponse(BaseModel):
    total_stored: int
    updated_at: str | None = None
    items: list[CometTonightItem] = Field(default_factory=list)


class CometSyncResponse(BaseModel):
    imported_count: int
    updated_at: str
    message_fr: str


class CometImportTextRequest(BaseModel):
    text: str = Field(min_length=40, max_length=2_000_000)
    replace_existing: bool = False


@router.get("/comets", response_model=CometsNightResponse)
def list_comets_tonight(
    site_id: str,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    max_magnitude: float = Query(default=14.0, ge=-5.0, le=30.0),
    visible_only: bool = False,
    q: str = "",
    limit: int = Query(default=80, ge=1, le=300),
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CometsNightResponse:
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")

    stored = c.comets.list_all()
    updated_at = c.comets.last_updated_at()
    if not stored:
        return CometsNightResponse(total_stored=0, updated_at=updated_at, items=[])

    night_bounds = compute_night_bounds(site, night_date, twilight_mode)
    mid_utc = (
        night_bounds.night_start_utc
        + ((night_bounds.night_end_utc - night_bounds.night_start_utc) / 2)
        if night_bounds.duration_minutes > 0.0
        else datetime(night_date.year, night_date.month, night_date.day, 23, 0, tzinfo=UTC)
    )
    earth_xyz = _earth_heliocentric_eq_j2000(mid_utc)
    q_low = q.strip().lower()

    # Passe rapide sans vitesse apparente pour filtrer par magnitude et requête texte
    prelim: list[tuple[CometElements, CometEphemeris]] = []
    for cm in stored:
        if q_low and q_low not in cm.name.lower() and q_low not in cm.designation.lower():
            continue
        eph = compute_comet_ephemeris(cm, mid_utc, earth_xyz=earth_xyz, include_motion=False)
        if eph.magnitude <= max_magnitude:
            prelim.append((cm, eph))

    prelim.sort(key=lambda pair: (pair[1].magnitude, pair[0].name))
    shortlisted = prelim[:limit]
    if not shortlisted:
        return CometsNightResponse(total_stored=len(stored), updated_at=updated_at, items=[])

    # Passe complète (vitesse apparente + visibilité hors-horizon vectorisée)
    full_pairs: list[tuple[CometElements, CometEphemeris, Target]] = []
    for cm, _ in shortlisted:
        eph = compute_comet_ephemeris(cm, mid_utc, earth_xyz=earth_xyz, include_motion=True)
        full_pairs.append((cm, eph, comet_to_target(cm, eph, night_date)))

    vis_map = (
        compute_targets_visibility(
            site,
            [t for _, _, t in full_pairs],
            night_bounds,
            step_minutes=15,
            include_samples=False,
        )
        if night_bounds.duration_minutes > 0.0
        else {}
    )

    items: list[CometTonightItem] = []
    for cm, eph, target in full_pairs:
        vis = vis_map.get(target.id)
        vis_min = vis.total_visible_minutes if vis else 0.0
        if visible_only and vis_min <= 0.0:
            continue
        items.append(
            CometTonightItem(
                comet=cm,
                ephemeris=eph,
                target=target,
                total_visible_minutes=vis_min,
                max_altitude_deg=vis.max_altitude_deg if vis else 0.0,
                best_azimuth_deg=vis.best_azimuth_deg if vis else None,
                transit_utc=vis.transit_utc.isoformat() if vis and vis.transit_utc else None,
            )
        )

    return CometsNightResponse(total_stored=len(stored), updated_at=updated_at, items=items)


@router.post("/comets/sync-mpc", response_model=CometSyncResponse)
async def sync_comets_from_mpc(
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CometSyncResponse:
    """Télécharge la liste officielle MPC `Soft00Cmt.txt` et la stocke en SQLite."""
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            resp = await client.get(MPC_COMETS_URL)
            resp.raise_for_status()
            text = resp.text
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail=(
                "Impossible de joindre le Minor Planet Center (hors-ligne ou service "
                f"temporairement indisponible : {exc}). Vous pouvez coller un fichier "
                "Soft00Cmt.txt local."
            ),
        ) from exc

    ts = datetime.now(UTC).isoformat(timespec="seconds")
    comets = parse_mpc_soft00cmt(text, updated_at=ts)
    if not comets:
        raise HTTPException(
            status_code=502,
            detail="Le fichier téléchargé depuis le MPC ne contient aucune comète lisible.",
        )
    count = await asyncio.to_thread(c.comets.replace_all, comets)
    return CometSyncResponse(
        imported_count=count,
        updated_at=ts,
        message_fr=(
            f"{count} comètes importées depuis le Minor Planet Center (calcul hors-ligne prêt)."
        ),
    )


@router.post("/comets/import-text", response_model=CometSyncResponse)
def import_comets_text(
    req: CometImportTextRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CometSyncResponse:
    """Importe une ou plusieurs lignes au format MPC `Soft00Cmt.txt` (100 % hors-ligne)."""
    ts = datetime.now(UTC).isoformat(timespec="seconds")
    comets = parse_mpc_soft00cmt(req.text, updated_at=ts)
    if not comets:
        raise HTTPException(
            status_code=400,
            detail="Aucune ligne valide au format MPC Soft00Cmt.txt n'a été reconnue.",
        )
    count = c.comets.replace_all(comets) if req.replace_existing else c.comets.upsert_many(comets)
    return CometSyncResponse(
        imported_count=count,
        updated_at=ts,
        message_fr=f"{count} comète(s) importée(s) depuis le texte MPC.",
    )


@router.delete("/comets/{comet_id}", status_code=204)
def delete_comet(
    comet_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    if not c.comets.delete(comet_id):
        raise HTTPException(status_code=404, detail="Comète introuvable.")
    return Response(status_code=204)
