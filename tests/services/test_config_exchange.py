"""Tests de l'échange de configuration (sites, rigs, orientations) entre deux installations."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from astroplan.domain.models import FilterCode, HorizonPoint, Rig, Site
from astroplan.services.config_exchange import (
    ConfigFormatError,
    export_config,
    import_config,
    parse_config,
)
from astroplan.storage.database import Database
from astroplan.storage.repositories import RigRepository, SiteRepository


def _repos(path: Path) -> tuple[SiteRepository, RigRepository]:
    db = Database(path)
    return SiteRepository(db), RigRepository(db)


def _fill(sites: SiteRepository, rigs: RigRepository) -> tuple[Site, Site, Rig]:
    jardin = sites.create(
        Site(
            name="Jardin",
            latitude_deg=44.5,
            longitude_deg=6.0,
            timezone="Europe/Paris",
            horizon_points=[
                HorizonPoint(azimuth_deg=0, altitude_deg=15),
                HorizonPoint(azimuth_deg=180, altitude_deg=25),
            ],
        )
    )
    montagne = sites.create(
        Site(name="Montagne", latitude_deg=45.0, longitude_deg=6.5, timezone="Europe/Paris")
    )
    sites.set_default(montagne.id)
    s50 = rigs.create(
        Rig(
            name="S50",
            focal_length_mm=250,
            aperture_mm=50,
            sensor_width_mm=5.6,
            sensor_height_mm=3.2,
            pixel_size_um=2.9,
            owned_filters=[FilterCode.DUAL_HA_OIII],
        )
    )
    rigs.set_camera_pa(s50.id, "M31", 42.0)
    return jardin, sites.get(montagne.id) or montagne, s50


def test_export_contains_sites_rigs_orientations_and_defaults(tmp_path: Path) -> None:
    sites, rigs = _repos(tmp_path / "pc.db")
    jardin, montagne, s50 = _fill(sites, rigs)

    bundle = export_config(sites, rigs, app_version="9.9.9")

    assert bundle.format == 1
    assert bundle.app_version == "9.9.9"
    assert {s.id for s in bundle.sites} == {jardin.id, montagne.id}
    assert next(s for s in bundle.sites if s.id == jardin.id).horizon_points == (
        jardin.horizon_points
    )
    assert [r.id for r in bundle.rigs] == [s50.id]
    assert [(o.rig_id, o.target_id, o.camera_pa_deg) for o in bundle.orientations] == [
        (s50.id, "M31", 42.0)
    ]
    assert bundle.default_site_id == montagne.id
    assert bundle.default_rig_id == s50.id


def test_round_trip_into_empty_install_is_lossless(tmp_path: Path) -> None:
    pc_sites, pc_rigs = _repos(tmp_path / "pc.db")
    _fill(pc_sites, pc_rigs)
    bundle = parse_config(export_config(pc_sites, pc_rigs, "1").model_dump_json().encode())

    tel_sites, tel_rigs = _repos(tmp_path / "tel.db")
    report = import_config(bundle, tel_sites, tel_rigs, dry_run=False)

    assert sorted(report.sites_new) == ["Jardin", "Montagne"]
    assert report.default_site_name == "Montagne"
    assert report.rigs_new == ["S50"]
    assert report.orientations_new == 1
    assert tel_sites.list_all() == pc_sites.list_all()
    assert tel_rigs.list_all() == pc_rigs.list_all()
    s50_id = pc_rigs.list_all()[0].id
    assert tel_rigs.camera_pa_map(s50_id) == {"M31": 42.0}


def test_dry_run_reports_without_writing(tmp_path: Path) -> None:
    pc_sites, pc_rigs = _repos(tmp_path / "pc.db")
    _fill(pc_sites, pc_rigs)
    bundle = export_config(pc_sites, pc_rigs, "1")

    tel_sites, tel_rigs = _repos(tmp_path / "tel.db")
    report = import_config(bundle, tel_sites, tel_rigs, dry_run=True)

    assert sorted(report.sites_new) == ["Jardin", "Montagne"]
    assert report.default_site_name == "Montagne"
    assert tel_sites.list_all() == []
    assert tel_rigs.list_all() == []


def test_import_merges_by_id_and_deletes_nothing(tmp_path: Path) -> None:
    pc_sites, pc_rigs = _repos(tmp_path / "pc.db")
    jardin, montagne, s50 = _fill(pc_sites, pc_rigs)
    tel_sites, tel_rigs = _repos(tmp_path / "tel.db")
    import_config(export_config(pc_sites, pc_rigs, "1"), tel_sites, tel_rigs, dry_run=False)

    # Le téléphone a son propre site ; le PC modifie le Jardin et le rig.
    perso = tel_sites.create(Site(name="Perso", latitude_deg=40, longitude_deg=2, timezone="UTC"))
    pc_sites.update(jardin.id, jardin.model_copy(update={"bortle_class": 3}))
    pc_rigs.update(s50.id, s50.model_copy(update={"name": "S50 Pro"}))
    pc_rigs.set_camera_pa(s50.id, "M31", 90.0)

    report = import_config(
        export_config(pc_sites, pc_rigs, "1"), tel_sites, tel_rigs, dry_run=False
    )

    assert report.sites_new == []
    assert report.sites_updated == ["Jardin"]
    assert report.sites_unchanged == ["Montagne"]
    assert report.rigs_updated == ["S50 Pro"]
    assert report.orientations_updated == 1
    assert tel_sites.get(perso.id) is not None
    tel_jardin = tel_sites.get(jardin.id)
    assert tel_jardin is not None and tel_jardin.bortle_class == 3
    assert tel_rigs.camera_pa_map(s50.id) == {"M31": 90.0}


def test_import_applies_default_site_and_rig(tmp_path: Path) -> None:
    pc_sites, pc_rigs = _repos(tmp_path / "pc.db")
    _, montagne, _ = _fill(pc_sites, pc_rigs)
    tel_sites, tel_rigs = _repos(tmp_path / "tel.db")
    tel_sites.create(Site(name="Perso", latitude_deg=40, longitude_deg=2, timezone="UTC"))
    assert tel_sites.list_all()[0].name == "Perso"

    report = import_config(
        export_config(pc_sites, pc_rigs, "1"), tel_sites, tel_rigs, dry_run=False
    )

    assert report.default_site_name == "Montagne"
    default = next(s for s in tel_sites.list_all() if s.is_default)
    assert default.id == montagne.id
    assert sum(s.is_default for s in tel_sites.list_all()) == 1


def test_identical_import_changes_nothing(tmp_path: Path) -> None:
    sites, rigs = _repos(tmp_path / "pc.db")
    _fill(sites, rigs)
    bundle = export_config(sites, rigs, "1")

    report = import_config(bundle, sites, rigs, dry_run=True)

    assert report.sites_new == report.sites_updated == []
    assert report.rigs_new == report.rigs_updated == []
    assert report.orientations_new == report.orientations_updated == 0
    assert report.default_site_name is None


@pytest.mark.parametrize(
    "raw",
    [
        b"pas du json",
        b"[]",
        b'{"format": 2, "sites": [], "rigs": []}',
        b'{"sites": []}',
        b'{"format": 1, "sites": [{"id": "x", "name": "Sans coordonnees"}], "rigs": []}',
        b'{"format": 1, "sites": [{"id": "", "name": "A", "latitude_deg": 1, '
        b'"longitude_deg": 1}], "rigs": []}',
    ],
)
def test_parse_rejects_unknown_or_corrupt_files(raw: bytes) -> None:
    with pytest.raises(ConfigFormatError):
        parse_config(raw)


def test_parse_accepts_exported_file(tmp_path: Path) -> None:
    sites, rigs = _repos(tmp_path / "pc.db")
    _fill(sites, rigs)
    text = export_config(sites, rigs, "1").model_dump_json()
    assert json.loads(text)["format"] == 1
    assert len(parse_config(text.encode()).sites) == 2


def test_orientation_for_unknown_rig_is_skipped(tmp_path: Path) -> None:
    sites, rigs = _repos(tmp_path / "pc.db")
    _fill(sites, rigs)
    data = json.loads(export_config(sites, rigs, "1").model_dump_json())
    data["orientations"].append({"rig_id": "inconnu", "target_id": "M42", "camera_pa_deg": 10})

    tel_sites, tel_rigs = _repos(tmp_path / "tel.db")
    report = import_config(
        parse_config(json.dumps(data).encode()), tel_sites, tel_rigs, dry_run=False
    )

    assert report.orientations_new == 1
    assert tel_rigs.camera_pa_map("inconnu") == {}
