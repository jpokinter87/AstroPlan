"""Preuve M1 : mode 4 cibles échoue par principe des tiroirs (_top_on_window k=3 < 4).

Exécution depuis la racine du dépôt :
    uv run --extra dev python docs/audits/2026-12-19-preuves/02_planner_4targets_pigeonhole.py
"""

from __future__ import annotations

from datetime import date

from astroplan.catalog.repository import CatalogRepository
from astroplan.domain.models import (
    HorizonPoint,
    ObjectType,
    ProjectStatus,
    Rig,
    Site,
    Target,
)
from astroplan.domain.planner import PlanRequest, plan_night


def main() -> None:
    site = Site(
        id="lyon",
        name="Lyon",
        latitude_deg=45.75,
        longitude_deg=4.85,
        elevation_m=200.0,
        bortle_class=4,
        horizon_points=[HorizonPoint(azimuth_deg=0.0, altitude_deg=20.0)],
    )
    s50 = Rig(
        id="s50",
        name="Seestar S50",
        focal_length_mm=250.0,
        aperture_mm=50.0,
        sensor_width_mm=3.13,
        sensor_height_mm=5.57,
        pixel_size_um=2.9,
        allow_camera_rotation=False,
    )

    # 1. Cas minimal : 6 cibles circumpolaires visibles toute la nuit ; les 3 premières mieux classées.
    print("=== Cas minimal : 6 cibles valides visibles toute la nuit ===")
    targets = [
        Target(
            id=f"T{i}",
            common_name_fr=f"Cible {i}",
            object_type=ObjectType.HII,
            ra_deg=0.0,
            dec_deg=65.0,
            major_axis_arcmin=30.0,
            minor_axis_arcmin=25.0,
            magnitude=7.0,
            curated_rank=i if i <= 3 else 100 + i,
        )
        for i in range(1, 7)
    ]
    for count in (1, 2, 3, 4):
        res = plan_night(
            PlanRequest(site=site, rig=s50, night_date=date(2026, 12, 19), target_count=count),
            targets,
        )
        print(
            f"  target_count={count} -> plans={len(res.plans)}, "
            f"candidates={res.candidate_count}, warnings={res.warnings_fr}"
        )

    # 2. Cas réel sur le catalogue curaté complet (1 285 cibles), nuit d'été (2026-07-15)
    #    avec 3 projets IN_PROGRESS visibles toute la nuit (NGC7000, IC1396, NGC6888).
    print("\n=== Cas réel : catalogue curaté complet (1 285 cibles) + 3 projets IN_PROGRESS ===")
    newton = Rig(
        id="n200",
        name="Newton 200/800 + ASI2600",
        focal_length_mm=800.0,
        aperture_mm=200.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
    )
    catalog = CatalogRepository.load_bundled().list_curated()
    statuses = {
        tid: (ProjectStatus.IN_PROGRESS, 1.0) for tid in ("NGC7000", "IC1396", "NGC6888")
    }
    for count in (3, 4):
        res = plan_night(
            PlanRequest(
                site=site,
                rig=newton,
                night_date=date(2026, 7, 15),
                target_count=count,
                min_slot_minutes=60,
            ),
            catalog,
            project_statuses=statuses,
        )
        print(
            f"  2026-07-15 target_count={count} -> plans={len(res.plans)}, "
            f"candidates={res.candidate_count}, warnings={res.warnings_fr}"
        )


if __name__ == "__main__":
    main()
