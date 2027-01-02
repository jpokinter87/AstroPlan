# Plan d'implémentation — Lot 7 : Cibles personnalisées & Comètes brillantes

Spec de référence : [2027-01-02-lot7-cibles-perso-cometes-design.md](../specs/2027-01-02-lot7-cibles-perso-cometes-design.md)

## Étapes

1. **Type `ObjectType.COMET` & moteur orbital (`src/astroplan/domain/comets.py`)**
   - Ajouter `ObjectType.COMET = "COMET"` dans `models.py` et son traitement dans `catalog/repository.py`, `filters.py`, `requirements.py`, `exposure.py`.
   - Créer `src/astroplan/domain/comets.py` : `CometElements`, `CometEphemeris`, `parse_mpc_soft00cmt`, `compute_comet_ephemeris` (elliptique/parabolique/hyperbolique + Terre Astropy hors-ligne), `comet_to_target`.
   - Écrire `tests/domain/test_comets.py` et vérifier `uv run --extra dev pytest -q tests/domain/test_comets.py tests/domain/test_filters.py`.

2. **Persistance SQLite & résolution unifiée (`database.py`, `repositories.py`, `deps.py`)**
   - Ajouter les tables `custom_targets` et `comets` dans `SCHEMA_SQL` (`src/astroplan/storage/database.py`).
   - Ajouter `CustomTarget`, `CustomTargetRepository` et `CometRepository` dans `src/astroplan/storage/repositories.py`.
   - Ajouter `custom_targets`, `comets` et `resolve_target(target_id, night_date=None)` dans `AppContainer` (`src/astroplan/api/deps.py`).
   - Utiliser `c.resolve_target` dans `catalog.py`, `planner.py`, `journal.py` (et inclure cibles perso / comètes dans `/api/catalog/search`).

3. **Routes REST `/api/custom-targets` et `/api/comets`**
   - Créer `src/astroplan/api/routes/custom.py` (CRUD cibles perso, `GET /api/comets`, `POST /api/comets/sync-mpc`, `POST /api/comets/import-text`, `DELETE /api/comets/{id}`).
   - Enregistrer le routeur dans `src/astroplan/api/app.py`.
   - Écrire des tests API complets dans `tests/api/test_api.py` (CRUD cibles perso, sync MPC mocké + hors-ligne, import texte, visibilité comètes, planification avec cible perso & comète épinglées).
   - **Vérification** : `uv run --extra dev pytest -q tests/domain/test_comets.py tests/storage/ tests/api/`.

4. **Interface utilisateur (`coordinates.ts`, `types`, `client`, `CatalogPage.tsx`)**
   - Ajouter `COMET` dans `frontend/src/types/astro.ts` et `frontend/src/utils/format.ts` (`OBJECT_TYPE_LABELS`).
   - Créer `frontend/src/utils/coordinates.ts` + `frontend/src/utils/coordinates.test.ts` (parsing AD/Déc décimal et sexagésimal).
   - Ajouter les méthodes `customTargets` & `comets` dans `frontend/src/api/client.ts`.
   - Enrichir `frontend/src/pages/CatalogPage.tsx` avec la bascule `Catalogue DSO` / `Mes cibles` / `Comètes` et leur intégration complète avec la fiche détail, le cadrage DSS2, l'épinglage et le Journal.
   - **Vérification** : `cd frontend && npm test && npm run build`.

5. **Qualité globale, documentation, manuel PDF & publication**
   - Mettre à jour `README.md` et `docs/manuel-utilisation.md` (cibles perso, comètes MPC, mention confidentialité).
   - Exécuter `ruff format`, `ruff check`, `mypy src`, `uv run python scripts/build_mobile_assets.py`, `uv run --extra dev pytest -q`, `cd frontend && npm test && npm run build`.
   - Committer (`feat(comets): ...`), régénérer `docs/manuel-utilisation.pdf`, reconstruire `frontend/dist`, committer le PDF et pousser sur `origin main`.
