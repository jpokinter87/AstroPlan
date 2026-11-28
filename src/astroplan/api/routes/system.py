"""Routes REST système : version, mises à jour, collecte de logs et export diagnostic ZIP."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response

from astroplan.api.deps import AppContainer, get_container
from astroplan.services.diagnostics import ClientLogBatch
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


@router.post("/client-logs")
def ingest_client_logs(
    batch: ClientLogBatch,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> dict[str, int]:
    accepted = c.diagnostics.record_client_batch(batch)
    return {"accepted": accepted}


@router.get("/logs/export")
def export_logs_zip(
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    zip_bytes = c.diagnostics.build_logs_zip(c)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    filename = f"astroplan-logs-{stamp}.zip"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
