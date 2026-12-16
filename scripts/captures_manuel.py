"""Régénère les captures d'écran du manuel (docs/images/manuel/*.png).

Usage (depuis la racine du dépôt, après `cd frontend && npm run build`) :
    uv run --with playwright==1.49.1 python scripts/captures_manuel.py
(la première fois : `uv run --with playwright==1.49.1 playwright install chromium`)

AstroPlan est lancé sur un dossier de données temporaire : seuls le site et le matériel
d'exemple apparaissent, jamais les données personnelles de `data/`.
"""

from __future__ import annotations

import json
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import date
from pathlib import Path
from typing import Any

from playwright.sync_api import Locator, Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "images" / "manuel"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def api(base: str, path: str, payload: dict[str, object] | None = None) -> object:
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        base + path, data=data, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read() or b"null")


def wait_ready(base: str) -> None:
    for _ in range(60):
        try:
            api(base, "/api/sites")
            return
        except OSError:
            time.sleep(0.5)
    sys.exit("AstroPlan n'a pas démarré")


def seed_journal(base: str) -> None:
    """Un projet en cours avec deux séances, pour illustrer le Journal."""
    api(
        base,
        "/api/journal/projects",
        {"target_id": "M31", "status": "in_progress", "goal_hours": 6},
    )
    for day, count in (("2026-10-12", 40), ("2026-10-20", 55)):
        minutes = count * 180 / 60
        api(
            base,
            "/api/journal/logs",
            {
                "target_id": "M31",
                "session_date": day,
                "filter_used": "UV_IR_CUT",
                "exposure_count": count,
                "sub_exposure_sec": 180,
                "total_minutes": minutes,
            },
        )


def card(page: Page, title: str) -> Locator:
    """Le panneau (.card) le plus proche dont le titre contient `title`."""
    return page.locator(".card-title", has_text=title).first.locator(
        "xpath=ancestor::*[contains(concat(' ', @class, ' '), ' card ')][1]"
    )


def shot(target: Page | Locator, name: str, ext: str = "png") -> None:
    """Capture en PNG, ou en JPEG (`ext="jpg"`, qualité 85) : bien plus léger pour le ciel."""
    path = OUT / f"{name}.{ext}"
    options: dict[str, Any] = {"type": "jpeg", "quality": 85} if ext == "jpg" else {}
    if isinstance(target, Page):
        target.screenshot(path=path, **options)
    else:
        # Fenêtre assez haute pour que le bloc tienne sans défiler : sinon la barre
        # d'en-tête collante recouvre son haut.
        page = target.page
        size = page.viewport_size
        assert size is not None
        page.set_viewport_size({"width": size["width"], "height": 2400})
        page.wait_for_timeout(500)
        target.screenshot(path=path, **options)
        page.set_viewport_size(size)
    print(f"  {path.relative_to(ROOT)}")


def tab(page: Page, name: str) -> None:
    page.get_by_role("button", name=name, exact=True).click()
    page.wait_for_timeout(2500)


def capture(base: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(
            viewport={"width": 1400, "height": 640}, locale="fr-FR", device_scale_factor=1.5
        )
        page.goto(base)
        page.get_by_text("Programme de la nuit").wait_for(timeout=60_000)
        page.wait_for_timeout(2000)

        # 3. L'écran
        shot(page, "ecran-general")

        # 4. Sites & Horizons
        tab(page, "Sites & Horizons")
        shot(card(page, "Configuration"), "site-configuration")
        shot(card(page, "Masque d'occultation"), "site-horizon")

        # 5. Matériel
        tab(page, "Matériel")
        page.set_viewport_size({"width": 1400, "height": 1000})
        shot(page, "materiel")
        page.set_viewport_size({"width": 1400, "height": 640})

        # 6. Météo & conditions (bloc déplié)
        tab(page, "Planifier")
        meteo = page.locator("section.collapsible", has_text="Météo & conditions nocturnes").first
        if meteo.get_attribute("data-open") != "true":
            meteo.locator(".collapsible-toggle").first.click()
            page.wait_for_timeout(1500)
        shot(meteo, "meteo-conditions")
        meteo.locator(".collapsible-toggle").first.click()

        # 7. Préparer la soirée
        shot(
            page.locator("section.collapsible", has_text="Paramètres de la soirée").first,
            "parametres-soiree",
        )
        shot(
            page.locator("section.collapsible", has_text="Programme de la nuit").first,
            "programme-nuit",
        )
        page.wait_for_function(
            """() => [...document.querySelectorAll('.target-thumb img')]
                .every((img) => img.complete && img.naturalWidth > 0)""",
            timeout=60_000,
        )
        shot(
            page.locator("section.collapsible", has_text="Détails des cibles planifiées").first,
            "fiches-cibles",
        )

        # 8. Catalogue
        tab(page, "Catalogue")
        page.set_viewport_size({"width": 1400, "height": 1000})
        page.wait_for_timeout(1500)
        # Miniatures des premières lignes (Internet, dossier de données vierge)
        page.wait_for_function(
            """() => [...document.querySelectorAll('.list-item .target-thumb img')]
                .slice(0, 6).every((img) => img.complete && img.naturalWidth > 0)""",
            timeout=60_000,
        )
        shot(page, "catalogue")
        apercu = card(page, "Aperçu cadrage")
        page.wait_for_timeout(3000)  # image du ciel (Internet)
        shot(apercu, "cadrage-orientation")

        # Photo HD avec les cadres de trois rigs (deux smartscopes ajoutés pour l'exemple)
        for rig in (
            {
                "name": "Seestar S50",
                "category": "smart_telescope",
                "focal_length_mm": 250,
                "aperture_mm": 50,
                "sensor_width_mm": 3.13,
                "sensor_height_mm": 5.57,
                "pixel_size_um": 2.9,
                "allow_camera_rotation": False,
            },
            {
                "name": "DWARFLAB Draco",
                "category": "smart_telescope",
                "focal_length_mm": 340,
                "aperture_mm": 90,
                "sensor_width_mm": 9.83,
                "sensor_height_mm": 7.37,
                "pixel_size_um": 2.4,
                "allow_camera_rotation": True,
            },
        ):
            api(base, "/api/rigs", rig)
        page.get_by_placeholder("Ex: M31", exact=False).fill("M51")
        page.wait_for_timeout(2000)
        page.locator(".list-item .target-thumb").first.click()
        picker = page.locator(".rig-overlay-picker summary")
        picker.click()
        for label in page.locator(".rig-overlay-menu label").all():
            label.click()
        picker.click()
        page.wait_for_function(
            """() => {
                const img = document.querySelector('.hd-stage-image');
                return img && img.complete && img.naturalWidth > 0
                    && document.querySelectorAll('.hd-overlay rect').length === 3;
            }""",
            timeout=60_000,
        )
        page.wait_for_timeout(500)
        shot(page.locator(".hd-modal-box"), "photo-hd-cadres", ext="jpg")
        page.keyboard.press("Escape")

        # 9. Journal
        tab(page, "Journal")
        page.set_viewport_size({"width": 1400, "height": 560})
        shot(page, "journal")

        # 10. Thème Nuit
        tab(page, "Planifier")
        page.get_by_role("button", name="Nuit", exact=True).click()
        page.set_viewport_size({"width": 1400, "height": 640})
        page.wait_for_timeout(1000)
        shot(page, "theme-nuit")
        browser.close()


def main() -> None:
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="astroplan-captures-") as data:
        server = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "astroplan.cli",
                "--port",
                str(port),
                "--no-browser",
                "--data-dir",
                data,
            ],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            wait_ready(base)
            seed_journal(base)
            print(f"Captures du {date.today():%d/%m/%Y} :")
            capture(base)
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
