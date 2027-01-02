"""Gestion de la base de données SQLite locale et initialisation du schéma."""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS sites (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    latitude_deg REAL NOT NULL,
    longitude_deg REAL NOT NULL,
    elevation_m REAL NOT NULL DEFAULT 0.0,
    timezone TEXT NOT NULL DEFAULT 'Europe/Paris',
    bortle_class INTEGER NOT NULL DEFAULT 5,
    min_useful_altitude_deg REAL NOT NULL DEFAULT 20.0,
    horizon_json TEXT NOT NULL DEFAULT '[]',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rigs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'refractor',
    focal_length_mm REAL NOT NULL,
    aperture_mm REAL NOT NULL,
    reducer_factor REAL NOT NULL DEFAULT 1.0,
    camera_name TEXT NOT NULL DEFAULT '',
    sensor_width_mm REAL NOT NULL,
    sensor_height_mm REAL NOT NULL,
    pixel_size_um REAL NOT NULL,
    sensor_type TEXT NOT NULL DEFAULT 'OSC',
    allow_camera_rotation INTEGER NOT NULL DEFAULT 1,
    owned_filters_json TEXT NOT NULL DEFAULT '[]',
    mosaic_overlap_pct REAL NOT NULL DEFAULT 15.0,
    max_mosaic_panels INTEGER NOT NULL DEFAULT 4,
    max_wind_kmh REAL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

-- Orientation du capteur choisie pour une cible avec un rig donné (absente = Auto)
CREATE TABLE IF NOT EXISTS framing_orientations (
    rig_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    camera_pa_deg REAL NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (rig_id, target_id),
    FOREIGN KEY (rig_id) REFERENCES rigs(id) ON DELETE CASCADE
);

-- Centre de cadrage décentré choisi pour une cible avec un rig donné (absent = centré sur la cible)
CREATE TABLE IF NOT EXISTS framing_centers (
    rig_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    center_ra_deg REAL NOT NULL,
    center_dec_deg REAL NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (rig_id, target_id),
    FOREIGN KEY (rig_id) REFERENCES rigs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saved_sessions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    night_date TEXT NOT NULL,
    site_id TEXT NOT NULL,
    rig_id TEXT NOT NULL,
    target_count INTEGER NOT NULL,
    twilight_mode TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS observation_projects (
    target_id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'todo',
    goal_hours REAL NOT NULL DEFAULT 4.0,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS observation_logs (
    id TEXT PRIMARY KEY,
    target_id TEXT NOT NULL,
    session_date TEXT NOT NULL,
    site_id TEXT,
    rig_id TEXT,
    filter_used TEXT NOT NULL DEFAULT 'NONE',
    exposure_count INTEGER NOT NULL,
    sub_exposure_sec REAL NOT NULL,
    total_minutes REAL NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (target_id) REFERENCES observation_projects(target_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS custom_targets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    object_type TEXT NOT NULL DEFAULT 'MIX',
    constellation TEXT NOT NULL DEFAULT '',
    ra_deg REAL NOT NULL,
    dec_deg REAL NOT NULL,
    major_axis_arcmin REAL NOT NULL DEFAULT 15.0,
    minor_axis_arcmin REAL NOT NULL DEFAULT 15.0,
    position_angle_deg REAL,
    magnitude REAL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comets (
    id TEXT PRIMARY KEY,
    designation TEXT NOT NULL,
    name TEXT NOT NULL,
    perihelion_year INTEGER NOT NULL,
    perihelion_month INTEGER NOT NULL,
    perihelion_day REAL NOT NULL,
    q_au REAL NOT NULL,
    eccentricity REAL NOT NULL,
    arg_perihelion_deg REAL NOT NULL,
    asc_node_deg REAL NOT NULL,
    inclination_deg REAL NOT NULL,
    abs_mag REAL NOT NULL DEFAULT 10.0,
    slope_param REAL NOT NULL DEFAULT 4.0,
    updated_at TEXT NOT NULL
);
"""


SCHEMA_VERSION = 1


class Database:
    """Wrapper léger autour de sqlite3 avec mode WAL, clés étrangères et version de schéma."""

    def __init__(self, db_path: Path, journal_mode: str = "WAL") -> None:
        self.db_path = db_path
        self.journal_mode = journal_mode
        self._local = threading.local()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        shared = getattr(self._local, "conn", None)
        if shared is not None:
            # Dans `transaction()` : la validation (ou l'annulation) se fait à sa sortie.
            yield shared
            return
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute(f"PRAGMA journal_mode = {self.journal_mode}")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    @contextmanager
    def transaction(self) -> Iterator[None]:
        """Regroupe les écritures du fil courant en une seule transaction (tout ou rien)."""
        with self.connect() as conn:
            self._local.conn = conn
            try:
                yield
            finally:
                self._local.conn = None

    def init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(SCHEMA_SQL)
            # Migration douce : ajouter max_wind_kmh aux bases créées avant la v0.65.0
            rig_cols = {row["name"] for row in conn.execute("PRAGMA table_info(rigs)").fetchall()}
            if "max_wind_kmh" not in rig_cols:
                conn.execute("ALTER TABLE rigs ADD COLUMN max_wind_kmh REAL")
            current_ver = int(conn.execute("PRAGMA user_version").fetchone()[0])
            if current_ver < SCHEMA_VERSION:
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
