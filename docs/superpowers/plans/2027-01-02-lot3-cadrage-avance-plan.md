# Lot 3 — Cadrage avancé — plan

Spec : `docs/superpowers/specs/2027-01-02-lot3-cadrage-avance-design.md`.

1. **Backend — Optique, stockage & exports (TDD)** :
   - `src/astroplan/domain/models.py` : `center_ra_deg`, `center_dec_deg` (optionnels) sur `FramingAnalysis`, plus `NearbyTarget`.
   - `src/astroplan/domain/optics.py` : projection gnomonique inverse, `find_nearby_targets`, support du centre personnalisé dans `analyze_framing` et `_build_mosaic_panels`, et `rig_framing_rank`.
   - `src/astroplan/storage/database.py` & `repositories.py` : table `framing_centers` et méthodes `get_framing_center` / `framing_center_map` / `set_framing_center` / `clear_framing_center`.
   - `src/astroplan/domain/planner.py` & `services/exporter.py` : propagation de `framing_center_by_target` et reprise des coordonnées du centre réel dans CSV et PDF.

2. **Backend — Routes API & tests** :
   - `src/astroplan/api/routes/rigs.py` : `GET/PUT/DELETE /api/rigs/{rig_id}/framing-center/{target_id}`.
   - `src/astroplan/api/routes/catalog.py` : `GET /api/catalog/{target_id}/nearby`, `GET /api/catalog/{target_id}/rig-comparison`, support du centre dans `/framing`, `/tonight` et `/detail`.
   - `src/astroplan/api/routes/planner.py` : `framing_center_by_target` dans `/plan` et `/evaluate`.
   - Tests unitaires (`tests/domain/test_optics.py`) et API (`tests/api/test_api.py`).

3. **Frontend — Géométrie sphérique, types & client API (TDD)** :
   - `frontend/src/types/astro.ts` & `frontend/src/api/client.ts`.
   - `frontend/src/utils/framing.ts` (+ `.test.ts`) : projections gnomoniques directes/inverses pour le glissement fluide à 60 FPS et test d'inclusion d'un voisin dans le champ.

4. **Frontend — UI `MosaicPreview`, `PlannerPage` & `CatalogPage`** :
   - `MosaicPreview.tsx` : marqueurs des voisins sur DSS2, mode « ✥ Décentrer » + « Recentrer », liste des voisins avec « Centrer duo », affichage/copie des coordonnées J2000 du centre réel.
   - `PlannerPage.tsx` : prise en compte du changement de centre à la fermeture de la modale (`onCenterChange`), affichage du centre J2000 si décentré.
   - `CatalogPage.tsx` : tableau « Quel rig choisir ? » (si ≥ 2 rigs) avec bouton « Activer ».

5. **Vérifications & Documentation** :
   - `ruff format`, `ruff check`, `mypy src`, reconstruction roue Pyodide + `pytest`, `npm test`, `npm run build`.
   - `README.md`, `docs/manuel-utilisation.md`, régénération `docs/manuel-utilisation.pdf`, commit & push sur `origin main`.
