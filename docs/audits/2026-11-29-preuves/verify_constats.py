"""Script de reproduction des constats d'audit (n'écrit que dans un répertoire temporaire)."""
import tempfile, warnings, traceback
from datetime import date, datetime, UTC
from pathlib import Path
warnings.filterwarnings("ignore")
import numpy as np
import astropy.units as u
from astropy.coordinates import SkyCoord, get_body, EarthLocation
from astropy.time import Time
from fastapi.testclient import TestClient
from astroplan.api.app import create_app
from astroplan.config import AppConfig
from astroplan.domain.astronomy import compute_night_bounds, compute_targets_visibility
from astroplan.domain.models import Site, Target, ObjectType

def hdr(t): print(f"\n=== {t}")

# F1 : séparation Lune-cible
hdr("F1 Séparation Lune")
site = Site(name="Lyon", latitude_deg=45.76, longitude_deg=4.84, elevation_m=200, min_useful_altitude_deg=0)
nd = date(2026, 12, 24)
nb = compute_night_bounds(site, nd)
mid = Time(nb.night_start_utc) + (nb.duration_minutes/2)*u.min
loc = EarthLocation(lat=45.76*u.deg, lon=4.84*u.deg, height=200*u.m)
moon = get_body("moon", mid, location=loc)
# cible placée exactement sur la Lune (coordonnées ICRS apparentes de la Lune vue du site)
mc = SkyCoord(ra=moon.ra, dec=moon.dec, frame="icrs")
tgt = Target(id="ONMOON", ra_deg=float(mc.ra.deg)%360, dec_deg=float(mc.dec.deg), major_axis_arcmin=10, minor_axis_arcmin=10, object_type=ObjectType.G)
vis = compute_targets_visibility(site, [tgt], nb)["ONMOON"]
print("séparation calculée par AstroPlan (cible posée sur la Lune) :", vis.min_moon_separation_deg, "° — attendu ≈ 0–1°")
print("moon_body.icrs vs moon (GCRS) :", moon.icrs.ra.deg, moon.icrs.dec.deg, "|", moon.ra.deg, moon.dec.deg)

tmp = Path(tempfile.mkdtemp())
app = create_app(AppConfig.from_env(tmp), seed_starter=True)
cl = TestClient(app, raise_server_exceptions=False)
site_id = cl.get("/api/sites").json()[0]["id"]; rig_id = cl.get("/api/rigs").json()[0]["rig"]["id"]

hdr("F2 Export diagnostic avec projet de journal")
print("sans projet :", cl.get("/api/system/logs/export").status_code)
cl.put("/api/journal/projects/M31", json={"status": "todo"})
r = cl.get("/api/system/logs/export"); print("avec 1 projet :", r.status_code)

hdr("F3 Export diagnostic avec session sauvegardée")
cl.delete("/api/journal/projects/M31")
plan = cl.post("/api/planner/plan", json={"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-24", "target_count": 2}).json()
p0 = plan["plans"][0]
print("plan :", [s["target"]["id"] for s in p0["slots"]])
r = cl.post("/api/planner/sessions", json={"name": "t", "night_date": "2026-12-24", "site_id": site_id, "rig_id": rig_id, "target_count": 2, "plan": p0})
print("save :", r.status_code); print("export avec session :", cl.get("/api/system/logs/export").status_code)

hdr("F4 Export PDF de cibles dont la description contient & ou <")
for tid in ["IC434", "VEIL_FULL", "NGC869"]:
    t = cl.get(f"/api/catalog/{tid}").json()
    slot = dict(p0["slots"][0]); slot["target"] = t
    body = {"site_id": site_id, "rig_id": rig_id, "night_date": "2026-12-24", "plan": {**p0, "slots": [slot]}}
    r = cl.post("/api/exports/pdf", json=body); print(tid, repr(t["description_fr"][:60]), "->", r.status_code)

hdr("F5 Doublons catalogue curaté / OpenNGC")
from astroplan.catalog.repository import get_default_catalog
cat = get_default_catalog()
g = cat.get("IC1275"); print("get('IC1275') ->", g.id, "curated_rank=", g.curated_rank)
dups = [t for t in cat.list_curated() if "IC1275" in t.catalog_ids]; print("curaté portant l'alias :", [(t.id, t.curated_rank) for t in dups])
print("search('IC 1275') ->", [(t.id, t.curated_rank) for t in cat.search("IC 1275")][:5])

hdr("F6 Fuseau horaire non détecté à la création")
r = cl.post("/api/sites", json={"name": "New York", "latitude_deg": 40.7, "longitude_deg": -74.0})
print("timezone enregistrée :", r.json()["timezone"])

hdr("F7 CSRF : POST text/plain cross-origin")
r = cl.post("/api/sites", content='{"name":"pwn","latitude_deg":1,"longitude_deg":1}', headers={"content-type": "text/plain", "origin": "http://evil.example"})
print("POST text/plain /api/sites ->", r.status_code)
r = cl.post("/api/journal/logs", content='{"target_id":"M31","session_date":"2026-01-01","exposure_count":1,"sub_exposure_sec":1,"total_minutes":0}', headers={"content-type": "text/plain"})
print("POST text/plain /api/journal/logs ->", r.status_code)
r = cl.get("/api/health", headers={"host": "evil.example"}); print("Host arbitraire accepté :", r.status_code)

hdr("F8 Id fourni par le client en doublon")
r = cl.post("/api/sites", json={"id": site_id, "name": "dup", "latitude_deg": 1, "longitude_deg": 1}); print("site id dupliqué ->", r.status_code)

hdr("F9 Suppression du site par défaut")
sites = cl.get("/api/sites").json(); d = [s for s in sites if s["is_default"]][0]
cl.delete(f"/api/sites/{d['id']}"); print("sites par défaut restants :", sum(s["is_default"] for s in cl.get("/api/sites").json()), "sur", len(cl.get("/api/sites").json()))

hdr("F10 Météo : couverture nuageuse manquante")
from astroplan.services.weather import WeatherService
ws = WeatherService(tmp / "w")
fc = ws._parse_hourly({"hourly": {"time": ["2026-12-24T20:00", "2026-12-24T21:00"], "cloud_cover": [None, None]}}, nb, False)
print("nuages None ->", fc.mean_cloud_cover_pct, fc.rating_fr)

hdr("F11 Pas d'échantillonnage réel vs 5 min supposé")
print("durée nuit", nb.duration_minutes, "min ; pas réel =", nb.duration_minutes / (int(np.ceil(nb.duration_minutes/5))), "min")

hdr("F12 Le même objet physique planifié deux fois ?")
same = [s["target"]["id"] for p in plan["plans"] for s in p["slots"]]; print("cibles des plans :", same)
