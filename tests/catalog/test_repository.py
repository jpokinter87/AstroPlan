"""Tests unitaires pour le catalogue DSO embarqué (curaté FR + OpenNGC)."""

from __future__ import annotations

import time

from astroplan.catalog.repository import CatalogRepository, get_default_catalog
from astroplan.domain.models import ObjectType


def test_catalog_loads_quickly_and_is_valid() -> None:
    t0 = time.perf_counter()
    repo = CatalogRepository.load_bundled()
    elapsed = time.perf_counter() - t0

    assert len(repo) > 5000
    assert 1200 <= len(repo.list_curated()) <= 1600
    assert elapsed < 0.5, f"Chargement trop lent : {elapsed:.3f}s"

    seen_ids: set[str] = set()
    for target in repo.list_all():
        assert target.id not in seen_ids
        seen_ids.add(target.id)
        assert 0.0 <= target.ra_deg < 360.0
        assert -90.0 <= target.dec_deg <= 90.0
        assert target.major_axis_arcmin > 0.0
        assert target.minor_axis_arcmin > 0.0
        assert target.description_fr != ""


def test_catalog_lookup_aliases_and_normalization() -> None:
    repo = get_default_catalog()

    m31 = repo.get("M31")
    assert m31 is not None
    assert "Andromède" in m31.common_name_fr
    assert repo.get("m 31") == m31
    assert repo.get("NGC 224") == m31
    assert repo.get("NGC0224") == m31

    horsehead = repo.get("IC434")
    assert horsehead is not None
    assert "Cheval" in horsehead.common_name_fr

    cave = repo.get("SH2-155")
    assert cave is not None
    assert "Caverne" in cave.common_name_fr

    for adv_id in (
        "SH2-308",
        "WR134",
        "CTB1",
        "LDN1235",
        "VDB141",
        "NGC7318",
        "HCG44",
        "VDB142",
        "B33",
    ):
        found = repo.get(adv_id)
        assert found is not None and found.curated_rank is not None

    # Cross-IDs enrichis depuis Stellarium
    sh2_190 = repo.get("SH2-190")
    assert sh2_190 is not None and sh2_190.id == "IC1805"
    c14 = repo.get("C14")
    assert c14 is not None and c14.id == "NGC869"
    # m1 : un alias de cible curatée ne doit pas être dupliqué par une entrée OpenNGC non curatée
    ic1275 = repo.get("IC1275")
    assert ic1275 is not None and ic1275.curated_rank is not None
    matches_ic1275 = [
        t for t in repo.search("IC 1275") if t.id == "IC1275" or "IC1275" in t.catalog_ids
    ]
    assert len(matches_ic1275) == 1


def test_catalog_search_accent_and_type_filter() -> None:
    repo = get_default_catalog()

    res = repo.search("andromede")
    assert res and res[0].id == "M31"

    emission = repo.search("", object_types=[ObjectType.HII], curated_only=True, limit=50)
    assert len(emission) >= 15
    assert all(t.object_type == ObjectType.HII for t in emission)
    assert all(t.curated_rank is not None for t in emission)
