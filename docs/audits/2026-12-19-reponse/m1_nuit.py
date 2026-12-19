"""Réponse M1 : le « cas réel » du rapport (Lyon, 15/07/2026, 4 x 60 min) est infaisable.

Nuit astronomique de 229 min < 4 x 60 + 3 x 5 = 255 min.
"""

from datetime import date

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.models import HorizonPoint, Rig, Site
from astroplan.domain.planner import PlanRequest, plan_night

site = Site(
    id="lyon",
    name="Lyon",
    latitude_deg=45.75,
    longitude_deg=4.85,
    elevation_m=200.0,
    bortle_class=4,
    horizon_points=[HorizonPoint(azimuth_deg=0.0, altitude_deg=20.0)],
)
rig = Rig(
    id="n200",
    name="n",
    focal_length_mm=800.0,
    aperture_mm=200.0,
    sensor_width_mm=23.5,
    sensor_height_mm=15.7,
    pixel_size_um=3.76,
)
cat = get_default_catalog().list_curated()
for st in ({}, None):
    for n in (3, 4):
        r = plan_night(
            PlanRequest(
                site=site,
                rig=rig,
                night_date=date(2026, 7, 15),
                target_count=n,
                min_slot_minutes=60,
            ),
            cat,
        )
        nb = r.night_bounds
        print(n, len(r.plans), nb.dark_start_utc if hasattr(nb, "dark_start_utc") else nb)
    break
req = PlanRequest(
    site=site, rig=rig, night_date=date(2026, 7, 15), target_count=4, min_slot_minutes=60
)
print("transition", req.transition_minutes)
