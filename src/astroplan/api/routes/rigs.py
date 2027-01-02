"""Routes REST pour les rigs matériels, préréglages et aperçu optique."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.models import OpticsSummary, Rig
from astroplan.domain.optics import compute_optics
from astroplan.storage.presets import (
    CAMERA_PRESETS,
    FILTER_CATALOG,
    SMART_TELESCOPE_PRESETS,
    TELESCOPE_PRESETS,
    CameraPreset,
    FilterMeta,
    SmartTelescopePreset,
    TelescopePreset,
)

router = APIRouter(prefix="/rigs", tags=["rigs"])


class RigWithOptics(BaseModel):
    rig: Rig
    optics: OpticsSummary


class PresetsResponse(BaseModel):
    telescopes: list[TelescopePreset]
    cameras: list[CameraPreset]
    smart_telescopes: list[SmartTelescopePreset]
    filters: list[FilterMeta]


@router.get("/presets", response_model=PresetsResponse)
def get_presets() -> PresetsResponse:
    return PresetsResponse(
        telescopes=TELESCOPE_PRESETS,
        cameras=CAMERA_PRESETS,
        smart_telescopes=SMART_TELESCOPE_PRESETS,
        filters=FILTER_CATALOG,
    )


@router.post("/optics-preview", response_model=OpticsSummary)
def preview_optics(rig: Rig) -> OpticsSummary:
    return compute_optics(rig)


@router.get("", response_model=list[RigWithOptics])
def list_rigs(c: AppContainer = Depends(get_container)) -> list[RigWithOptics]:  # noqa: B008
    return [RigWithOptics(rig=r, optics=compute_optics(r)) for r in c.rigs.list_all()]


@router.post("", response_model=RigWithOptics, status_code=201)
def create_rig(
    rig: Rig,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> RigWithOptics:
    created = c.rigs.create(rig)
    return RigWithOptics(rig=created, optics=compute_optics(created))


@router.put("/{rig_id}", response_model=RigWithOptics)
def update_rig(
    rig_id: str,
    rig: Rig,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> RigWithOptics:
    updated = c.rigs.update(rig_id, rig)
    if updated is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    return RigWithOptics(rig=updated, optics=compute_optics(updated))


@router.delete("/{rig_id}", status_code=204)
def delete_rig(rig_id: str, c: AppContainer = Depends(get_container)) -> Response:  # noqa: B008
    if not c.rigs.delete(rig_id):
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    return Response(status_code=204)


class CameraOrientation(BaseModel):
    """Angle du capteur mémorisé pour une cible (None = Auto, angle optimal calculé)."""

    camera_pa_deg: float | None = Field(default=None, ge=0.0, lt=180.0)


@router.get("/{rig_id}/orientations/{target_id}", response_model=CameraOrientation)
def get_orientation(
    rig_id: str,
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CameraOrientation:
    return CameraOrientation(camera_pa_deg=c.rigs.get_camera_pa(rig_id, target_id))


@router.put("/{rig_id}/orientations/{target_id}", response_model=CameraOrientation)
def set_orientation(
    rig_id: str,
    target_id: str,
    body: CameraOrientation,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CameraOrientation:
    rig = c.rigs.get(rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    if not rig.allow_camera_rotation:
        raise HTTPException(status_code=400, detail="Ce rig ne permet pas la rotation du capteur.")
    if body.camera_pa_deg is None:
        raise HTTPException(status_code=422, detail="camera_pa_deg requis (DELETE pour Auto).")
    c.rigs.set_camera_pa(rig_id, target_id, body.camera_pa_deg)
    return body


@router.delete("/{rig_id}/orientations/{target_id}", status_code=204)
def clear_orientation(
    rig_id: str,
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    c.rigs.clear_camera_pa(rig_id, target_id)
    return Response(status_code=204)


class FramingCenter(BaseModel):
    """Centre de cadrage J2000 décentré mémorisé (None = centré sur la cible)."""

    center_ra_deg: float | None = Field(default=None, ge=0.0, lt=360.0, allow_inf_nan=False)
    center_dec_deg: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)


@router.get("/{rig_id}/framing-center/{target_id}", response_model=FramingCenter)
def get_framing_center(
    rig_id: str,
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> FramingCenter:
    saved = c.rigs.get_framing_center(rig_id, target_id)
    if saved is None:
        return FramingCenter()
    return FramingCenter(center_ra_deg=saved[0], center_dec_deg=saved[1])


@router.put("/{rig_id}/framing-center/{target_id}", response_model=FramingCenter)
def set_framing_center(
    rig_id: str,
    target_id: str,
    body: FramingCenter,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> FramingCenter:
    if c.rigs.get(rig_id) is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    if body.center_ra_deg is None or body.center_dec_deg is None:
        raise HTTPException(
            status_code=422,
            detail="center_ra_deg et center_dec_deg requis (DELETE pour recentrer).",
        )
    c.rigs.set_framing_center(rig_id, target_id, body.center_ra_deg, body.center_dec_deg)
    return body


@router.delete("/{rig_id}/framing-center/{target_id}", status_code=204)
def clear_framing_center(
    rig_id: str,
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    c.rigs.clear_framing_center(rig_id, target_id)
    return Response(status_code=204)
