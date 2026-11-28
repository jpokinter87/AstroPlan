"""Routes REST système : version courante, vérification et application des mises à jour."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from astroplan.api.deps import AppContainer, get_container
from astroplan.services.updater import UpdateApplyResult, VersionInfo

router = APIRouter(prefix="/system", tags=["system"])


@router.get("/version", response_model=VersionInfo)
def get_version_info(
    refresh: bool = False,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> VersionInfo:
    return c.updater.check_version(force_refresh=refresh)


@router.post("/update", response_model=UpdateApplyResult)
def apply_system_update(
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> UpdateApplyResult:
    res = c.updater.apply_update()
    if not res.success:
        raise HTTPException(status_code=409, detail=res.message_fr)
    return res
