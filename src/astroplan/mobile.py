"""Socle de l'application Android : AstroPlan dans Pyodide (WebAssembly, un fil, sans socket).

Importable sur PC (les modules `js` et `pyodide` ne sont chargés qu'à l'exécution mobile),
ce qui permet de tester le pont et le transport avec pytest.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, MutableMapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import anyio.to_thread
import httpx
from fastapi import FastAPI

from astroplan.config import AppConfig
from astroplan.storage.repositories import set_timezone_resolver

# (url, méthode, en-têtes, corps, délai en s) -> (statut, en-têtes, corps)
FetchFn = Callable[
    [str, str, dict[str, str], bytes | None, float | None],
    Awaitable[tuple[int, list[tuple[str, str]], bytes]],
]

# En-têtes que le navigateur gère lui-même (ou refuse) : ne pas les transmettre à fetch.
_REQUEST_HEADERS_DROPPED = frozenset(
    {"host", "user-agent", "content-length", "connection", "accept-encoding"}
)
# fetch a déjà décompressé le corps : httpx ne doit pas le refaire.
_RESPONSE_HEADERS_DROPPED = frozenset({"content-encoding", "content-length", "transfer-encoding"})
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def install_single_thread_runtime() -> None:
    """WebAssembly n'a pas de threads : exécuter sur place ce que FastAPI et le code délèguent.

    Starlette et FastAPI passent tous par `anyio.to_thread.run_sync` ; le code d'AstroPlan
    par `asyncio.to_thread`.
    """

    async def to_thread_inline(func: Callable[..., Any], /, *args: Any, **kwargs: Any) -> Any:
        return func(*args, **kwargs)

    async def run_sync_inline(func: Callable[..., Any], *args: Any, **_options: Any) -> Any:
        return func(*args)

    asyncio.to_thread = to_thread_inline
    anyio.to_thread.run_sync = run_sync_inline  # type: ignore[assignment]


class FetchTransport(httpx.AsyncBaseTransport):
    """Transport httpx qui passe par `fetch` du navigateur, et renonce aussitôt hors ligne."""

    def __init__(self, fetch: FetchFn, is_online: Callable[[], bool]) -> None:
        self._fetch = fetch
        self._is_online = is_online

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if not self._is_online():
            raise httpx.ConnectError("Hors ligne", request=request)
        headers = {
            k.lower(): v
            for k, v in request.headers.items()
            if k.lower() not in _REQUEST_HEADERS_DROPPED
        }
        user_agent = request.headers.get("user-agent")
        if user_agent and request.url.path.endswith("/api.php"):
            headers["Api-User-Agent"] = user_agent  # seul en-tête d'identité permis par MediaWiki
        body = await request.aread()
        timeout_s = request.extensions.get("timeout", {}).get("read")
        try:
            status, resp_headers, content = await self._fetch(
                str(request.url), request.method, headers, body or None, timeout_s
            )
        except (
            Exception
        ) as exc:  # erreur réseau, délai dépassé, refus CORS : tout vaut « hors ligne »
            raise httpx.ConnectError(f"fetch : {exc}", request=request) from exc
        kept = [(k, v) for k, v in resp_headers if k.lower() not in _RESPONSE_HEADERS_DROPPED]
        return httpx.Response(status, headers=kept, content=content, request=request)


def install_default_transport(transport: httpx.AsyncBaseTransport) -> None:
    """Tout `httpx.AsyncClient` créé sans transport explicite utilisera celui-ci."""
    original_init = httpx.AsyncClient.__init__

    def init_with_transport(self: httpx.AsyncClient, *args: Any, **kwargs: Any) -> None:
        kwargs.setdefault("transport", transport)
        original_init(self, *args, **kwargs)

    httpx.AsyncClient.__init__ = init_with_transport  # type: ignore[method-assign]


@dataclass
class AsgiResponse:
    status: int
    headers: list[tuple[str, str]]
    body: bytes
    # Requête d'écriture : le Worker recopie aussitôt les fichiers dans IndexedDB.
    writes: bool


async def asgi_request(
    app: FastAPI,
    method: str,
    path: str,
    headers: dict[str, str] | None = None,
    body: bytes = b"",
) -> AsgiResponse:
    """Pont ASGI minimal : une requête de l'interface -> une réponse complète, sans réseau."""
    raw_path, _, query = path.partition("?")
    req_headers = {"host": "localhost", **{k.lower(): v for k, v in (headers or {}).items()}}
    if body:
        req_headers["content-length"] = str(len(body))
    scope: dict[str, Any] = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": unquote(raw_path),
        "raw_path": raw_path.encode(),
        "query_string": query.encode(),
        "root_path": "",
        "headers": [(k.encode(), v.encode()) for k, v in req_headers.items()],
        "client": ("127.0.0.1", 0),
        "server": ("localhost", 80),
    }
    done = asyncio.Event()
    request_sent = False
    status = 500
    resp_headers: list[tuple[str, str]] = []
    chunks: list[bytes] = []

    async def receive() -> dict[str, Any]:
        nonlocal request_sent
        if not request_sent:
            request_sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        await done.wait()
        return {"type": "http.disconnect"}

    async def send(message: MutableMapping[str, Any]) -> None:
        nonlocal status
        if message["type"] == "http.response.start":
            status = message["status"]
            resp_headers.extend((k.decode(), v.decode()) for k, v in message.get("headers", []))
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))
            if not message.get("more_body", False):
                done.set()

    await app(scope, receive, send)
    done.set()
    return AsgiResponse(
        status=status,
        headers=resp_headers,
        body=b"".join(chunks),
        writes=method.upper() not in _SAFE_METHODS,
    )


async def _pyodide_fetch(
    url: str, method: str, headers: dict[str, str], body: bytes | None, timeout_s: float | None
) -> tuple[int, list[tuple[str, str]], bytes]:
    import js  # type: ignore[import-not-found]
    from pyodide.ffi import to_js  # type: ignore[import-not-found]
    from pyodide.http import pyfetch  # type: ignore[import-not-found]

    options: dict[str, Any] = {"method": method, "headers": headers}
    if body:
        options["body"] = to_js(body)
    if timeout_s:
        options["signal"] = js.AbortSignal.timeout(int(timeout_s * 1000))
    resp = await pyfetch(url, **options)
    return resp.status, list(resp.headers.items()), await resp.bytes()


def _navigator_online() -> bool:
    import js

    return bool(js.navigator.onLine)


def _js_timezone(latitude_deg: float, longitude_deg: float) -> str | None:
    # Module JS `@photostructure/tz-lookup`, enregistré par le Worker sous le nom `tz_lookup`.
    from tz_lookup import lookup  # type: ignore[import-not-found]

    try:
        return str(lookup(latitude_deg, longitude_deg))
    except Exception:
        return None


def create_mobile_app(data_dir: str = "/data") -> FastAPI:
    """Point d'entrée du Worker Pyodide : prépare l'environnement puis crée l'application."""
    from astroplan.api.app import create_app

    install_single_thread_runtime()
    install_default_transport(FetchTransport(_pyodide_fetch, _navigator_online))
    set_timezone_resolver(_js_timezone)
    return create_app(AppConfig.for_mobile(Path(data_dir)), seed_starter=True)


async def handle_js_request(
    app: FastAPI, method: str, path: str, headers: Any, body: Any
) -> tuple[int, list[tuple[str, str]], bytes, bool]:
    """Appelé par le Worker : en-têtes et corps arrivent en objets JS (ou déjà en Python)."""
    py_headers = headers.to_py() if hasattr(headers, "to_py") else dict(headers or {})
    raw = bytes(body.to_py()) if hasattr(body, "to_py") else bytes(body or b"")
    resp = await asgi_request(app, method, path, py_headers, raw)
    return resp.status, resp.headers, resp.body, resp.writes
