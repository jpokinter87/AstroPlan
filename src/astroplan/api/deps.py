"""Conteneur d'état et dépendances FastAPI."""

from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import Request

from astroplan.catalog.repository import CatalogRepository, get_default_catalog
from astroplan.config import AppConfig
from astroplan.domain.season import TargetSeason
from astroplan.services.diagnostics import DiagnosticsService
from astroplan.services.geocoding import GeocodingService
from astroplan.services.sky_preview import SkyPreviewService
from astroplan.services.target_image import TargetImageService
from astroplan.services.updater import UpdateService
from astroplan.services.weather import WeatherService
from astroplan.storage.database import Database
from astroplan.storage.repositories import (
    JournalRepository,
    RigRepository,
    SessionRepository,
    SiteRepository,
    seed_starter_data_if_empty,
)


@dataclass
class AppContainer:
    config: AppConfig
    db: Database
    catalog: CatalogRepository
    sites: SiteRepository
    rigs: RigRepository
    sessions: SessionRepository
    journal: JournalRepository
    sky_preview: SkyPreviewService
    target_image: TargetImageService
    weather: WeatherService
    updater: UpdateService
    diagnostics: DiagnosticsService
    geocoding: GeocodingService
    # Saisons des cibles du catalogue par (géométrie du site, année, crépuscule) : calcul ~1 s.
    season_cache: dict[tuple[str, int, str], dict[str, TargetSeason]] = field(default_factory=dict)

    @classmethod
    def build(cls, config: AppConfig, seed_starter: bool = True) -> AppContainer:
        config.ensure_dirs()
        db = Database(config.db_path, journal_mode=config.sqlite_journal_mode)
        if seed_starter:
            seed_starter_data_if_empty(db)
        return cls(
            config=config,
            db=db,
            catalog=get_default_catalog(),
            sites=SiteRepository(db),
            rigs=RigRepository(db),
            sessions=SessionRepository(db),
            journal=JournalRepository(db),
            sky_preview=SkyPreviewService(config.sky_cache_dir),
            target_image=TargetImageService(config.sky_cache_dir),
            weather=WeatherService(config.weather_cache_dir),
            updater=UpdateService(),
            diagnostics=DiagnosticsService(config.logs_dir),
            geocoding=GeocodingService(),
        )


def get_container(request: Request) -> AppContainer:
    container: AppContainer = request.app.state.container
    return container
