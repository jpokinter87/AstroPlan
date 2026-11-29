"""Fabrique de l'application FastAPI + montage des fichiers statiques SPA."""

from __future__ import annotations

import time
import traceback
from collections.abc import Awaitable, Callable, Sequence

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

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


def _is_json_content_type(request: Request) -> bool:
    """Type MIME essentiel exactement `application/json` (paramètres ignorés).

    Une recherche de sous-chaîne laisserait passer `text/plain; charset=application/json`,
    type « simple » envoyé sans pré-vol CORS par n'importe quel site (audit M3).
    """
    essence = request.headers.get("content-type", "").split(";", 1)[0]
    return essence.strip().lower() == "application/json"


LOOPBACK_HOSTS = ["127.0.0.1", "localhost"]


def create_app(
    config: AppConfig | None = None,
    seed_starter: bool = True,
    allowed_hosts: Sequence[str] | None = None,
) -> FastAPI:
    cfg = config or AppConfig.from_env()
    container = AppContainer.build(cfg, seed_starter=seed_starter)

    app = FastAPI(
        title="AstroPlan API",
        version=__version__,
        description="Planificateur local de sessions d'astrophotographie en ciel profond.",
    )
    app.state.container = container

    app.add_middleware(
        TrustedHostMiddleware,
        # Protection DNS rebinding ; `testserver` = client de test Starlette.
        allowed_hosts=[*(allowed_hosts or LOOPBACK_HOSTS), "testserver"],
    )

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

    @app.middleware("http")
    async def log_api_activity(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        path = request.url.path
        if not path.startswith("/api/"):
            return await call_next(request)

        # Protection CSRF : toute route mutante doit imposer un pré-vol CORS (JSON ou X-AstroPlan)
        if (
            request.method in ("POST", "PUT", "PATCH")
            and not _is_json_content_type(request)
            and request.headers.get("x-astroplan") != "1"
        ):
            return JSONResponse(
                status_code=415,
                content={
                    "detail": (
                        "Requête rejetée : Content-Type application/json ou X-AstroPlan requis."
                    )
                },
            )

        if path == "/api/system/client-logs":
            return await call_next(request)

        req_body: str | None = None
        if request.method in ("POST", "PUT", "PATCH") and _is_json_content_type(request):
            raw = await request.body()
            if raw:
                req_body = raw.decode("utf-8", errors="replace")

        t0 = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            duration_ms = (time.perf_counter() - t0) * 1000.0
            container.diagnostics.log_http_request(
                method=request.method,
                path=path,
                query=request.url.query,
                status_code=500,
                duration_ms=duration_ms,
                request_body=req_body,
                error_detail=traceback.format_exc(),
            )
            raise

        duration_ms = (time.perf_counter() - t0) * 1000.0
        container.diagnostics.log_http_request(
            method=request.method,
            path=path,
            query=request.url.query,
            status_code=response.status_code,
            duration_ms=duration_ms,
            request_body=req_body,
        )
        return response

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
