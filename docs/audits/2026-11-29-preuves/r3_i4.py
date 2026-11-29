"""Round 3 : I4 — coordonnées exactes encore présentes dans logs.zip ?"""
import io, tempfile, warnings, zipfile
warnings.filterwarnings("ignore")
from pathlib import Path
from fastapi.testclient import TestClient
from astroplan.api.app import create_app
from astroplan.config import AppConfig

app = create_app(AppConfig.from_env(Path(tempfile.mkdtemp())), seed_starter=False)
cl = TestClient(app)
cl.post("/api/sites", json={"name": "Maison", "latitude_deg": 45.764321, "longitude_deg": 4.835678})
r = cl.get("/api/system/logs/export"); print("export ->", r.status_code)
z = zipfile.ZipFile(io.BytesIO(r.content))
for n in z.namelist():
    txt = z.read(n).decode("utf-8", "replace")
    if "45.764321" in txt or "4.835678" in txt:
        print("coordonnées exactes trouvées dans", n)
