"""M1 : enregistrement d'un site après « Rechercher une ville » / « Ma position » dans la vraie UI."""

import json
import sys

from playwright.sync_api import sync_playwright

HRZ = __import__("pathlib").Path(__file__).with_name("horizon_decimal.hrz")  # lancer : uv run --no-project --with playwright==1.49.1 python m1_sites_ui.py http://127.0.0.1:<port>
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8799"
LYON = [{"name": "Lyon", "latitude_deg": 45.74846, "longitude_deg": 4.84671,
         "elevation_m": 173.0, "country": "France", "admin1": "Auvergne-Rhône-Alpes"}]


def scenario(p, mode: str) -> None:
    browser = p.chromium.launch()
    ctx = browser.new_context(geolocation={"latitude": 45.123456, "longitude": 4.987654},
                              permissions=["geolocation"], locale="fr-FR")
    page = ctx.new_page()
    page.route("**/api/sites/geocode**", lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps(LYON)))
    posts: list[str] = []
    page.on("request", lambda r: posts.append(r.method) if r.url.endswith("/api/sites") and r.method == "POST" else None)
    page.goto(BASE)
    page.get_by_role("button", name="Sites & Horizons").click()
    page.get_by_role("button", name="+ Nouveau").click()
    if mode == "hrz":
        page.locator('input[type="file"]').set_input_files(HRZ)
        page.get_by_text("points importés").wait_for()
    elif mode == "ville":
        page.get_by_placeholder("Ex: Saint-Véran, Lyon...").fill("Lyon")
        page.get_by_role("button", name="Chercher").click()
        page.locator(".city-result").first.click()
    else:
        page.get_by_role("button", name="⌖ Ma position").click()
        page.get_by_text("Position GPS reprise").wait_for()
    # Altitude saisie à la main (cas courant d'un altimètre : 173 m)
    if mode == "gps+alt":
        f = page.get_by_label("Altitude du site (m)")
        f.fill("173")
    page.get_by_role("button", name="Enregistrer").click()
    page.wait_for_timeout(800)
    invalid = page.evaluate("""() => [...document.querySelectorAll('form input')]
        .filter(i => !i.checkValidity()).map(i => i.closest('label')?.innerText.split('\\n')[0] + ' = ' + i.value
        + ' (' + i.validationMessage + ')')""")
    print(f"[{mode}] POST /api/sites envoyé : {bool(posts)} | champs invalides : {invalid}")
    browser.close()


with sync_playwright() as p:
    for m in ("ville", "gps", "gps+alt", "hrz"):
        scenario(p, m)
