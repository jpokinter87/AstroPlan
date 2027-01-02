# Plan d'implémentation — Lot 6 : Campagnes multi-nuits

Spec de référence : [2027-01-02-lot6-campagnes-multi-nuits-design.md](../specs/2027-01-02-lot6-campagnes-multi-nuits-design.md)

## Étapes

1. **Module `campaigns.py` & routes Journal (alertes fin de saison + collections)**
   - Créer `src/astroplan/domain/campaigns.py` (`ProjectSeasonAlert`, `compute_project_season_alerts`, `CollectionItem`, `ChallengeCollection`, `compute_collections`).
   - Ajouter `GET /api/journal/season-alerts` et `GET /api/journal/collections` dans `src/astroplan/api/routes/journal.py`.
   - Écrire `tests/domain/test_campaigns.py` + tests API dans `tests/api/test_api.py`.
   - **Vérification** : `uv run --extra dev pytest -q tests/domain/test_campaigns.py tests/api/test_api.py`.

2. **Répartition par filtre & stratégie mixte Lune / sans-Lune (Backend)**
   - Ajouter `FilterShare`, `filter_shares` et `split_hint_fr` à `FilterRecommendation` (`src/astroplan/domain/models.py`) et implémenter `compute_filter_split` dans `src/astroplan/domain/filters.py`.
   - Ajouter `MixedMoonPhase`, `MixedMoonStrategy` et `mixed_strategy` à `NightSummary` (`src/astroplan/domain/night_summary.py`).
   - Ajouter `mixed_moon_strategy: bool = False` et `logged_minutes_by_filter` dans `PlanRequest` / `planner.py` et `ApiPlanRequest` / `api/routes/planner.py`, avec calcul `moon_frac` par créneau et guidage Lune / sans-Lune dans `_optimize_schedule`.
   - Ajouter des tests ciblés dans `tests/domain/test_filters.py`, `tests/domain/test_night_summary.py` et `tests/domain/test_planner.py`.
   - **Vérification** : `uv run --extra dev pytest -q tests/domain/ tests/api/`.

3. **Interface Journal : alertes fin de saison & Collections / challenges**
   - Mettre à jour `frontend/src/types/astro.ts` et `frontend/src/api/client.ts`.
   - Passer `onPinToPlanner` (épingle + bascule vers Planifier) et `nightDate` / `twilightMode` depuis `App.tsx` vers `JournalPage.tsx`.
   - Ajouter dans `JournalPage.tsx` : bandeau + badges « Fin de saison », onglet « Collections & challenges » avec filtres (`Tous`, `Restantes`, `Visibles ce soir`, `Terminées`) et actions `+ Journal` / `★ Planifier`.
   - Mettre à jour `frontend/src/pages/JournalPage.test.tsx`.

4. **Interface Planifier : stratégie mixte Lune / sans-Lune, répartition filtres & rappel fin de saison**
   - Mettre à jour `frontend/src/components/NightSummaryBanner.tsx` pour afficher la stratégie mixte quand présente.
   - Mettre à jour `frontend/src/pages/PlannerPage.tsx` : case « Stratégie mixte Lune / sans-Lune », rappel projets `En cours` en dernier mois favorable, et affichage des `filter_shares` + `split_hint_fr` sur chaque carte cible.
   - **Vérification** : `cd frontend && npm test && npm run build`.

5. **Qualité globale, documentation, manuel PDF & publication**
   - Mettre à jour `README.md` et `docs/manuel-utilisation.md`.
   - Exécuter `ruff format`, `ruff check`, `mypy src`, `uv run python scripts/build_mobile_assets.py`, `uv run --extra dev pytest -q`, `cd frontend && npm test && npm run build`.
   - Committer (`feat(campaigns): ...`), régénérer `docs/manuel-utilisation.pdf`, reconstruire `frontend/dist`, committer le PDF et pousser sur `origin main`.
