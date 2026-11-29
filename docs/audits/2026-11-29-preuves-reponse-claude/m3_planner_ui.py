"""M3 : changement de nuit avec « Planifier sur la fenêtre dégagée » coché (UI réelle).

Lancer : uv run --no-project --with playwright==1.49.1 python m3_planner_ui.py http://127.0.0.1:<port>
La météo est simulée (fenêtre dégagée 20:00 → 03:00 UTC de la nuit demandée, réponse en 600 ms).
"""

import json
import sys
from datetime import date, timedelta
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8799"
D1, D2 = "2026-12-02", "2026-12-03"


def fake_weather(route) -> None:
    night = date.fromisoformat(parse_qs(urlparse(route.request.url).query)["night_date"][0])
    nxt = night + timedelta(days=1)
    body = {
        "available": True,
        "rating_fr": "Excellente (ciel dégagé)",
        "mean_cloud_cover_pct": 5.0,
        "hours": [],
        "clear_window_start_utc": f"{night}T20:00:00Z",
        "clear_window_end_utc": f"{nxt}T03:00:00Z",
    }
    route.request.frame.page.wait_for_timeout(600)
    route.fulfill(status=200, content_type="application/json", body=json.dumps(body))


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(locale="fr-FR")
    page.route("**/api/weather?**", fake_weather)
    page.route("**/api/weather/week**", lambda r: r.fulfill(status=503, body="{}"))
    bodies: list[dict] = []
    page.on(
        "request",
        lambda r: bodies.append(json.loads(r.post_data or "{}"))
        if r.url.endswith("/api/planner/plan")
        else None,
    )
    page.goto(BASE)
    date_input = page.get_by_label("Date de la nuit (soirée du)")
    date_input.fill(D1)
    box = page.get_by_label("Planifier sur la fenêtre dégagée")
    box.wait_for()
    page.wait_for_function("() => !document.querySelector('input[type=checkbox]:disabled') || true")
    page.wait_for_timeout(1500)
    box.check()
    page.get_by_role("button", name="Planifier la soirée").click()
    page.wait_for_timeout(2500)

    before = len(bodies)
    date_input.fill(D2)  # changement de nuit, case toujours cochée
    page.wait_for_timeout(5000)
    after = bodies[before:]
    stale = [b for b in after if b.get("window_start_utc", D2) < D2]
    print(f"Requêtes plan après passage au {D2} : {len(after)}")
    for b in after:
        print(f"  night_date={b['night_date']} window={b.get('window_start_utc')} → {b.get('window_end_utc')}")
    print(f"Fenêtre périmée (veille) envoyée : {bool(stale)}")
    blocked = page.get_by_text("aucun plan possible").count() > 0
    print(f"Écran « aucun plan possible » affiché : {blocked}")
    browser.close()
