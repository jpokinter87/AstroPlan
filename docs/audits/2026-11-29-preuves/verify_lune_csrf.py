import warnings, tempfile; warnings.filterwarnings("ignore")
from datetime import date
from pathlib import Path
import numpy as np, astropy.units as u
from astropy.coordinates import SkyCoord, get_body, EarthLocation, AltAz
from astropy.time import Time
from astroplan.domain.astronomy import compute_night_bounds, compute_targets_visibility
from astroplan.domain.models import Site, Target, ObjectType
site = Site(name="Lyon", latitude_deg=45.76, longitude_deg=4.84, elevation_m=200, min_useful_altitude_deg=0)
errs = []
for nd in [date(2026, m, d) for m in (1, 3, 5, 9, 11) for d in (3, 10, 17, 24)]:
    nb = compute_night_bounds(site, nd)
    rng = np.random.default_rng(nd.toordinal())
    tg = [Target(id=f"T{i}", ra_deg=float(rng.uniform(0, 360)), dec_deg=float(rng.uniform(-20, 80)), major_axis_arcmin=10, minor_axis_arcmin=10, object_type=ObjectType.G) for i in range(30)]
    vis = compute_targets_visibility(site, tg, nb)
    loc = EarthLocation(lat=45.76*u.deg, lon=4.84*u.deg, height=200*u.m)
    times = Time(vis["T0"].sample_times_utc)
    moon = get_body("moon", times, location=loc)
    up = moon.transform_to(AltAz(obstime=times, location=loc)).alt.deg > 0
    for t in tg:
        v = vis[t.id]
        if v.min_moon_separation_deg is None: continue
        vis_mask = np.array(v.sample_altitudes_deg) >= 0
        m = vis_mask & up
        if not m.any(): continue
        sc = SkyCoord(ra=t.ra_deg*u.deg, dec=t.dec_deg*u.deg, frame="icrs")
        true = float(np.min(moon[m].separation(sc).deg))
        errs.append(v.min_moon_separation_deg - true)
e = np.abs(errs); print(f"n={len(e)} erreur |sep| : médiane {np.median(e):.1f}°, p90 {np.percentile(e,90):.1f}°, max {e.max():.1f}°")

# CSRF sur /api/system/update : requête « simple » sans corps ni en-tête JSON
from fastapi.testclient import TestClient
from astroplan.api.app import create_app
from astroplan.config import AppConfig
app = create_app(AppConfig.from_env(Path(tempfile.mkdtemp())), seed_starter=False)
called = []
from astroplan.services.updater import UpdateApplyResult
app.state.container.updater.apply_update = lambda: called.append(1) or UpdateApplyResult(success=True, old_version="x", new_version="y", message_fr="ok")
cl = TestClient(app)
r = cl.post("/api/system/update", headers={"content-type": "application/x-www-form-urlencoded", "origin": "http://evil.example"})
print("POST form cross-origin /api/system/update ->", r.status_code, "apply_update appelé :", bool(called), "| ACAO:", r.headers.get("access-control-allow-origin"))
