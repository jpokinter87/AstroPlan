"""Repositories SQLite pour Sites, Rigs, Sessions sauvegardées et Journal multi-nuits."""

from __future__ import annotations

import json
import sqlite3
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime
from functools import lru_cache
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from astroplan.domain.comets import CometElements
from astroplan.domain.horizon import normalize_horizon
from astroplan.domain.models import (
    FilterCode,
    HorizonPoint,
    NightPlan,
    ObjectType,
    ObservationLog,
    ObservationProject,
    ProjectStatus,
    Rig,
    RigCategory,
    SensorType,
    Site,
    Target,
    TwilightMode,
)
from astroplan.storage.database import Database

TimezoneResolver = Callable[[float, float], str | None]

# Résolveur de remplacement (mobile : timezonefinder ne fonctionne pas dans Pyodide).
_timezone_resolver: TimezoneResolver | None = None


def set_timezone_resolver(resolver: TimezoneResolver | None) -> None:
    global _timezone_resolver
    _timezone_resolver = resolver


@lru_cache(maxsize=1)
def _timezonefinder_resolver() -> TimezoneResolver:
    from timezonefinder import TimezoneFinder  # importé à la demande : absent sur mobile

    finder = TimezoneFinder()
    return lambda lat, lng: finder.timezone_at(lat=lat, lng=lng)


def detect_timezone(latitude_deg: float, longitude_deg: float) -> str:
    resolver = _timezone_resolver or _timezonefinder_resolver()
    return resolver(latitude_deg, longitude_deg) or "UTC"


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


class SavedSession(BaseModel):
    id: str = ""
    name: str
    night_date: date
    site_id: str
    rig_id: str
    target_count: int = Field(ge=1, le=4)
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL
    plan: NightPlan
    notes: str = ""
    created_at: str = ""


def _ensure_one_default(conn: sqlite3.Connection, table: str) -> None:
    """Garantit qu'au moins une ligne reste `is_default = 1` tant que la table est non vide."""
    has_default = conn.execute(f"SELECT 1 FROM {table} WHERE is_default = 1 LIMIT 1").fetchone()
    if has_default is None:
        first = conn.execute(f"SELECT id FROM {table} ORDER BY name ASC LIMIT 1").fetchone()
        if first is not None:
            conn.execute(f"UPDATE {table} SET is_default = 1 WHERE id = ?", (first["id"],))


class SiteRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _from_row(row: sqlite3.Row) -> Site:
        raw_pts: list[dict[str, Any]] = json.loads(row["horizon_json"])
        pts = [HorizonPoint.model_validate(p) for p in raw_pts]
        return Site(
            id=row["id"],
            name=row["name"],
            latitude_deg=row["latitude_deg"],
            longitude_deg=row["longitude_deg"],
            elevation_m=row["elevation_m"],
            timezone=row["timezone"],
            bortle_class=row["bortle_class"],
            min_useful_altitude_deg=row["min_useful_altitude_deg"],
            horizon_points=normalize_horizon(pts),
            is_default=bool(row["is_default"]),
        )

    def list_all(self) -> list[Site]:
        with self.db.connect() as conn:
            rows = conn.execute("SELECT * FROM sites ORDER BY is_default DESC, name ASC").fetchall()
            return [self._from_row(r) for r in rows]

    def get(self, site_id: str) -> Site | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
            return self._from_row(row) if row else None

    def create(self, site: Site) -> Site:
        site_id = str(uuid.uuid4())[:8]
        tz = site.timezone or detect_timezone(site.latitude_deg, site.longitude_deg)
        norm_pts = normalize_horizon(site.horizon_points)
        horizon_json = json.dumps([p.model_dump() for p in norm_pts])

        with self.db.connect() as conn:
            if site.is_default:
                conn.execute("UPDATE sites SET is_default = 0")
            else:
                count = conn.execute("SELECT COUNT(*) FROM sites").fetchone()[0]
                if count == 0:
                    site = site.model_copy(update={"is_default": True})
            conn.execute(
                """
                INSERT INTO sites (
                    id, name, latitude_deg, longitude_deg, elevation_m, timezone,
                    bortle_class, min_useful_altitude_deg, horizon_json, is_default, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    site_id,
                    site.name,
                    site.latitude_deg,
                    site.longitude_deg,
                    site.elevation_m,
                    tz,
                    site.bortle_class,
                    site.min_useful_altitude_deg,
                    horizon_json,
                    int(site.is_default),
                    _now_iso(),
                ),
            )
        created = self.get(site_id)
        assert created is not None
        return created

    def update(self, site_id: str, site: Site) -> Site | None:
        if self.get(site_id) is None:
            return None
        tz = site.timezone or detect_timezone(site.latitude_deg, site.longitude_deg)
        norm_pts = normalize_horizon(site.horizon_points)
        horizon_json = json.dumps([p.model_dump() for p in norm_pts])

        with self.db.connect() as conn:
            total_sites = conn.execute("SELECT COUNT(*) FROM sites").fetchone()[0]
            effective_default = site.is_default or total_sites == 1
            if effective_default:
                conn.execute("UPDATE sites SET is_default = 0")
            conn.execute(
                """
                UPDATE sites SET
                    name = ?, latitude_deg = ?, longitude_deg = ?, elevation_m = ?,
                    timezone = ?, bortle_class = ?, min_useful_altitude_deg = ?,
                    horizon_json = ?, is_default = ?
                WHERE id = ?
                """,
                (
                    site.name,
                    site.latitude_deg,
                    site.longitude_deg,
                    site.elevation_m,
                    tz,
                    site.bortle_class,
                    site.min_useful_altitude_deg,
                    horizon_json,
                    int(effective_default),
                    site_id,
                ),
            )
            _ensure_one_default(conn, "sites")
        return self.get(site_id)

    def upsert(self, site: Site) -> None:
        """Crée ou remplace le site `site.id` (import), sans toucher au site par défaut."""
        tz = site.timezone or detect_timezone(site.latitude_deg, site.longitude_deg)
        horizon_json = json.dumps([p.model_dump() for p in normalize_horizon(site.horizon_points)])
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO sites (
                    id, name, latitude_deg, longitude_deg, elevation_m, timezone,
                    bortle_class, min_useful_altitude_deg, horizon_json, is_default, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                ON CONFLICT (id) DO UPDATE SET
                    name = excluded.name, latitude_deg = excluded.latitude_deg,
                    longitude_deg = excluded.longitude_deg, elevation_m = excluded.elevation_m,
                    timezone = excluded.timezone, bortle_class = excluded.bortle_class,
                    min_useful_altitude_deg = excluded.min_useful_altitude_deg,
                    horizon_json = excluded.horizon_json
                """,
                (
                    site.id,
                    site.name,
                    site.latitude_deg,
                    site.longitude_deg,
                    site.elevation_m,
                    tz,
                    site.bortle_class,
                    site.min_useful_altitude_deg,
                    horizon_json,
                    _now_iso(),
                ),
            )
            _ensure_one_default(conn, "sites")

    def set_default(self, site_id: str) -> Site | None:
        if self.get(site_id) is None:
            return None
        with self.db.connect() as conn:
            conn.execute("UPDATE sites SET is_default = 0")
            conn.execute("UPDATE sites SET is_default = 1 WHERE id = ?", (site_id,))
        return self.get(site_id)

    def delete(self, site_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM sites WHERE id = ?", (site_id,))
            if cur.rowcount > 0:
                _ensure_one_default(conn, "sites")
            return cur.rowcount > 0


class RigRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _from_row(row: sqlite3.Row) -> Rig:
        raw_filters: list[str] = json.loads(row["owned_filters_json"])
        filters = [FilterCode(f) for f in raw_filters]
        return Rig(
            id=row["id"],
            name=row["name"],
            category=RigCategory(row["category"]),
            focal_length_mm=row["focal_length_mm"],
            aperture_mm=row["aperture_mm"],
            reducer_factor=row["reducer_factor"],
            camera_name=row["camera_name"],
            sensor_width_mm=row["sensor_width_mm"],
            sensor_height_mm=row["sensor_height_mm"],
            pixel_size_um=row["pixel_size_um"],
            sensor_type=SensorType(row["sensor_type"]),
            allow_camera_rotation=bool(row["allow_camera_rotation"]),
            owned_filters=filters,
            mosaic_overlap_pct=row["mosaic_overlap_pct"],
            max_mosaic_panels=row["max_mosaic_panels"],
            max_wind_kmh=(float(row["max_wind_kmh"]) if row["max_wind_kmh"] is not None else None),
            is_default=bool(row["is_default"]),
        )

    def list_all(self) -> list[Rig]:
        with self.db.connect() as conn:
            rows = conn.execute("SELECT * FROM rigs ORDER BY is_default DESC, name ASC").fetchall()
            return [self._from_row(r) for r in rows]

    def get(self, rig_id: str) -> Rig | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM rigs WHERE id = ?", (rig_id,)).fetchone()
            return self._from_row(row) if row else None

    def create(self, rig: Rig) -> Rig:
        rig_id = str(uuid.uuid4())[:8]
        filters_json = json.dumps([f.value for f in rig.owned_filters])
        with self.db.connect() as conn:
            if rig.is_default:
                conn.execute("UPDATE rigs SET is_default = 0")
            else:
                count = conn.execute("SELECT COUNT(*) FROM rigs").fetchone()[0]
                if count == 0:
                    rig = rig.model_copy(update={"is_default": True})
            conn.execute(
                """
                INSERT INTO rigs (
                    id, name, category, focal_length_mm, aperture_mm, reducer_factor,
                    camera_name, sensor_width_mm, sensor_height_mm, pixel_size_um,
                    sensor_type, allow_camera_rotation, owned_filters_json,
                    mosaic_overlap_pct, max_mosaic_panels, max_wind_kmh, is_default, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rig_id,
                    rig.name,
                    rig.category.value,
                    rig.focal_length_mm,
                    rig.aperture_mm,
                    rig.reducer_factor,
                    rig.camera_name,
                    rig.sensor_width_mm,
                    rig.sensor_height_mm,
                    rig.pixel_size_um,
                    rig.sensor_type.value,
                    int(rig.allow_camera_rotation),
                    filters_json,
                    rig.mosaic_overlap_pct,
                    rig.max_mosaic_panels,
                    rig.max_wind_kmh,
                    int(rig.is_default),
                    _now_iso(),
                ),
            )
        created = self.get(rig_id)
        assert created is not None
        return created

    def update(self, rig_id: str, rig: Rig) -> Rig | None:
        if self.get(rig_id) is None:
            return None
        filters_json = json.dumps([f.value for f in rig.owned_filters])
        with self.db.connect() as conn:
            if rig.is_default:
                conn.execute("UPDATE rigs SET is_default = 0")
            conn.execute(
                """
                UPDATE rigs SET
                    name = ?, category = ?, focal_length_mm = ?, aperture_mm = ?,
                    reducer_factor = ?, camera_name = ?, sensor_width_mm = ?,
                    sensor_height_mm = ?, pixel_size_um = ?, sensor_type = ?,
                    allow_camera_rotation = ?, owned_filters_json = ?,
                    mosaic_overlap_pct = ?, max_mosaic_panels = ?, max_wind_kmh = ?, is_default = ?
                WHERE id = ?
                """,
                (
                    rig.name,
                    rig.category.value,
                    rig.focal_length_mm,
                    rig.aperture_mm,
                    rig.reducer_factor,
                    rig.camera_name,
                    rig.sensor_width_mm,
                    rig.sensor_height_mm,
                    rig.pixel_size_um,
                    rig.sensor_type.value,
                    int(rig.allow_camera_rotation),
                    filters_json,
                    rig.mosaic_overlap_pct,
                    rig.max_mosaic_panels,
                    rig.max_wind_kmh,
                    int(rig.is_default),
                    rig_id,
                ),
            )
            _ensure_one_default(conn, "rigs")
        return self.get(rig_id)

    def delete(self, rig_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM rigs WHERE id = ?", (rig_id,))
            if cur.rowcount > 0:
                _ensure_one_default(conn, "rigs")
            return cur.rowcount > 0

    def upsert(self, rig: Rig) -> None:
        """Crée ou remplace le rig `rig.id` (import), sans toucher au rig par défaut."""
        filters_json = json.dumps([f.value for f in rig.owned_filters])
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO rigs (
                    id, name, category, focal_length_mm, aperture_mm, reducer_factor,
                    camera_name, sensor_width_mm, sensor_height_mm, pixel_size_um,
                    sensor_type, allow_camera_rotation, owned_filters_json,
                    mosaic_overlap_pct, max_mosaic_panels, max_wind_kmh, is_default, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                ON CONFLICT (id) DO UPDATE SET
                    name = excluded.name, category = excluded.category,
                    focal_length_mm = excluded.focal_length_mm,
                    aperture_mm = excluded.aperture_mm, reducer_factor = excluded.reducer_factor,
                    camera_name = excluded.camera_name,
                    sensor_width_mm = excluded.sensor_width_mm,
                    sensor_height_mm = excluded.sensor_height_mm,
                    pixel_size_um = excluded.pixel_size_um, sensor_type = excluded.sensor_type,
                    allow_camera_rotation = excluded.allow_camera_rotation,
                    owned_filters_json = excluded.owned_filters_json,
                    mosaic_overlap_pct = excluded.mosaic_overlap_pct,
                    max_mosaic_panels = excluded.max_mosaic_panels,
                    max_wind_kmh = excluded.max_wind_kmh
                """,
                (
                    rig.id,
                    rig.name,
                    rig.category.value,
                    rig.focal_length_mm,
                    rig.aperture_mm,
                    rig.reducer_factor,
                    rig.camera_name,
                    rig.sensor_width_mm,
                    rig.sensor_height_mm,
                    rig.pixel_size_um,
                    rig.sensor_type.value,
                    int(rig.allow_camera_rotation),
                    filters_json,
                    rig.mosaic_overlap_pct,
                    rig.max_mosaic_panels,
                    rig.max_wind_kmh,
                    _now_iso(),
                ),
            )
            _ensure_one_default(conn, "rigs")

    def set_default(self, rig_id: str) -> Rig | None:
        if self.get(rig_id) is None:
            return None
        with self.db.connect() as conn:
            conn.execute("UPDATE rigs SET is_default = 0")
            conn.execute("UPDATE rigs SET is_default = 1 WHERE id = ?", (rig_id,))
        return self.get(rig_id)

    def get_camera_pa(self, rig_id: str, target_id: str) -> float | None:
        """Angle du capteur mémorisé pour une cible avec ce rig (None = Auto)."""
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT camera_pa_deg FROM framing_orientations WHERE rig_id = ? AND target_id = ?",
                (rig_id, target_id),
            ).fetchone()
            return float(row["camera_pa_deg"]) if row else None

    def camera_pa_map(self, rig_id: str) -> dict[str, float]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT target_id, camera_pa_deg FROM framing_orientations WHERE rig_id = ?",
                (rig_id,),
            ).fetchall()
            return {r["target_id"]: float(r["camera_pa_deg"]) for r in rows}

    def list_camera_pa(self) -> list[tuple[str, str, float]]:
        """Toutes les orientations mémorisées : (rig_id, target_id, angle)."""
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT rig_id, target_id, camera_pa_deg FROM framing_orientations "
                "ORDER BY rig_id, target_id"
            ).fetchall()
            return [(r["rig_id"], r["target_id"], float(r["camera_pa_deg"])) for r in rows]

    def set_camera_pa(self, rig_id: str, target_id: str, camera_pa_deg: float) -> None:
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO framing_orientations (rig_id, target_id, camera_pa_deg, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (rig_id, target_id) DO UPDATE SET
                    camera_pa_deg = excluded.camera_pa_deg, updated_at = excluded.updated_at
                """,
                (rig_id, target_id, camera_pa_deg, _now_iso()),
            )

    def clear_camera_pa(self, rig_id: str, target_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute(
                "DELETE FROM framing_orientations WHERE rig_id = ? AND target_id = ?",
                (rig_id, target_id),
            )
            return cur.rowcount > 0

    def get_framing_center(self, rig_id: str, target_id: str) -> tuple[float, float] | None:
        """Centre de cadrage décentré (AD, Déc J2000) pour un rig + cible, ou None."""
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT center_ra_deg, center_dec_deg FROM framing_centers "
                "WHERE rig_id = ? AND target_id = ?",
                (rig_id, target_id),
            ).fetchone()
            return (float(row["center_ra_deg"]), float(row["center_dec_deg"])) if row else None

    def framing_center_map(self, rig_id: str) -> dict[str, tuple[float, float]]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT target_id, center_ra_deg, center_dec_deg FROM framing_centers "
                "WHERE rig_id = ?",
                (rig_id,),
            ).fetchall()
            return {
                r["target_id"]: (float(r["center_ra_deg"]), float(r["center_dec_deg"]))
                for r in rows
            }

    def set_framing_center(
        self, rig_id: str, target_id: str, center_ra_deg: float, center_dec_deg: float
    ) -> None:
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO framing_centers (
                    rig_id, target_id, center_ra_deg, center_dec_deg, updated_at
                )
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (rig_id, target_id) DO UPDATE SET
                    center_ra_deg = excluded.center_ra_deg,
                    center_dec_deg = excluded.center_dec_deg,
                    updated_at = excluded.updated_at
                """,
                (rig_id, target_id, center_ra_deg % 360.0, center_dec_deg, _now_iso()),
            )

    def clear_framing_center(self, rig_id: str, target_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute(
                "DELETE FROM framing_centers WHERE rig_id = ? AND target_id = ?",
                (rig_id, target_id),
            )
            return cur.rowcount > 0


class SessionRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _from_row(row: sqlite3.Row) -> SavedSession:
        return SavedSession(
            id=row["id"],
            name=row["name"],
            night_date=date.fromisoformat(row["night_date"]),
            site_id=row["site_id"],
            rig_id=row["rig_id"],
            target_count=row["target_count"],
            twilight_mode=TwilightMode(row["twilight_mode"]),
            plan=NightPlan.model_validate_json(row["plan_json"]),
            notes=row["notes"],
            created_at=row["created_at"],
        )

    @staticmethod
    def _try_from_row(row: sqlite3.Row) -> SavedSession | None:
        try:
            return SessionRepository._from_row(row)
        except (ValidationError, ValueError, KeyError):
            return None

    def list_all(self) -> list[SavedSession]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM saved_sessions ORDER BY night_date DESC, created_at DESC"
            ).fetchall()
            out: list[SavedSession] = []
            for r in rows:
                parsed = self._try_from_row(r)
                if parsed is not None:
                    out.append(parsed)
            return out

    def get(self, session_id: str) -> SavedSession | None:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM saved_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            return self._try_from_row(row) if row else None

    def create(self, session: SavedSession) -> SavedSession:
        sid = str(uuid.uuid4())[:8]
        now = _now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO saved_sessions (
                    id, name, night_date, site_id, rig_id, target_count,
                    twilight_mode, plan_json, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sid,
                    session.name,
                    session.night_date.isoformat(),
                    session.site_id,
                    session.rig_id,
                    session.target_count,
                    session.twilight_mode.value,
                    session.plan.model_dump_json(),
                    session.notes,
                    now,
                ),
            )
        created = self.get(sid)
        assert created is not None
        return created

    def delete(self, session_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM saved_sessions WHERE id = ?", (session_id,))
            return cur.rowcount > 0


class JournalRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    def _hydrate_project(self, conn: sqlite3.Connection, row: sqlite3.Row) -> ObservationProject:
        tid = str(row["target_id"])
        log_rows = conn.execute(
            "SELECT * FROM observation_logs WHERE target_id = ? "
            "ORDER BY session_date DESC, created_at DESC",
            (tid,),
        ).fetchall()
        logs: list[ObservationLog] = []
        by_filter: dict[str, float] = {}
        total_min = 0.0
        for lr in log_rows:
            log = ObservationLog(
                id=lr["id"],
                target_id=lr["target_id"],
                session_date=date.fromisoformat(lr["session_date"]),
                site_id=lr["site_id"],
                rig_id=lr["rig_id"],
                filter_used=FilterCode(lr["filter_used"]),
                exposure_count=lr["exposure_count"],
                sub_exposure_sec=lr["sub_exposure_sec"],
                total_minutes=lr["total_minutes"],
                notes=lr["notes"],
            )
            logs.append(log)
            total_min += log.total_minutes
            by_filter[log.filter_used.value] = round(
                by_filter.get(log.filter_used.value, 0.0) + log.total_minutes, 1
            )

        goal_hours = float(row["goal_hours"])
        progress = (
            min(100.0, round((total_min / (goal_hours * 60.0)) * 100.0, 1))
            if goal_hours > 0
            else 0.0
        )
        return ObservationProject(
            target_id=tid,
            status=ProjectStatus(row["status"]),
            goal_hours=goal_hours,
            notes=row["notes"],
            total_minutes=round(total_min, 1),
            progress_pct=progress,
            minutes_by_filter=by_filter,
            logs=logs,
        )

    def list_projects(self, status: ProjectStatus | None = None) -> list[ObservationProject]:
        with self.db.connect() as conn:
            if status is not None:
                rows = conn.execute(
                    "SELECT * FROM observation_projects WHERE status = ? ORDER BY updated_at DESC",
                    (status.value,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM observation_projects ORDER BY updated_at DESC"
                ).fetchall()
            return [self._hydrate_project(conn, r) for r in rows]

    def get_project(self, target_id: str) -> ObservationProject | None:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM observation_projects WHERE target_id = ?",
                (target_id.upper(),),
            ).fetchone()
            return self._hydrate_project(conn, row) if row else None

    def upsert_project(
        self,
        target_id: str,
        status: ProjectStatus = ProjectStatus.TODO,
        goal_hours: float = 4.0,
        notes: str = "",
    ) -> ObservationProject:
        tid = target_id.upper()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO observation_projects (target_id, status, goal_hours, notes, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(target_id) DO UPDATE SET
                    status = excluded.status,
                    goal_hours = excluded.goal_hours,
                    notes = excluded.notes,
                    updated_at = excluded.updated_at
                """,
                (tid, status.value, goal_hours, notes, _now_iso()),
            )
        proj = self.get_project(tid)
        assert proj is not None
        return proj

    def delete_project(self, target_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute(
                "DELETE FROM observation_projects WHERE target_id = ?", (target_id.upper(),)
            )
            return cur.rowcount > 0

    def add_log(self, log: ObservationLog) -> ObservationProject:
        tid = log.target_id.upper()
        lid = str(uuid.uuid4())[:8]
        total_min = round((log.exposure_count * log.sub_exposure_sec) / 60.0, 2)

        with self.db.connect() as conn:
            existing = conn.execute(
                "SELECT status FROM observation_projects WHERE target_id = ?", (tid,)
            ).fetchone()
            if existing is None:
                conn.execute(
                    """
                    INSERT INTO observation_projects (
                        target_id, status, goal_hours, notes, updated_at
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    (tid, ProjectStatus.IN_PROGRESS.value, 4.0, "", _now_iso()),
                )
            elif existing["status"] == ProjectStatus.TODO.value:
                conn.execute(
                    "UPDATE observation_projects SET status = ?, updated_at = ? "
                    "WHERE target_id = ?",
                    (ProjectStatus.IN_PROGRESS.value, _now_iso(), tid),
                )
            else:
                conn.execute(
                    "UPDATE observation_projects SET updated_at = ? WHERE target_id = ?",
                    (_now_iso(), tid),
                )

            conn.execute(
                """
                INSERT INTO observation_logs (
                    id, target_id, session_date, site_id, rig_id, filter_used,
                    exposure_count, sub_exposure_sec, total_minutes, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    lid,
                    tid,
                    log.session_date.isoformat(),
                    log.site_id,
                    log.rig_id,
                    log.filter_used.value,
                    log.exposure_count,
                    log.sub_exposure_sec,
                    total_min,
                    log.notes,
                    _now_iso(),
                ),
            )
        proj = self.get_project(tid)
        assert proj is not None
        return proj

    def delete_log(self, log_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM observation_logs WHERE id = ?", (log_id,))
            return cur.rowcount > 0

    def status_map(self) -> dict[str, tuple[ProjectStatus, float]]:
        """Retourne `{target_id: (status, logged_hours)}` pour alimenter le planificateur."""
        projects = self.list_projects()
        return {p.target_id: (p.status, round(p.total_minutes / 60.0, 2)) for p in projects}

    def minutes_by_filter_map(self) -> dict[str, dict[str, float]]:
        """Retourne `{target_id: {filter_code: minutes}}` pour guider la répartition par filtre."""
        projects = self.list_projects()
        return {p.target_id: dict(p.minutes_by_filter) for p in projects if p.minutes_by_filter}


class CustomTarget(BaseModel):
    """Cible personnalisée enregistrée localement (AD/Déc J2000)."""

    id: str = ""
    name: str = Field(min_length=1, max_length=80)
    object_type: ObjectType = ObjectType.MIX
    constellation: str = Field(default="", max_length=16)
    ra_deg: float = Field(ge=0.0, lt=360.0, allow_inf_nan=False)
    dec_deg: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    major_axis_arcmin: float = Field(default=15.0, gt=0.0, le=720.0, allow_inf_nan=False)
    minor_axis_arcmin: float = Field(default=15.0, gt=0.0, le=720.0, allow_inf_nan=False)
    position_angle_deg: float | None = Field(default=None, ge=0.0, lt=360.0, allow_inf_nan=False)
    magnitude: float | None = Field(default=None, ge=-30.0, le=30.0, allow_inf_nan=False)
    notes: str = Field(default="", max_length=500)
    created_at: str = ""

    def to_target(self) -> Target:
        major = max(self.major_axis_arcmin, self.minor_axis_arcmin)
        minor = min(self.major_axis_arcmin, self.minor_axis_arcmin)
        desc = self.notes.strip() or f"Cible personnalisée ({self.name})."
        return Target(
            id=self.id,
            catalog_ids=[self.id, self.name],
            common_name_fr=self.name,
            constellation=self.constellation.strip(),
            ra_deg=self.ra_deg,
            dec_deg=self.dec_deg,
            major_axis_arcmin=major,
            minor_axis_arcmin=minor,
            position_angle_deg=self.position_angle_deg,
            magnitude=self.magnitude,
            object_type=self.object_type,
            description_fr=desc,
        )


class CustomTargetRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _from_row(row: sqlite3.Row) -> CustomTarget:
        return CustomTarget(
            id=row["id"],
            name=row["name"],
            object_type=ObjectType(row["object_type"]),
            constellation=row["constellation"],
            ra_deg=float(row["ra_deg"]),
            dec_deg=float(row["dec_deg"]),
            major_axis_arcmin=float(row["major_axis_arcmin"]),
            minor_axis_arcmin=float(row["minor_axis_arcmin"]),
            position_angle_deg=(
                float(row["position_angle_deg"]) if row["position_angle_deg"] is not None else None
            ),
            magnitude=float(row["magnitude"]) if row["magnitude"] is not None else None,
            notes=row["notes"],
            created_at=row["created_at"],
        )

    def list_all(self) -> list[CustomTarget]:
        with self.db.connect() as conn:
            rows = conn.execute("SELECT * FROM custom_targets ORDER BY name ASC").fetchall()
            return [self._from_row(r) for r in rows]

    def get(self, target_id: str) -> CustomTarget | None:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM custom_targets WHERE UPPER(id) = UPPER(?)", (target_id.strip(),)
            ).fetchone()
            return self._from_row(row) if row else None

    def create(self, custom: CustomTarget) -> CustomTarget:
        cid = f"PERSO_{str(uuid.uuid4())[:6].upper()}"
        created_at = _now_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO custom_targets (
                    id, name, object_type, constellation, ra_deg, dec_deg,
                    major_axis_arcmin, minor_axis_arcmin, position_angle_deg,
                    magnitude, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cid,
                    custom.name.strip(),
                    custom.object_type.value,
                    custom.constellation.strip(),
                    custom.ra_deg,
                    custom.dec_deg,
                    custom.major_axis_arcmin,
                    custom.minor_axis_arcmin,
                    custom.position_angle_deg,
                    custom.magnitude,
                    custom.notes.strip(),
                    created_at,
                ),
            )
        created = self.get(cid)
        assert created is not None
        return created

    def update(self, target_id: str, custom: CustomTarget) -> CustomTarget | None:
        existing = self.get(target_id)
        if existing is None:
            return None
        with self.db.connect() as conn:
            conn.execute(
                """
                UPDATE custom_targets SET
                    name = ?, object_type = ?, constellation = ?, ra_deg = ?, dec_deg = ?,
                    major_axis_arcmin = ?, minor_axis_arcmin = ?, position_angle_deg = ?,
                    magnitude = ?, notes = ?
                WHERE id = ?
                """,
                (
                    custom.name.strip(),
                    custom.object_type.value,
                    custom.constellation.strip(),
                    custom.ra_deg,
                    custom.dec_deg,
                    custom.major_axis_arcmin,
                    custom.minor_axis_arcmin,
                    custom.position_angle_deg,
                    custom.magnitude,
                    custom.notes.strip(),
                    existing.id,
                ),
            )
        return self.get(existing.id)

    def delete(self, target_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute(
                "DELETE FROM custom_targets WHERE UPPER(id) = UPPER(?)", (target_id.strip(),)
            )
            return cur.rowcount > 0


class CometRepository:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _from_row(row: sqlite3.Row) -> CometElements:
        return CometElements(
            id=row["id"],
            designation=row["designation"],
            name=row["name"],
            perihelion_year=int(row["perihelion_year"]),
            perihelion_month=int(row["perihelion_month"]),
            perihelion_day=float(row["perihelion_day"]),
            q_au=float(row["q_au"]),
            eccentricity=float(row["eccentricity"]),
            arg_perihelion_deg=float(row["arg_perihelion_deg"]),
            asc_node_deg=float(row["asc_node_deg"]),
            inclination_deg=float(row["inclination_deg"]),
            abs_mag=float(row["abs_mag"]),
            slope_param=float(row["slope_param"]),
            updated_at=row["updated_at"],
        )

    def list_all(self) -> list[CometElements]:
        with self.db.connect() as conn:
            rows = conn.execute("SELECT * FROM comets ORDER BY abs_mag ASC, name ASC").fetchall()
            return [self._from_row(r) for r in rows]

    def get(self, comet_id: str) -> CometElements | None:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM comets WHERE UPPER(id) = UPPER(?) OR UPPER(designation) = UPPER(?)",
                (comet_id.strip(), comet_id.strip()),
            ).fetchone()
            return self._from_row(row) if row else None

    def last_updated_at(self) -> str | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT MAX(updated_at) AS ts FROM comets").fetchone()
            return str(row["ts"]) if row and row["ts"] else None

    def replace_all(self, comets: list[CometElements]) -> int:
        ts = _now_iso()
        with self.db.connect() as conn:
            conn.execute("DELETE FROM comets")
            conn.executemany(
                """
                INSERT INTO comets (
                    id, designation, name, perihelion_year, perihelion_month, perihelion_day,
                    q_au, eccentricity, arg_perihelion_deg, asc_node_deg, inclination_deg,
                    abs_mag, slope_param, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        c.id,
                        c.designation,
                        c.name,
                        c.perihelion_year,
                        c.perihelion_month,
                        c.perihelion_day,
                        c.q_au,
                        c.eccentricity,
                        c.arg_perihelion_deg,
                        c.asc_node_deg,
                        c.inclination_deg,
                        c.abs_mag,
                        c.slope_param,
                        c.updated_at or ts,
                    )
                    for c in comets
                ],
            )
        return len(comets)

    def upsert_many(self, comets: list[CometElements]) -> int:
        ts = _now_iso()
        with self.db.connect() as conn:
            conn.executemany(
                """
                INSERT INTO comets (
                    id, designation, name, perihelion_year, perihelion_month, perihelion_day,
                    q_au, eccentricity, arg_perihelion_deg, asc_node_deg, inclination_deg,
                    abs_mag, slope_param, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET
                    designation = excluded.designation,
                    name = excluded.name,
                    perihelion_year = excluded.perihelion_year,
                    perihelion_month = excluded.perihelion_month,
                    perihelion_day = excluded.perihelion_day,
                    q_au = excluded.q_au,
                    eccentricity = excluded.eccentricity,
                    arg_perihelion_deg = excluded.arg_perihelion_deg,
                    asc_node_deg = excluded.asc_node_deg,
                    inclination_deg = excluded.inclination_deg,
                    abs_mag = excluded.abs_mag,
                    slope_param = excluded.slope_param,
                    updated_at = excluded.updated_at
                """,
                [
                    (
                        c.id,
                        c.designation,
                        c.name,
                        c.perihelion_year,
                        c.perihelion_month,
                        c.perihelion_day,
                        c.q_au,
                        c.eccentricity,
                        c.arg_perihelion_deg,
                        c.asc_node_deg,
                        c.inclination_deg,
                        c.abs_mag,
                        c.slope_param,
                        c.updated_at or ts,
                    )
                    for c in comets
                ],
            )
        return len(comets)

    def delete(self, comet_id: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM comets WHERE UPPER(id) = UPPER(?)", (comet_id.strip(),))
            return cur.rowcount > 0

    def clear(self) -> int:
        with self.db.connect() as conn:
            cur = conn.execute("DELETE FROM comets")
            return cur.rowcount


def seed_starter_data_if_empty(db: Database) -> None:
    """Crée un site et un rig d'exemple éditables au tout premier démarrage si la base est vide."""
    sites = SiteRepository(db)
    rigs = RigRepository(db)
    if not sites.list_all():
        sites.create(
            Site(
                name="Mon jardin (exemple)",
                latitude_deg=45.764,
                longitude_deg=4.8357,
                elevation_m=200.0,
                timezone="Europe/Paris",
                bortle_class=5,
                min_useful_altitude_deg=20.0,
                horizon_points=[
                    HorizonPoint(azimuth_deg=0.0, altitude_deg=15.0),
                    HorizonPoint(azimuth_deg=45.0, altitude_deg=18.0),
                    HorizonPoint(azimuth_deg=90.0, altitude_deg=22.0),
                    HorizonPoint(azimuth_deg=135.0, altitude_deg=15.0),
                    HorizonPoint(azimuth_deg=180.0, altitude_deg=12.0),
                    HorizonPoint(azimuth_deg=225.0, altitude_deg=18.0),
                    HorizonPoint(azimuth_deg=270.0, altitude_deg=25.0),
                    HorizonPoint(azimuth_deg=315.0, altitude_deg=20.0),
                ],
                is_default=True,
            )
        )
    if not rigs.list_all():
        rigs.create(
            Rig(
                name="Lunette 80ED + ASI533MC (exemple)",
                category=RigCategory.REFRACTOR,
                focal_length_mm=400.0,
                aperture_mm=80.0,
                reducer_factor=1.0,
                camera_name="ZWO ASI533MC Pro",
                sensor_width_mm=11.31,
                sensor_height_mm=11.31,
                pixel_size_um=3.76,
                sensor_type=SensorType.OSC,
                allow_camera_rotation=True,
                owned_filters=[FilterCode.UV_IR_CUT, FilterCode.DUAL_HA_OIII],
                mosaic_overlap_pct=15.0,
                max_mosaic_panels=4,
                is_default=True,
            )
        )
