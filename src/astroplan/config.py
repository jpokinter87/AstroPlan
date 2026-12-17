"""Configuration runtime d'AstroPlan."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class AppConfig:
    """Chemins de données locales et options runtime."""

    data_dir: Path
    db_path: Path
    sky_cache_dir: Path
    weather_cache_dir: Path
    logs_dir: Path
    frontend_dist_dir: Path
    # Lancé par un service (systemd, Restart=always) : s'arrêter après une mise à jour
    # réussie pour que le service relance la nouvelle version.
    restart_after_update: bool = False
    # WAL sur PC ; DELETE sur mobile, où le fichier unique est recopié dans IndexedDB.
    sqlite_journal_mode: str = "WAL"

    @classmethod
    def from_env(cls, data_dir: Path | None = None) -> AppConfig:
        base = data_dir or Path(os.environ.get("ASTROPLAN_DATA_DIR", "data"))
        base = base.resolve()
        project_root = Path(__file__).resolve().parents[2]
        return cls(
            data_dir=base,
            db_path=base / "astroplan.db",
            sky_cache_dir=base / "cache" / "sky",
            weather_cache_dir=base / "cache" / "weather",
            logs_dir=base / "logs",
            frontend_dist_dir=project_root / "frontend" / "dist",
            restart_after_update=os.environ.get("ASTROPLAN_RESTART_AFTER_UPDATE") == "1",
        )

    @classmethod
    def for_mobile(cls, data_dir: Path) -> AppConfig:
        """Application Android (Pyodide) : tout sous `data_dir`, aucune interface servie."""
        return cls(
            data_dir=data_dir,
            db_path=data_dir / "astroplan.db",
            sky_cache_dir=data_dir / "cache" / "sky",
            weather_cache_dir=data_dir / "cache" / "weather",
            logs_dir=data_dir / "logs",
            frontend_dist_dir=data_dir / "pas-d-interface",
            sqlite_journal_mode="DELETE",
        )

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.sky_cache_dir.mkdir(parents=True, exist_ok=True)
        self.weather_cache_dir.mkdir(parents=True, exist_ok=True)
        self.logs_dir.mkdir(parents=True, exist_ok=True)
