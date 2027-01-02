"""Tests unitaires pour la persistance SQLite (Sites, Rigs, Sessions, Journal)."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from astroplan.domain.models import (
    FilterCode,
    HorizonPoint,
    NightPlan,
    ObservationLog,
    ProjectStatus,
    Rig,
    RigCategory,
    SensorType,
    Site,
)
from astroplan.storage.database import Database
from astroplan.storage.presets import (
    CAMERA_PRESETS,
    FILTER_CATALOG,
    SMART_TELESCOPE_PRESETS,
    TELESCOPE_PRESETS,
)
from astroplan.storage.repositories import (
    JournalRepository,
    RigRepository,
    SavedSession,
    SessionRepository,
    SiteRepository,
    detect_timezone,
    seed_starter_data_if_empty,
)


def test_site_crud_and_default_switch(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    repo = SiteRepository(db)

    s1 = repo.create(
        Site(
            name="Jardin",
            latitude_deg=45.76,
            longitude_deg=4.84,
            timezone="",
            horizon_points=[
                HorizonPoint(azimuth_deg=180.0, altitude_deg=10.0),
                HorizonPoint(azimuth_deg=0.0, altitude_deg=25.0),
            ],
        )
    )
    assert s1.is_default is True
    assert s1.timezone == "Europe/Paris"
    assert [p.azimuth_deg for p in s1.horizon_points] == [0.0, 180.0]

    s2 = repo.create(Site(name="Montagne", latitude_deg=42.93, longitude_deg=0.14, is_default=True))
    assert s2.is_default is True
    reloaded_s1 = repo.get(s1.id)
    assert reloaded_s1 is not None and reloaded_s1.is_default is False

    updated = repo.update(s1.id, reloaded_s1.model_copy(update={"bortle_class": 3}))
    assert updated is not None and updated.bortle_class == 3

    switched = repo.set_default(s1.id)
    assert switched is not None and switched.is_default is True
    reloaded_s2 = repo.get(s2.id)
    assert reloaded_s2 is not None and reloaded_s2.is_default is False

    assert repo.delete(s2.id) is True
    assert len(repo.list_all()) == 1


def test_celestron_c14_presets_and_nbz_filter() -> None:
    by_id = {p.id: p for p in TELESCOPE_PRESETS}
    c14 = by_id["c14"]
    assert c14.category is RigCategory.SCT
    assert (c14.aperture_mm, c14.focal_length_mm, c14.reducer_factor) == (356.0, 3910.0, 1.0)
    edge = by_id["edgehd14_reducer"]
    assert round(edge.focal_length_mm * edge.reducer_factor) == 2737
    assert by_id["c14_hyperstar"].focal_length_mm == 675.0
    dual = next(f for f in FILTER_CATALOG if f.code is FilterCode.DUAL_HA_OIII)
    assert "NBZ" in dual.label_fr


def test_rig_crud_and_presets(tmp_path: Path) -> None:
    assert len(TELESCOPE_PRESETS) >= 8
    assert len(CAMERA_PRESETS) >= 6
    smart_by_id = {p.id: p for p in SMART_TELESCOPE_PRESETS}
    assert {
        "seestar_s50",
        "seestar_s50_pro",
        "seestar_s30",
        "seestar_s30_pro",
        "dwarf_3",
        "dwarf_draco",
        "dwarf_draco_sho",
        "vespera_2",
    }.issubset(smart_by_id)
    assert smart_by_id["dwarf_draco"].allow_camera_rotation is True
    assert smart_by_id["dwarf_draco_sho"].allow_camera_rotation is True
    for fixed_id in (
        "seestar_s50",
        "seestar_s50_pro",
        "seestar_s30",
        "seestar_s30_pro",
        "dwarf_3",
        "vespera_2",
    ):
        assert smart_by_id[fixed_id].allow_camera_rotation is False

    db = Database(tmp_path / "test.db")
    repo = RigRepository(db)
    rig = repo.create(
        Rig(
            name="Esprit 80 + ASI2600MM",
            focal_length_mm=400.0,
            aperture_mm=80.0,
            sensor_width_mm=23.5,
            sensor_height_mm=15.7,
            pixel_size_um=3.76,
            sensor_type=SensorType.MONO,
            owned_filters=[FilterCode.HA, FilterCode.OIII, FilterCode.SII],
        )
    )
    assert rig.is_default is True
    assert rig.owned_filters == [FilterCode.HA, FilterCode.OIII, FilterCode.SII]
    assert repo.delete(rig.id) is True


def test_journal_multi_night_progress(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    journal = JournalRepository(db)

    journal.upsert_project("m31", status=ProjectStatus.TODO, goal_hours=5.0, notes="Grand champ")
    proj = journal.add_log(
        ObservationLog(
            target_id="M31",
            session_date=date(2026, 11, 20),
            filter_used=FilterCode.UV_IR_CUT,
            exposure_count=40,
            sub_exposure_sec=180.0,
            total_minutes=0.0,  # recalculé automatiquement = 120 min
        )
    )
    assert proj.status == ProjectStatus.IN_PROGRESS
    assert proj.total_minutes == 120.0
    assert proj.progress_pct == 40.0
    assert proj.minutes_by_filter["UV_IR_CUT"] == 120.0

    proj2 = journal.add_log(
        ObservationLog(
            target_id="M31",
            session_date=date(2026, 11, 21),
            filter_used=FilterCode.HA,
            exposure_count=12,
            sub_exposure_sec=300.0,
            total_minutes=0.0,
        )
    )
    assert proj2.total_minutes == 180.0
    assert proj2.progress_pct == 60.0
    assert journal.status_map()["M31"] == (ProjectStatus.IN_PROGRESS, 3.0)

    # Suppression d'un log
    assert journal.delete_log(proj2.logs[0].id) is True
    after_del = journal.get_project("M31")
    assert after_del is not None and len(after_del.logs) == 1


def test_saved_sessions_and_starter_seed(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    seed_starter_data_if_empty(db)
    assert len(SiteRepository(db).list_all()) == 1
    assert len(RigRepository(db).list_all()) == 1

    sessions = SessionRepository(db)
    saved = sessions.create(
        SavedSession(
            name="Nuit claire novembre",
            night_date=date(2026, 11, 28),
            site_id="s1",
            rig_id="r1",
            target_count=2,
            plan=NightPlan(rank=1, total_score=85.0, coverage_pct=92.0, slots=[]),
        )
    )
    assert len(sessions.list_all()) == 1
    assert sessions.get(saved.id) is not None
    assert sessions.delete(saved.id) is True
    assert detect_timezone(48.8566, 2.3522) == "Europe/Paris"


def test_create_ignores_client_supplied_duplicate_ids(tmp_path: Path) -> None:
    """m2 : un id fourni par le client en doublon ne lève jamais IntegrityError."""
    db = Database(tmp_path / "m2.db")
    sites = SiteRepository(db)
    s1 = sites.create(Site(name="Site A", latitude_deg=45.0, longitude_deg=5.0))
    s2 = sites.create(Site(id=s1.id, name="Site B", latitude_deg=46.0, longitude_deg=6.0))
    assert s2.id != s1.id
    assert len(sites.list_all()) == 2


def test_default_invariant_maintained_on_delete_and_update(tmp_path: Path) -> None:
    """m3 : supprimer ou décocher le site/rig par défaut réattribue le défaut à un restant."""
    db = Database(tmp_path / "m3.db")
    sites = SiteRepository(db)
    s1 = sites.create(Site(name="A", latitude_deg=45.0, longitude_deg=5.0, is_default=True))
    s2 = sites.create(Site(name="B", latitude_deg=46.0, longitude_deg=6.0, is_default=False))
    assert sites.delete(s1.id) is True
    remaining_sites = sites.list_all()
    assert len(remaining_sites) == 1 and remaining_sites[0].id == s2.id
    assert remaining_sites[0].is_default is True

    rigs = RigRepository(db)
    r1 = rigs.create(
        Rig(
            name="Rig 1",
            focal_length_mm=250.0,
            aperture_mm=50.0,
            sensor_width_mm=6.26,
            sensor_height_mm=11.14,
            pixel_size_um=2.9,
            is_default=True,
        )
    )
    rigs.create(
        Rig(
            name="Rig 2",
            focal_length_mm=160.0,
            aperture_mm=30.0,
            sensor_width_mm=6.26,
            sensor_height_mm=11.14,
            pixel_size_um=2.9,
            is_default=False,
        )
    )
    # Décocher is_default sur r1 -> r2 devient défaut
    rigs.update(r1.id, r1.model_copy(update={"is_default": False}))
    assert sum(r.is_default for r in rigs.list_all()) == 1
    # Supprimer le défaut courant -> le restant devient défaut
    cur_def = [r for r in rigs.list_all() if r.is_default][0]
    assert rigs.delete(cur_def.id) is True
    remaining_rigs = rigs.list_all()
    assert len(remaining_rigs) == 1 and remaining_rigs[0].is_default is True


def test_site_timezone_autodetected_when_omitted(tmp_path: Path) -> None:
    """m4 : omettre timezone déclenche la détection automatique depuis lat/lon."""
    db = Database(tmp_path / "m4.db")
    sites = SiteRepository(db)
    ny = sites.create(Site(name="New York", latitude_deg=40.7128, longitude_deg=-74.006))
    assert ny.timezone == "America/New_York"


def test_schema_user_version_and_corrupted_session_tolerance(tmp_path: Path) -> None:
    """m13 : PRAGMA user_version positionné et sessions JSON illisibles ignorées sans crash."""
    db = Database(tmp_path / "m13.db")
    with db.connect() as conn:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
    assert version >= 1

    sessions = SessionRepository(db)
    valid = sessions.create(
        SavedSession(
            name="Session valide",
            night_date=date(2026, 11, 28),
            site_id="s1",
            rig_id="r1",
            target_count=1,
            plan=NightPlan(rank=1, total_score=80.0, coverage_pct=90.0, slots=[]),
        )
    )
    # Injecter une session corrompue / ancien schéma directement en SQL
    with db.connect() as conn:
        conn.execute(
            """
            INSERT INTO saved_sessions (
                id, name, night_date, site_id, rig_id, target_count,
                twilight_mode, plan_json, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "legacy01",
                "Ancienne session cassée",
                "2025-01-01",
                "s1",
                "r1",
                2,
                "astronomical",
                '{"broken": true}',
                "",
                "2025-01-01T00:00:00+00:00",
            ),
        )

    listed = sessions.list_all()
    assert [s.id for s in listed] == [valid.id]
    assert sessions.get("legacy01") is None


def test_rig_camera_pa_per_target_saved_cleared_and_cascaded(tmp_path: Path) -> None:
    repo = RigRepository(Database(tmp_path / "test.db"))
    rig = repo.create(
        Rig(
            name="Draco",
            focal_length_mm=340.0,
            aperture_mm=90.0,
            sensor_width_mm=9.83,
            sensor_height_mm=7.37,
            pixel_size_um=2.4,
        )
    )
    assert repo.get_camera_pa(rig.id, "M31") is None

    repo.set_camera_pa(rig.id, "M31", 35.0)
    repo.set_camera_pa(rig.id, "M31", 40.0)  # remplace l'angle précédent
    repo.set_camera_pa(rig.id, "M42", 90.0)
    assert repo.get_camera_pa(rig.id, "M31") == 40.0
    assert repo.camera_pa_map(rig.id) == {"M31": 40.0, "M42": 90.0}

    assert repo.clear_camera_pa(rig.id, "M31") is True
    assert repo.get_camera_pa(rig.id, "M31") is None

    # La suppression du rig efface ses orientations mémorisées
    repo.delete(rig.id)
    assert repo.camera_pa_map(rig.id) == {}


def test_rig_max_wind_kmh_persisted_and_migrated_from_legacy_db(tmp_path: Path) -> None:
    import sqlite3

    db_path = tmp_path / "legacy.db"
    # Simuler une base antérieure à la v0.65.0 sans la colonne max_wind_kmh
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE rigs (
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
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        INSERT INTO rigs (
            id, name, focal_length_mm, aperture_mm, sensor_width_mm,
            sensor_height_mm, pixel_size_um, is_default, created_at
        ) VALUES ('oldrig', 'Newton 200', 1000, 200, 23.5, 15.7, 3.76, 1, '2026-01-01T00:00:00Z')
        """
    )
    conn.commit()
    conn.close()

    repo = RigRepository(Database(db_path))
    legacy = repo.get("oldrig")
    assert legacy is not None
    assert legacy.max_wind_kmh is None

    updated = repo.update("oldrig", legacy.model_copy(update={"max_wind_kmh": 18.0}))
    assert updated is not None
    assert updated.max_wind_kmh == 18.0

    # Effacer la limite revient à None
    cleared = repo.update("oldrig", updated.model_copy(update={"max_wind_kmh": None}))
    assert cleared is not None
    assert cleared.max_wind_kmh is None

    # Création directe avec max_wind_kmh
    created = repo.create(
        Rig(
            name="Lunette 80",
            focal_length_mm=400.0,
            aperture_mm=80.0,
            sensor_width_mm=11.31,
            sensor_height_mm=11.31,
            pixel_size_um=3.76,
            max_wind_kmh=28.0,
        )
    )
    assert created.max_wind_kmh == 28.0
