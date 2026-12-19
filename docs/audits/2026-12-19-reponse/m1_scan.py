"""Réponse M1 : balayage du mode 4 cibles (12 dates x 3 jeux de projets x créneaux 30/45/60 min).

Compte les nuits faisables (4 x créneau + 3 transitions <= nuit astronomique) sans plan.
Usage : uv run python docs/audits/2026-12-19-reponse/m1_scan.py <libellé>
"""

import sys
from datetime import date, timedelta

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.models import HorizonPoint, ProjectStatus, Rig, Site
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
sets = [("NGC7000", "IC1396", "NGC6888"), ("M31", "M33", "NGC7000"), ("M42", "IC434", "NGC2237")]
out = []
for k in range(0, 365, 30):
    d = date(2026, 1, 10) + timedelta(days=k)
    for s in sets:
        st = {t: (ProjectStatus.IN_PROGRESS, 1.0) for t in s}
        for ms in (30, 45, 60):
            r = plan_night(
                PlanRequest(site=site, rig=rig, night_date=d, target_count=4, min_slot_minutes=ms),
                cat,
                project_statuses=st,
            )
            if 4 * ms + 15 <= r.night_bounds.duration_minutes:
                out.append((d.isoformat(), s[0], ms, len(r.plans)))
print(sys.argv[1], sum(1 for o in out if o[3] == 0), "échecs faisables sur", len(out))
for o in out:
    if o[3] == 0:
        print(" ", o)
