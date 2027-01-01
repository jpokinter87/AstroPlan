# Lot 1 — Ergonomie du planificateur & Mode « En direct » — plan

Spec : `docs/superpowers/specs/2027-01-01-lot1-ergonomie-planificateur-design.md`.

1. **Backend — Exclusions & Prochaine Nouvelle Lune (TDD)** :
   - `src/astroplan/domain/astronomy.py` : ajouter `compute_next_new_moon_date(from_date, tz_name)` (vectorisé sur 35 nuits via Astropy, 100 % hors-ligne).
   - `src/astroplan/domain/planner.py` : ajouter `excluded_target_ids: list[str]` à `PlanRequest` et filtrer dans `_build_candidates` (une cible épinglée prime).
   - `src/astroplan/api/routes/planner.py` : exposer `excluded_target_ids` dans `ApiPlanRequest` et `next_new_moon_date` dans `ApiPlanResponse`.
   - Tests unitaires & API (`tests/domain/test_astronomy.py`, `tests/domain/test_planner.py`, `tests/api/test_planner_api.py`, `tests/api/test_contrat_driftapp.py`).

2. **Frontend — Helpers purs (TDD)** :
   - `frontend/src/utils/liveNight.ts` (+ `.test.ts`) : décalage de date ISO (`shiftIsoDate`), calcul de l'état en direct (`describeLiveNight` : cible active, prochain événement, délai avant début de nuit).
   - Types TS (`frontend/src/types/astro.ts`) et client API (`frontend/src/api/client.ts`) : `excluded_target_ids` et `next_new_moon_date`.

3. **Frontend — Graphique & Frise enrichis** :
   - `frontend/src/components/NightTimeline.tsx` (+ tests) : prop optionnelle `nowMs?: number` → curseur vertical « Maintenant » si dans la nuit.
   - `frontend/src/components/AltitudeChart.tsx` (+ tests) : props optionnelles `nowMs?: number` (curseur vertical « Maintenant ») et `weatherHours?: WeatherHour[]` (ruban nuageux horaire + mention nuages dans l'infobulle au survol).
   - `frontend/src/styles/theme.css` : styles légers pour le curseur « Maintenant », la barre de raccourcis date et le bandeau en direct (compatibles avec les 4 thèmes dont Nuit rouge pur).

4. **Frontend — Intégration dans `PlannerPage.tsx`** :
   - Recalcul automatique cohérent (avec debounce 250 ms sur `minSlotMinutes` / `transitionMinutes`).
   - Raccourcis de date (`◀`, `Ce soir`, `▶`, `🌑 Nouvelle Lune`).
   - Gestion des `excludedTargetIds` (badges réversibles + bouton `Effacer`) et actions sur chaque carte planifiée (`↻ Remplacer`, `✕ Exclure`, `★ Épingler`, `+ Journal`).
   - Passage de `highlight={clearWindow}`, `nowMs` et `weatherHours` à `NightTimeline` / `AltitudeChart`, plus affichage du bandeau « En direct » quand pertinent.

5. **Vérifications & Documentation** :
   - `uv run --extra dev ruff format --check src tests scripts`
   - `uv run --extra dev ruff check src tests scripts`
   - `uv run --extra dev mypy src`
   - `uv run --extra dev pytest`
   - `cd frontend && npm run build && npm test`
   - Mise à jour de `README.md`, `docs/manuel-utilisation.md` et régénération de `docs/manuel-utilisation.pdf`.
   - Commit & push sur `origin main` après validation.
