"""Round 3 : contournement du garde CSRF (M3) et hôtes LAN."""
import tempfile, warnings
warnings.filterwarnings("ignore")
from pathlib import Path
from fastapi.testclient import TestClient
from astroplan.api.app import create_app
from astroplan.config import AppConfig
from astroplan.services.updater import UpdateApplyResult

app = create_app(AppConfig.from_env(Path(tempfile.mkdtemp())), seed_starter=False)
called = []
app.state.container.updater.apply_update = lambda: called.append(1) or UpdateApplyResult(
    success=True, old_version="x", new_version="y", message_fr="ok")
cl = TestClient(app)
# Type MIME essentiel text/plain (CORS-safelisted, aucun pré-vol) mais contenant la sous-chaîne
ct = "text/plain; charset=application/json"
r = cl.post("/api/system/update", content=b"x", headers={"Content-Type": ct, "Origin": "http://evil.example"})
print(f"POST /api/system/update Content-Type={ct!r} ->", r.status_code, "| apply_update appelé :", bool(called))
r = cl.post("/api/sites", content=b'{"name":"x","latitude_deg":1,"longitude_deg":1}',
            headers={"Content-Type": ct, "Origin": "http://evil.example"})
print(f"POST /api/sites même Content-Type ->", r.status_code, r.text[:120])
for host in ["192.168.1.20:8765", "monpc.local:8765", "[::1]:8765"]:
    r = cl.get("/api/sites", headers={"Host": host})
    print(f"GET /api/sites Host={host} ->", r.status_code)
