"""Journalisation structurée (backend + frontend) et export diagnostic logs.zip."""

from __future__ import annotations

import io
import json
import logging
import platform
import re
import sys
import threading
import zipfile
from datetime import UTC, datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from astroplan import __version__
from astroplan.domain.optics import compute_optics

MAX_LOG_BYTES = 2 * 1024 * 1024  # 2 Mo par fichier
BACKEND_BACKUPS = 4
FRONTEND_BACKUPS = 2
MAX_BODY_CHARS = 4000

# Confidentialité (audit I4) : la position d'un site est souvent le domicile de l'utilisateur.
COORDINATE_KEYS = {"latitude_deg", "longitude_deg", "latitude", "longitude"}
COORDINATE_DECIMALS = 1  # ~11 km, suffisant pour diagnostiquer un calcul
_GEOCODE_QUERY_RE = re.compile(r"(/api/sites/geocode\?q=)[^\s&\"']*")
_GEOCODE_PATH = "/api/sites/geocode"
# Repli pour un JSON illisible (corps tronqué) : "latitude_deg": 45.123456 ou "45.123456"
_COORDINATE_TEXT_RE = re.compile(
    r'("(?:' + "|".join(sorted(COORDINATE_KEYS)) + r')"\s*:\s*)"?(-?\d+(?:\.\d+)?)"?'
)


def _round_coordinate_match(match: re.Match[str]) -> str:
    return f"{match.group(1)}{round(float(match.group(2)), COORDINATE_DECIMALS)}"


def _redact_text(text: str) -> str:
    text = _COORDINATE_TEXT_RE.sub(_round_coordinate_match, text)
    return _GEOCODE_QUERY_RE.sub(r"\1[masqué]", text)


def _as_coordinate(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError:
            return None
    return None


def redact_personal_data(value: Any, key: str = "") -> Any:
    """Arrondit les coordonnées et masque la ville recherchée, à toute profondeur.

    Les corps de requête journalisés (chaînes JSON) sont décodés puis filtrés eux aussi.
    """
    if isinstance(value, dict):
        redacted = {k: redact_personal_data(v, k) for k, v in value.items()}
        if redacted.get("path") == _GEOCODE_PATH and redacted.get("query"):
            redacted["query"] = "q=[masqué]"
        return redacted
    if isinstance(value, list):
        return [redact_personal_data(v, key) for v in value]
    if key in COORDINATE_KEYS and (coordinate := _as_coordinate(value)) is not None:
        return round(coordinate, COORDINATE_DECIMALS)
    if isinstance(value, str):
        if key == "request_body":
            try:
                decoded = json.loads(value)
            except ValueError:
                return _redact_text(value)
            return json.dumps(redact_personal_data(decoded), ensure_ascii=False)
        return _redact_text(value)
    return value


def _redact_log_line(line: str) -> str:
    try:
        payload = json.loads(line)
    except ValueError:
        return _redact_text(line)
    return json.dumps(redact_personal_data(payload), ensure_ascii=False, default=str)


class ClientLogEntry(BaseModel):
    """Événement envoyé par le navigateur (erreur JS, action UI, avertissement)."""

    timestamp_utc: str = ""
    level: str = Field(default="info", max_length=16)
    kind: str = Field(default="event", max_length=64)
    message: str = Field(default="", max_length=2000)
    context: dict[str, Any] = Field(default_factory=dict)


class ClientLogBatch(BaseModel):
    """Lot d'événements navigateur + métadonnées de session."""

    user_agent: str = Field(default="", max_length=512)
    viewport: str = Field(default="", max_length=64)
    timezone: str = Field(default="", max_length=64)
    entries: list[ClientLogEntry] = Field(default_factory=list, max_length=200)


class DiagnosticsService:
    """Enregistre l'activité backend/frontend sur disque avec rotation et génère logs.zip."""

    def __init__(self, logs_dir: Path) -> None:
        self.logs_dir = logs_dir
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        self.backend_log_path = self.logs_dir / "backend.jsonl"
        self.frontend_log_path = self.logs_dir / "frontend.jsonl"
        self._lock = threading.Lock()
        self._backend_handler = self._make_handler(self.backend_log_path, BACKEND_BACKUPS)
        self._frontend_handler = self._make_handler(self.frontend_log_path, FRONTEND_BACKUPS)

        self.log_backend_event(
            "server_init",
            version=__version__,
            python=platform.python_version(),
            os=f"{platform.system()} {platform.release()}",
        )

    @staticmethod
    def _make_handler(path: Path, backup_count: int) -> RotatingFileHandler:
        handler = RotatingFileHandler(
            path,
            maxBytes=MAX_LOG_BYTES,
            backupCount=backup_count,
            encoding="utf-8",
        )
        handler.setFormatter(logging.Formatter("%(message)s"))
        return handler

    def _emit_json(self, handler: RotatingFileHandler, payload: dict[str, Any]) -> None:
        line = json.dumps(redact_personal_data(payload), ensure_ascii=False, default=str)
        record = logging.LogRecord(
            name="astroplan.diagnostics",
            level=logging.INFO,
            pathname="",
            lineno=0,
            msg=line,
            args=(),
            exc_info=None,
        )
        with self._lock:
            handler.emit(record)

    def log_backend_event(
        self,
        kind: str,
        *,
        level: str = "info",
        **fields: Any,
    ) -> None:
        payload: dict[str, Any] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": level,
            "kind": kind,
            **fields,
        }
        self._emit_json(self._backend_handler, payload)

    def log_http_request(
        self,
        *,
        method: str,
        path: str,
        query: str,
        status_code: int,
        duration_ms: float,
        request_body: str | None = None,
        error_detail: str | None = None,
    ) -> None:
        level = "error" if status_code >= 500 else "warn" if status_code >= 400 else "info"
        payload: dict[str, Any] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": level,
            "kind": "http",
            "method": method,
            "path": path,
            "query": query,
            "status": status_code,
            "duration_ms": round(duration_ms, 1),
        }
        if request_body:
            # Filtrer avant de tronquer : un JSON coupé ne serait plus décodable (audit M2)
            redacted_body = str(redact_personal_data(request_body, "request_body"))
            payload["request_body"] = redacted_body[:MAX_BODY_CHARS]
        if error_detail:
            payload["error"] = error_detail[:MAX_BODY_CHARS]
        self._emit_json(self._backend_handler, payload)

    def record_client_batch(self, batch: ClientLogBatch) -> int:
        now_iso = datetime.now(UTC).isoformat()
        count = 0
        for entry in batch.entries:
            payload: dict[str, Any] = {
                "ts": entry.timestamp_utc or now_iso,
                "received_utc": now_iso,
                "level": entry.level,
                "kind": entry.kind,
                "message": entry.message,
                "context": entry.context,
            }
            if batch.user_agent:
                payload["user_agent"] = batch.user_agent
            if batch.viewport:
                payload["viewport"] = batch.viewport
            if batch.timezone:
                payload["timezone"] = batch.timezone
            self._emit_json(self._frontend_handler, payload)
            count += 1
        return count

    def build_logs_zip(self, container: Any) -> bytes:
        """Construit une archive ZIP autonome contenant logs, environnement et état local."""
        self.log_backend_event("logs_export_requested")
        with self._lock:
            self._backend_handler.flush()
            self._frontend_handler.flush()

        version_info = container.updater.check_version(force_refresh=False)
        env_data = {
            "exported_at_utc": datetime.now(UTC).isoformat(),
            "astroplan_version": __version__,
            "git_commit": version_info.local_commit,
            "update_status": version_info.status,
            "python_version": sys.version,
            "platform": platform.platform(),
            "machine": platform.machine(),
            "catalog_total_targets": len(container.catalog),
            "catalog_curated_targets": len(container.catalog.list_curated()),
            "sky_cache_files": sum(1 for _ in container.config.sky_cache_dir.glob("*")),
            "weather_cache_files": sum(1 for _ in container.config.weather_cache_dir.glob("*")),
        }

        sites_dump = []
        for s in container.sites.list_all():
            dumped = s.model_dump(mode="json")
            dumped["latitude_deg"] = round(float(dumped["latitude_deg"]), 1)
            dumped["longitude_deg"] = round(float(dumped["longitude_deg"]), 1)
            sites_dump.append(dumped)
        rigs_dump = [
            {
                "rig": r.model_dump(mode="json"),
                "optics": compute_optics(r).model_dump(mode="json"),
            }
            for r in container.rigs.list_all()
        ]
        sessions_dump = [
            {
                "id": s.id,
                "name": s.name,
                "night_date": s.night_date.isoformat(),
                "site_id": s.site_id,
                "rig_id": s.rig_id,
                "target_count": s.target_count,
                "targets": [sl.target.id for sl in s.plan.slots],
                "coverage_pct": s.plan.coverage_pct,
            }
            for s in container.sessions.list_all()
        ]
        projects_dump = [
            {
                "target_id": p.target_id,
                "status": p.status.value,
                "goal_hours": p.goal_hours,
                "logged_hours": round(p.total_minutes / 60.0, 2),
                "entries_count": len(p.logs),
            }
            for p in container.journal.list_projects()
        ]
        snapshot = {
            "sites": sites_dump,
            "rigs": rigs_dump,
            "saved_sessions": sessions_dump,
            "journal_projects": projects_dump,
        }

        readme = (
            "Archive de diagnostic AstroPlan\n"
            "================================\n\n"
            "Ce fichier contient uniquement des informations techniques utiles pour\n"
            "reproduire et corriger un bug :\n"
            "- environment.json    : version d'AstroPlan, OS, Python, taille des caches\n"
            "- state_snapshot.json : sites (coordonnées arrondies à 0,1°), horizons, "
            "télescopes, résumé sessions\n"
            "- logs/backend.jsonl  : requêtes API, temps de réponse et erreurs serveur\n"
            "- logs/frontend.jsonl : actions UI récentes, erreurs navigateur et crashs JS/React\n\n"
            "Aucun mot de passe n'est inclus. Dans tous les fichiers, logs compris, les "
            "coordonnées GPS sont arrondies à 0,1° (~11 km) et les villes recherchées sont "
            "masquées, pour préserver votre confidentialité.\n"
        )

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("README.txt", readme)
            zf.writestr(
                "environment.json",
                json.dumps(env_data, indent=2, ensure_ascii=False),
            )
            zf.writestr(
                "state_snapshot.json",
                json.dumps(snapshot, indent=2, ensure_ascii=False, default=str),
            )
            with self._lock:
                for log_file in sorted(self.logs_dir.glob("*.jsonl*")):
                    if log_file.is_file():
                        # Refiltrage : les lignes écrites par d'anciennes versions sont brutes.
                        lines = log_file.read_text(encoding="utf-8", errors="replace")
                        cleaned = "\n".join(_redact_log_line(ln) for ln in lines.splitlines())
                        zf.writestr(f"logs/{log_file.name}", cleaned + "\n" if cleaned else "")

        return buf.getvalue()

    def close(self) -> None:
        with self._lock:
            self._backend_handler.close()
            self._frontend_handler.close()
