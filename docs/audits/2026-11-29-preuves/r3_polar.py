"""Round 3 : jour polaire (m7) sur toutes les routes qui consomment night_bounds."""
import tempfile, warnings
warnings.filterwarnings("ignore")
from pathlib import Path
from fastapi.testclient import TestClient
from astroplan.api.app import create_app
from astroplan.config import AppConfig

app = create_app(AppConfig.from_env(Path(tempfile.mkdtemp())), seed_starter=True)
cl = TestClient(app)
s = cl.post("/api/sites", json={"name": "Tromso", "latitude_deg": 69.65, "longitude_deg": 18.96}).json()
rig_id = cl.get("/api/rigs").json()[0]["rig"]["id"]
q = dict(site_id=s["id"], rig_id=rig_id, night_date="2026-06-21")
r = cl.post("/api/planner/plan", json={**q, "target_count": 2})
print("plan ->", r.status_code, "plans:", len(r.json().get("plans", [])), "durée:", r.json()["night_bounds"]["duration_minutes"])
r = cl.post("/api/planner/evaluate", json={**q, "slots": [{"target_id": "M31", "start_utc": "2026-06-21T22:00:00Z", "end_utc": "2026-06-21T23:00:00Z"}]})
print("evaluate ->", r.status_code, r.text[:200])
r = cl.get("/api/catalog/tonight", params=q); print("catalog/tonight ->", r.status_code, r.text[:120])
r = cl.get("/api/catalog/M31/detail", params=q); print("detail ->", r.status_code, r.text[:120])
empty_plan = {"total_score": 0, "coverage_pct": 0, "slots": []}
r = cl.post("/api/exports/pdf", json={**q, "plan": empty_plan}); print("pdf ->", r.status_code, r.text[:200] if r.status_code != 200 else "")
p = cl.post("/api/planner/evaluate", json={**q, "slots": [{"target_id": "M31", "start_utc": "2026-06-21T22:00:00Z", "end_utc": "2026-06-21T23:00:00Z"}]}).json()["plan"]
sl = p["slots"][0]
print("evaluate jour polaire : score", p["total_score"], "couverture", p["coverage_pct"], "| slot", sl["start_utc"], sl["end_utc"], sl["duration_minutes"], "min, alt moy", sl.get("mean_altitude_deg"), "| warnings", p["warnings_fr"])
