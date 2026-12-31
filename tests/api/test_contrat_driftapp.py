"""Contrat de l'API avec l'onglet « Planification » de DriftApp.

DriftApp (``core/astroplan_client.py`` et ``web/static/js/planning.js``) lit les champs
ci-dessous. Il ne contrôle qu'une version *minimale* d'AstroPlan : un champ renommé ou
supprimé casserait l'onglet sans avertissement. Si ce test échoue, garder l'ancien champ, ou
adapter DriftApp et le publier avant AstroPlan.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.config import AppConfig

NOM = "PN MWP 1"

# « [] » : premier élément de la liste.
CHAMPS_SITE = ("id", "name", "is_default", "min_useful_altitude_deg", "horizon_points")
CHAMPS_POINT_HORIZON = ("azimuth_deg", "altitude_deg")
CHAMPS_MATERIEL = ("rig.id", "rig.name", "rig.is_default")
CHAMPS_SOIREE = (
    "night_bounds.night_start_utc",
    "night_bounds.night_end_utc",
    "night_bounds.duration_minutes",
    "night_bounds.warning_fr",
    "moon.phase_name_fr",
    "moon.illumination_pct",
    "moon.rise_utc",
    "moon.set_utc",
    "night_summary.headline_fr",
    "warnings_fr",
    "plans.[].warnings_fr",
    "plans.[].slots.[].start_utc",
    "plans.[].slots.[].end_utc",
    "plans.[].slots.[].duration_minutes",
    "plans.[].slots.[].max_altitude_deg",
    "plans.[].slots.[].transit_utc",
    "plans.[].slots.[].warnings_fr",
    "plans.[].slots.[].target.id",
    "plans.[].slots.[].target.common_name_fr",
    "plans.[].slots.[].target.ra_deg",
    "plans.[].slots.[].target.dec_deg",
    "plans.[].slots.[].framing.status",
    "plans.[].slots.[].framing.rows",
    "plans.[].slots.[].framing.cols",
    "plans.[].slots.[].framing.total_panels",
    "plans.[].slots.[].filters.ideal_filters",
    "plans.[].slots.[].filters.moon_warning",
)
SERIES_COURBE = ("sample_times_utc", "sample_altitudes_deg", "sample_azimuths_deg")


def _manquants(donnees: Any, chemins: tuple[str, ...]) -> list[str]:
    """Chemins absents de ``donnees`` (un champ présent mais nul est accepté)."""
    absents = []
    for chemin in chemins:
        valeur = donnees
        for cle in chemin.split("."):
            if cle == "[]":
                trouve = isinstance(valeur, list) and bool(valeur)
                valeur = valeur[0] if trouve else None
            else:
                trouve = isinstance(valeur, dict) and cle in valeur
                valeur = valeur[cle] if trouve else None
            if not trouve:
                absents.append(chemin)
                break
    return absents


def test_contrat_onglet_planification_driftapp(tmp_path: Path) -> None:
    """Rejoue les appels de DriftApp, dans son ordre, et vérifie tout ce qu'il lit."""
    config = AppConfig.from_env(data_dir=tmp_path / "data")
    client = TestClient(create_app(config=config, seed_starter=True))

    # Version : DriftApp la compare à sa version minimale, « X.Y.Z ».
    version = client.get("/api/health").json()["version"]
    assert [int(n) for n in version.split(".")[:3]] >= [0, 26, 0]

    site = client.get("/api/sites").json()[0]
    assert _manquants(site, CHAMPS_SITE) == []
    points = client.put(
        f"/api/sites/{site['id']}",
        json={**site, "horizon_points": [{"azimuth_deg": 90, "altitude_deg": 15}]},
    )
    assert points.status_code == 200, points.text
    site = client.get("/api/sites").json()[0]
    assert _manquants(site["horizon_points"][0], CHAMPS_POINT_HORIZON) == []

    materiel = client.get("/api/rigs").json()[0]
    assert _manquants(materiel, CHAMPS_MATERIEL) == []

    ids = {"site_id": site["id"], "rig_id": materiel["rig"]["id"], "night_date": "2026-12-03"}
    reponse = client.post(
        "/api/planner/plan",
        json={
            **ids,
            "target_count": 1,
            "pinned_free_targets": [{"name": NOM, "ra_deg": 319.283, "dec_deg": 46.717}],
        },
    )
    assert reponse.status_code == 200, reponse.text
    soiree = reponse.json()
    assert _manquants(soiree, CHAMPS_SOIREE) == []

    # Une courbe par cible, sous son identifiant : trois séries non vides, de même longueur.
    plan = soiree["plans"][0]
    courbe = soiree["curves_by_target"][plan["slots"][0]["target"]["id"]]
    assert _manquants(courbe, SERIES_COURBE) == []
    longueurs = {len(courbe[serie]) for serie in SERIES_COURBE}
    assert len(longueurs) == 1 and longueurs != {0}

    # Enregistrement : liste, suppression de la soirée du même nom, création.
    session = {**ids, "name": f"DriftApp — {NOM} — 03/12", "target_count": 1, "plan": plan}
    creee = client.post("/api/planner/sessions", json=session)
    assert creee.status_code == 201, creee.text
    listee = client.get("/api/planner/sessions").json()[0]
    assert (listee["id"], listee["name"]) == (creee.json()["id"], session["name"])
    assert client.delete(f"/api/planner/sessions/{listee['id']}").is_success
    assert client.get("/api/planner/sessions").json() == []
