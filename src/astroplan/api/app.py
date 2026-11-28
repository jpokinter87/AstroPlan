"""Fabrique de l'application FastAPI + montage des fichiers statiques SPA."""

from __future__ import annotations

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from astroplan import __version__
from astroplan.api.deps import AppContainer
from astroplan.api.routes import (
    catalog,
    exports,
    journal,
    planner,
    rigs,
    sites,
    system,
    weather,
)
from astroplan.config import AppConfig


def create_app(config: AppConfig | None = None, seed_starter: bool = True) -> FastAPI:
    cfg = config or AppConfig.from_env()
    container = AppContainer.build(cfg, seed_starter=seed_starter)

    app = FastAPI(
        title="AstroPlan API",
        version=__version__,
        description="Planificateur local de sessions d'astrophotographie en ciel profond.",
    )
    app.state.container = container

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8765",
            "http://127.0.0.1:8765",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    api = APIRouter(prefix="/api")

    @api.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    api.include_router(sites.router)
    api.include_router(rigs.router)
    api.include_router(catalog.router)
    api.include_router(planner.router)
    api.include_router(journal.router)
    api.include_router(weather.router)
    api.include_router(exports.router)
    api.include_router(system.router)
    app.include_router(api)

    # Servir le frontend compilé (Vite dist/) si présent
    dist_dir = cfg.frontend_dist_dir
    if dist_dir.is_dir() and (dist_dir / "index.html").is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        index_html = dist_dir / "index.html"
        resolved_dist = dist_dir.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            if full_path:
                candidate = (dist_dir / full_path).resolve()
                if candidate.is_relative_to(resolved_dist) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_html)

    return app
