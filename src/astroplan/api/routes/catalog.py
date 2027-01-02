"""Routes REST pour le catalogue DSO, la visibilité, le cadrage/mosaïque et l'aperçu DSS."""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from astroplan.api.deps import AppContainer, get_container
from astroplan.domain.astronomy import (
    compute_moon_ephemeris,
    compute_night_bounds,
    compute_targets_visibility,
)
from astroplan.domain.exposure import advise_exposure
from astroplan.domain.filters import recommend_filters
from astroplan.domain.models import (
    ExposureAdvice,
    FilterRecommendation,
    FramingAnalysis,
    FramingStatus,
    MoonSummary,
    NearbyTarget,
    NightBounds,
    ObjectType,
    OpticsSummary,
    ProjectStatus,
    RigCategory,
    Target,
    TargetVisibility,
    TwilightMode,
)
from astroplan.domain.night_summary import NightSummary, summarize_night
from astroplan.domain.optics import analyze_framing, compute_optics, find_nearby_targets
from astroplan.domain.requirements import TargetRequirements, estimate_requirements
from astroplan.domain.season import TargetSeason, compute_season
from astroplan.services.target_image import (
    TargetReferenceImage,
    recommended_fov_deg,
    recommended_survey,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])

# Taille des vignettes de relevé pour les miniatures (2× la taille affichée, écrans HiDPI)
THUMB_SURVEY_SIZE_PX = 192


class TargetNightDetail(BaseModel):
    target: Target
    visibility: TargetVisibility
    framing: FramingAnalysis
    filters: FilterRecommendation
    optics: OpticsSummary
    night_bounds: NightBounds
    moon: MoonSummary
    requirements: TargetRequirements
    exposure: ExposureAdvice
    project_status: ProjectStatus | None = None
    logged_hours: float = 0.0


class CatalogTonightItem(BaseModel):
    target: Target
    total_visible_minutes: float
    max_altitude_deg: float
    best_azimuth_deg: float | None = None
    transit_utc: str | None = None
    min_moon_separation_deg: float | None = None
    framing: FramingAnalysis
    filters: FilterRecommendation
    requirements: TargetRequirements
    exposure: ExposureAdvice
    project_status: ProjectStatus | None = None
    logged_hours: float = 0.0


class CatalogTonightResponse(BaseModel):
    night_bounds: NightBounds
    moon: MoonSummary
    optics: OpticsSummary
    items: list[CatalogTonightItem]
    night_summary: NightSummary


class FramingPreviewRequest(BaseModel):
    target_id: str
    rig_id: str
    custom_pa_deg: float | None = Field(default=None, ge=0.0, lt=360.0)
    slot_minutes: float | None = Field(default=None, gt=0.0)
    center_ra_deg: float | None = Field(default=None, ge=0.0, lt=360.0, allow_inf_nan=False)
    center_dec_deg: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)


class RigComparisonItem(BaseModel):
    rig_id: str
    rig_name: str
    category: RigCategory
    fov_width_deg: float
    fov_height_deg: float
    pixel_scale_arcsec: float
    framing_status: FramingStatus
    rows: int
    cols: int
    total_panels: int
    target_pixels_major: float
    exposure_total_hours: float
    tonight_pct: float
    filter_strategy_name: str
    has_recommended_filter: bool
    recommended: bool = False


_RIG_STATUS_RANK: dict[FramingStatus, int] = {
    FramingStatus.OPTIMAL: 0,
    FramingStatus.TIGHT: 1,
    FramingStatus.MOSAIC_REQUIRED: 2,
    FramingStatus.TOO_SMALL: 3,
    FramingStatus.MOSAIC_TOO_LARGE: 4,
}


@router.get("/search", response_model=list[Target])
def search_catalog(
    q: str = "",
    object_type: list[ObjectType] | None = Query(default=None),  # noqa: B008
    curated_only: bool = False,
    constellation: list[str] | None = Query(default=None),  # noqa: B008
    limit: int = Query(default=60, ge=1, le=500),
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[Target]:
    base = c.catalog.search(
        query=q,
        object_types=object_type,
        curated_only=curated_only,
        constellations=constellation,
        limit=limit,
    )
    q_low = q.strip().lower()
    extras: list[Target] = []
    if q_low or (object_type and ObjectType.COMET in object_type):
        for ct in c.custom_targets.list_all():
            if object_type and ct.object_type not in object_type:
                continue
            if constellation and ct.constellation not in constellation:
                continue
            if not q_low or q_low in ct.id.lower() or q_low in ct.name.lower():
                extras.append(ct.to_target())
        if not constellation and (not object_type or ObjectType.COMET in object_type):
            for cm in c.comets.list_all():
                if (
                    not q_low
                    or q_low in cm.id.lower()
                    or q_low in cm.designation.lower()
                    or q_low in cm.name.lower()
                ):
                    resolved = c.resolve_target(cm.id)
                    if resolved is not None:
                        extras.append(resolved)
                if len(extras) >= 15:
                    break
    if not extras:
        return base
    seen = {t.id for t in extras}
    return (extras + [t for t in base if t.id not in seen])[:limit]


@router.get("/tonight", response_model=CatalogTonightResponse)
def catalog_tonight(
    site_id: str,
    rig_id: str,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    q: str = "",
    object_type: list[ObjectType] | None = Query(default=None),  # noqa: B008
    constellation: list[str] | None = Query(default=None),  # noqa: B008
    curated_only: bool = True,
    visible_only: bool = True,
    min_visible_minutes: float = Query(default=30.0, ge=0.0),
    limit: int = Query(default=1500, ge=1, le=2000),
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> CatalogTonightResponse:
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    rig = c.rigs.get(rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")

    targets = c.catalog.search(
        query=q,
        object_types=object_type,
        curated_only=curated_only and not q.strip(),
        constellations=constellation,
        limit=limit,
    )
    night_bounds = compute_night_bounds(site, night_date, twilight_mode)
    moon = compute_moon_ephemeris(site, night_bounds)
    optics = compute_optics(rig)
    vis_map = compute_targets_visibility(
        site, targets, night_bounds, step_minutes=10, include_samples=False
    )
    statuses = c.journal.status_map()
    saved_pas = c.rigs.camera_pa_map(rig.id)
    saved_centers = c.rigs.framing_center_map(rig.id)

    items: list[CatalogTonightItem] = []
    for t in targets:
        vis = vis_map[t.id]
        if visible_only and vis.total_visible_minutes < min_visible_minutes:
            continue
        center = saved_centers.get(t.id)
        framing = analyze_framing(
            t,
            rig,
            slot_minutes=vis.total_visible_minutes or None,
            custom_pa_deg=saved_pas.get(t.id),
            center_ra_deg=center[0] if center else None,
            center_dec_deg=center[1] if center else None,
        )
        filters = recommend_filters(
            target_type=t.object_type,
            sensor_type=rig.sensor_type,
            bortle_class=site.bortle_class,
            moon_illumination_pct=moon.illumination_pct,
            moon_separation_deg=vis.min_moon_separation_deg,
            moon_up=vis.moon_up_during_visibility,
            owned_filters=rig.owned_filters,
        )
        proj = statuses.get(t.id)
        items.append(
            CatalogTonightItem(
                target=t,
                total_visible_minutes=vis.total_visible_minutes,
                max_altitude_deg=vis.max_altitude_deg,
                best_azimuth_deg=vis.best_azimuth_deg,
                transit_utc=vis.transit_utc.isoformat() if vis.transit_utc else None,
                min_moon_separation_deg=vis.min_moon_separation_deg,
                framing=framing,
                filters=filters,
                requirements=estimate_requirements(t),
                exposure=advise_exposure(
                    t, rig, site, moon, vis, framing, proj[1] if proj else 0.0
                ),
                project_status=proj[0] if proj else None,
                logged_hours=proj[1] if proj else 0.0,
            )
        )

    items.sort(
        key=lambda it: (
            it.total_visible_minutes > 0,
            # Curatées d'abord (par rang croissant, sans plafond), puis les autres
            it.target.curated_rank is not None,
            -(it.target.curated_rank or 0),
            it.total_visible_minutes,
        ),
        reverse=True,
    )
    return CatalogTonightResponse(
        night_bounds=night_bounds,
        moon=moon,
        optics=optics,
        items=items,
        night_summary=summarize_night(night_bounds, moon),
    )


@router.get("/season", response_model=dict[str, TargetSeason])
def catalog_season(
    site_id: str,
    year: int = Query(ge=1900, le=2100),
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> dict[str, TargetSeason]:
    """Mois favorables et mois idéal de toutes les cibles du catalogue, depuis ce site."""
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    geometry = site.model_dump_json(
        include={
            "latitude_deg",
            "longitude_deg",
            "elevation_m",
            "min_useful_altitude_deg",
            "horizon_points",
        }
    )
    key = (geometry, year, twilight_mode.value)
    if key not in c.season_cache:
        if len(c.season_cache) >= 16:
            c.season_cache.clear()
        c.season_cache[key] = compute_season(site, c.catalog.list_all(), year, twilight_mode)
    return c.season_cache[key]


@router.get("/sky-preview")
async def get_sky_preview(
    ra_deg: float = Query(ge=0.0, lt=360.0),
    dec_deg: float = Query(ge=-90.0, le=90.0),
    fov_deg: float = Query(gt=0.0, le=15.0),
    size_px: int = Query(default=512, ge=128, le=1600),
    survey: Literal["dss2", "panstarrs", "legacy"] = "dss2",
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    res = await c.sky_preview.fetch_cutout(ra_deg, dec_deg, fov_deg, size_px, survey=survey)
    if res.image_bytes is None:
        return Response(status_code=204, headers={"X-AstroPlan-Offline": "true"})
    return Response(
        content=res.image_bytes,
        media_type=res.content_type,
        headers={
            "X-AstroPlan-Cache": "hit" if res.from_cache else "miss",
            "Cache-Control": "public, max-age=86400",
        },
    )


@router.post("/framing", response_model=FramingAnalysis)
def preview_framing(
    req: FramingPreviewRequest,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> FramingAnalysis:
    target = c.resolve_target(req.target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    rig = c.rigs.get(req.rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    return analyze_framing(
        target,
        rig,
        slot_minutes=req.slot_minutes,
        custom_pa_deg=req.custom_pa_deg,
        center_ra_deg=req.center_ra_deg,
        center_dec_deg=req.center_dec_deg,
    )


@router.get("/{target_id}", response_model=Target)
def get_target(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Target:
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    return target


@router.get("/{target_id}/requirements", response_model=TargetRequirements)
def get_target_requirements(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> TargetRequirements:
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    return estimate_requirements(target)


@router.get("/{target_id}/reference-image", response_model=TargetReferenceImage)
async def get_target_reference_image(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> TargetReferenceImage:
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    return await c.target_image.get_reference_image(target)


@router.get("/{target_id}/reference-image/file")
async def get_target_reference_image_file(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    res = await c.target_image.fetch_image_file(target)
    if res.image_bytes is None:
        return Response(status_code=204, headers={"X-AstroPlan-Offline": "true"})
    return Response(
        content=res.image_bytes,
        media_type=res.content_type,
        headers={
            "X-AstroPlan-Cache": "hit" if res.from_cache else "miss",
            "Cache-Control": "public, max-age=86400",
        },
    )


@router.get("/{target_id}/detail", response_model=TargetNightDetail)
def get_target_night_detail(
    target_id: str,
    site_id: str,
    rig_id: str,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    custom_pa_deg: float | None = None,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> TargetNightDetail:
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    rig = c.rigs.get(rig_id)
    if rig is None:
        raise HTTPException(status_code=404, detail="Rig introuvable.")
    night_bounds = compute_night_bounds(site, night_date, twilight_mode)
    mid_utc = night_bounds.night_start_utc + (
        (night_bounds.night_end_utc - night_bounds.night_start_utc) / 2
    )
    target = c.resolve_target(target_id, night_date=night_date, when_utc=mid_utc)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")

    moon = compute_moon_ephemeris(site, night_bounds)
    optics = compute_optics(rig)
    vis = compute_targets_visibility(site, [target], night_bounds, step_minutes=5)[target.id]
    if custom_pa_deg is None:
        custom_pa_deg = c.rigs.get_camera_pa(rig.id, target.id)
    saved_center = c.rigs.get_framing_center(rig.id, target.id)
    framing = analyze_framing(
        target,
        rig,
        slot_minutes=vis.total_visible_minutes or None,
        custom_pa_deg=custom_pa_deg,
        center_ra_deg=saved_center[0] if saved_center else None,
        center_dec_deg=saved_center[1] if saved_center else None,
    )
    filters = recommend_filters(
        target_type=target.object_type,
        sensor_type=rig.sensor_type,
        bortle_class=site.bortle_class,
        moon_illumination_pct=moon.illumination_pct,
        moon_separation_deg=vis.min_moon_separation_deg,
        moon_up=vis.moon_up_during_visibility,
        owned_filters=rig.owned_filters,
    )
    proj = c.journal.status_map().get(target.id)
    return TargetNightDetail(
        target=target,
        visibility=vis,
        framing=framing,
        filters=filters,
        optics=optics,
        night_bounds=night_bounds,
        moon=moon,
        requirements=estimate_requirements(target),
        exposure=advise_exposure(target, rig, site, moon, vis, framing, proj[1] if proj else 0.0),
        project_status=proj[0] if proj else None,
        logged_hours=proj[1] if proj else 0.0,
    )


@router.get("/{target_id}/thumbnail")
async def get_target_thumbnail(
    target_id: str,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> Response:
    """Miniature : photo Wikimedia réduite si elle existe, sinon vignette du relevé recommandé."""
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    res = await c.target_image.fetch_thumbnail(target)
    source = "wikimedia"
    image_bytes, content_type = res.image_bytes, res.content_type
    if image_bytes is None:
        fov = recommended_fov_deg(target)
        survey = await c.sky_preview.fetch_cutout(
            target.ra_deg,
            target.dec_deg,
            fov,
            THUMB_SURVEY_SIZE_PX,
            survey=recommended_survey(target, fov),
        )
        source = "survey"
        image_bytes, content_type = survey.image_bytes, survey.content_type
    if image_bytes is None:
        return Response(status_code=204, headers={"X-AstroPlan-Offline": "true"})
    return Response(
        content=image_bytes,
        media_type=content_type,
        headers={"X-AstroPlan-Thumb-Source": source, "Cache-Control": "public, max-age=86400"},
    )


@router.get("/{target_id}/nearby", response_model=list[NearbyTarget])
def get_nearby_targets(
    target_id: str,
    radius_deg: float = Query(default=2.0, gt=0.05, le=10.0),
    limit: int = Query(default=12, ge=1, le=30),
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[NearbyTarget]:
    """Objets proches de `target_id` (curatés en priorité) pour le cadrage multi-cibles."""
    target = c.resolve_target(target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    return find_nearby_targets(target, c.catalog.list_all(), radius_deg=radius_deg, limit=limit)


@router.get("/{target_id}/rig-comparison", response_model=list[RigComparisonItem])
def compare_rigs_for_target(
    target_id: str,
    site_id: str,
    night_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
    c: AppContainer = Depends(get_container),  # noqa: B008
) -> list[RigComparisonItem]:
    """Compare tous les rigs enregistrés pour cette cible, ce site et cette nuit."""
    site = c.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site introuvable.")
    night_bounds = compute_night_bounds(site, night_date, twilight_mode)
    mid_utc = night_bounds.night_start_utc + (
        (night_bounds.night_end_utc - night_bounds.night_start_utc) / 2
    )
    target = c.resolve_target(target_id, night_date=night_date, when_utc=mid_utc)
    if target is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")

    all_rigs = c.rigs.list_all()
    if not all_rigs:
        return []

    moon = compute_moon_ephemeris(site, night_bounds)
    vis = compute_targets_visibility(site, [target], night_bounds, step_minutes=10)[target.id]
    proj = c.journal.status_map().get(target.id)
    logged_hours = proj[1] if proj else 0.0

    rows: list[RigComparisonItem] = []
    for rig in all_rigs:
        optics = compute_optics(rig)
        saved_pa = c.rigs.get_camera_pa(rig.id, target.id)
        saved_center = c.rigs.get_framing_center(rig.id, target.id)
        framing = analyze_framing(
            target,
            rig,
            slot_minutes=vis.total_visible_minutes or None,
            custom_pa_deg=saved_pa,
            center_ra_deg=saved_center[0] if saved_center else None,
            center_dec_deg=saved_center[1] if saved_center else None,
        )
        filters = recommend_filters(
            target_type=target.object_type,
            sensor_type=rig.sensor_type,
            bortle_class=site.bortle_class,
            moon_illumination_pct=moon.illumination_pct,
            moon_separation_deg=vis.min_moon_separation_deg,
            moon_up=vis.moon_up_during_visibility,
            owned_filters=rig.owned_filters,
        )
        exposure = advise_exposure(target, rig, site, moon, vis, framing, logged_hours)
        rows.append(
            RigComparisonItem(
                rig_id=rig.id,
                rig_name=rig.name,
                category=rig.category,
                fov_width_deg=optics.fov_width_deg,
                fov_height_deg=optics.fov_height_deg,
                pixel_scale_arcsec=optics.pixel_scale_arcsec,
                framing_status=framing.status,
                rows=framing.rows,
                cols=framing.cols,
                total_panels=framing.total_panels,
                target_pixels_major=framing.target_pixels_major,
                exposure_total_hours=exposure.total_hours,
                tonight_pct=exposure.tonight_pct,
                filter_strategy_name=filters.strategy_name,
                has_recommended_filter=bool(filters.matched_owned_filters),
            )
        )

    best = min(
        rows,
        key=lambda r: (
            _RIG_STATUS_RANK[r.framing_status],
            r.total_panels,
            -r.tonight_pct,
            r.exposure_total_hours,
        ),
    )
    best.recommended = True
    return rows
