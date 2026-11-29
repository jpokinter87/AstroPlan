# Plan — « Est-ce que je sors ce soir ? » (pistes TonightPlan 1 à 7)

- **Date** : 2026-11-29
- **Spécification** : `docs/superpowers/specs/2026-11-29-pistes-tonightplan-design.md`
- **Principes** : un lot = une fonctionnalité verticale livrable (backend + frontend + tests),
  TDD sur la logique métier, un commit `feat(...)` par lot (release mineure via le hook),
  vérification réelle avant d'annoncer un lot terminé.

## Ordre des lots

| Lot | Piste | Contenu | Dépend de |
|---|---|---|---|
| L1 | 2 | Météo détaillée + fenêtre dégagée + option planificateur | — |
| L2 | 3 | Synthèse lunaire de la nuit | — |
| L3 | 1 | Les 7 prochaines nuits | L1 (parsing météo), L2 (`summarize_night`) |
| L4 | 5 | Exigences par cible (ciel, intégration) | — |
| L5 | 4 | Saison favorable par cible | — |
| L6 | 7 | Badge Lune, filtre débutant, direction, points cardinaux | — |
| L7 | 6 | GPS, géocodage, carte, ciel en mots | — |

L1 → L2 → L3 d'abord, car ils répondent à « est-ce que je sors ce soir ? ». Ensuite L4 et
L5 enrichissent le Catalogue, puis L6. L7 vient en dernier : c'est lui qui ajoute la
dépendance frontend (Leaflet) et de nouveaux appels réseau.

Vérification commune à chaque lot :
1. `uv run --extra dev ruff format --check src tests scripts` et `ruff check src tests scripts`
2. `uv run --extra dev mypy src`
3. `uv run --extra dev pytest`
4. `cd frontend && npx tsc --noEmit && npx vitest run && npm run build`
5. Parcours Playwright du lot sur une instance de test (`--port 8799 --data-dir` temporaire)

---

## L1 — Météo détaillée et fenêtre dégagée

1. **Test d'abord** `tests/services/test_services.py` : `find_clear_window` (fenêtre de
   3 h au milieu de la nuit, deux fenêtres de même durée → la plus précoce, aucune heure
   ≤ 30 %, heures `None`, fenêtre < 60 min ignorée, bornage aux limites de la nuit).
   → vérifier : tests en échec.
2. `services/weather.py` : variables `visibility`, `wind_gusts_10m`,
   `precipitation_probability` dans la requête ; champs de `WeatherHour` ; constantes
   `CLEAR_SKY_MAX_CLOUD_PCT`, `CLEAR_WINDOW_MIN_MINUTES` ; `find_clear_window` ; champs
   `clear_window_*` de `WeatherForecast`. → vérifier : tests verts, mock `respx` mis à jour.
3. **Test d'abord** `tests/domain/test_planner.py` : `plan_night` avec fenêtre restreinte
   (créneaux tous dans la fenêtre), fenêtre disjointe de la nuit (aucun plan + avertissement).
4. `domain/planner.py` (`PlanRequest.window_*`, intersection après `compute_night_bounds`),
   `api/routes/planner.py` (`ApiPlanRequest.window_*`). → vérifier : tests verts.
5. Frontend : types (`astro.ts`), grille horaire dépliable dans le bloc météo de
   `PlannerPage.tsx`, case « Planifier sur la fenêtre dégagée » (désactivée sans fenêtre).
6. Parcours Playwright : grille affichée, case cochée → créneaux dans la fenêtre.
7. Commit `feat(weather): grille horaire détaillée et planification sur la fenêtre dégagée`.

## L2 — Synthèse lunaire de la nuit

1. **Test d'abord** `tests/domain/test_night_summary.py` : catégories (nouvelle Lune → `DARK`,
   pleine Lune toute la nuit → `MOONLIT`, Lune levée en fin de nuit → `PARTIAL`), minutes
   sans Lune, segments ordonnés et contigus, verdicts de filtres aux seuils, types favorisés /
   à éviter, nuit polaire (durée 0).
2. `domain/night_summary.py` : `NightSummary`, `summarize_night`, constantes de seuils ;
   réutilise `CLUSTER_TYPES`, `NARROWBAND_TYPES`, `BROADBAND_FAINT_TYPES`.
3. `night_summary` dans `ApiPlanResponse` et `CatalogTonightResponse` (test `TestClient`).
4. Frontend : composant `NightSummaryBanner.tsx` (frise, filtres, types) dans Planifier et
   Catalogue.
5. Parcours Playwright : bandeau présent, dépliage, cohérence avec la Lune affichée.
6. Commit `feat(moon): synthèse lunaire de la nuit (frise, filtres, types conseillés)`.

## L3 — Les 7 prochaines nuits

1. **Test d'abord** : découpage d'une réponse Open-Meteo de 8 jours en 7 nuits (`respx`),
   cache `weather_week_*`, mode hors ligne (Lune et nuit servies, météo absente).
2. `services/weather.py` : `get_week_weather(site, start_date, twilight_mode)` réutilisant le
   parsing horaire de L1 ; `api/routes/weather.py` : `GET /api/weather/week`.
   Calculs astronomiques via `asyncio.to_thread` (comme la route existante).
3. Frontend : `api.getWeekAhead`, composant « Les 7 prochaines nuits » dans `PlannerPage.tsx`,
   mise en avant de la meilleure nuit, clic → `setNightDate`.
4. Parcours Playwright : 7 lignes, clic sur une nuit → date et plan mis à jour ; serveur hors
   ligne simulé → lignes sans météo.
5. Commit `feat(weather): vue des 7 prochaines nuits`.

## L4 — Exigences par cible

1. **Test d'abord** `tests/domain/test_requirements.py` : une cible par branche de
   l'heuristique, effet « difficile », brillance de surface prioritaire sur la magnitude,
   surcharge catalogue (`source = catalog`), compatibilité Bortle ↔ `SkyLevel`.
2. `domain/models.py` (`SkyLevel`, champs optionnels `min_sky` / `integration_hours` de
   `Target`), `domain/requirements.py` (`estimate_requirements`, `is_sky_compatible`).
3. `requirements` dans `TargetNightDetail` et `CatalogTonightItem` ; test `TestClient`.
4. Frontend : bloc « Ce qu'il faut » de la fiche ; case « Adaptées à mon ciel » et compteur
   « N cibles de plus sous un ciel plus noir » (filtrage client) ; Journal : objectif
   pré-rempli.
5. Parcours Playwright : bloc présent, case et compteur cohérents avec le Bortle du site.
6. Commit `feat(catalog): exigences par cible (ciel minimum, temps d'intégration)`.

## L5 — Saison favorable

1. **Test d'abord** `tests/domain/test_season.py` : cible circumpolaire (12 mois), cible
   d'hiver (Orion : mois favorables en hiver, idéal décembre–janvier pour 45° N), cible jamais
   visible (aucun mois), cache mémoire (deuxième appel identique sans recalcul).
2. `domain/season.py` : `compute_season` vectorisé ; cache dans le conteneur d'application
   (clé site + horizon + année + crépuscule).
3. Route `GET /api/catalog/season` ; test de performance (< 3 s à froid sur les cibles curées,
   < 50 ms à chaud) dans `tests/domain/test_season.py`, sur le modèle de
   `test_performance_300_targets_under_half_second` (`tests/domain/test_astronomy.py:145`).
4. Frontend : barre de 12 mois dans la fiche, menu « Saison » dans le Catalogue.
5. Parcours Playwright : barre affichée, filtre « Ce mois-ci » cohérent.
6. Commit `feat(catalog): saison favorable par cible`.

## L6 — Petits ajouts

1. **Test d'abord** : secteur d'azimut (bords 22,5° / 337,5°, 0°/360°), `best_azimuth_deg`
   égal à l'azimut au maximum d'altitude ; `matchesDirection` / filtre débutant en Vitest.
2. Backend : `best_azimuth_deg` dans `CatalogTonightItem`.
3. Frontend : badge « Sensible à la Lune » (`filters.moon_warning`), filtres « Débutant » et
   « Direction » du Catalogue, repères cardinaux dans `AltitudeChart.tsx`.
4. Parcours Playwright : filtres et badge, repères visibles sur la courbe.
5. Commit `feat(catalog): badge Lune, filtres débutant et direction, repères cardinaux`.

## L7 — Aide à la création d'un site

1. **Test d'abord** : route `GET /api/sites/geocode` (`respx` : résultats, liste vide, panne
   réseau → message hors ligne, requête vide → 422) ; correspondance ciel en mots ↔ Bortle
   (Vitest).
2. Backend : `services/geocoding.py` (`httpx`, timeout 5 s, 8 résultats max),
   `api/routes/sites.py` : route `geocode`.
3. Frontend : dépendance `leaflet` (+ types) ; dans `SitesPage.tsx` : bouton « Ma position »,
   champ de recherche de ville, carte chargée à la demande avec attribution OSM, sélecteur
   de ciel en mots.
4. README : confidentialité (géocodage et tuiles déclenchés par l'utilisateur).
5. Parcours Playwright : géolocalisation simulée, recherche (réseau simulé), clic carte →
   champs mis à jour, ciel « Campagne » → Bortle 4.
6. Commit `feat(sites): position GPS, recherche de ville, carte et ciel décrit en mots`.

---

## Suivi

Après chaque lot : mettre à jour la colonne « Statut » ci-dessous, pousser, vérifier la CI et la
release, puis vérifier la mise à jour via **↻ MAJ** sur une instance de test si le lot touche
le frontend.

| Lot | Statut |
|---|---|
| L1 | fait (grille météo, fenêtre dégagée, option du planificateur) |
| L2 | fait (synthèse lunaire : frise, verdicts de filtres, types conseillés) |
| L3 | fait (7 prochaines nuits : un appel Open-Meteo, Lune hors ligne, meilleure nuit) |
| L4 | fait (ciel minimum + intégration, case « Adaptées à mon ciel », objectif du Journal ; seuils galaxies recalibrés 23/24) |
| L5 | fait (saison favorable : barre des 12 mois, menu « Saison », cache mémoire ; ~1 s à froid) |
| L6 | fait (badge « ☾ Lune » + infobulle, filtres Débutant et Direction, repères cardinaux en mode une cible) |
| L7 | fait (Ma position, recherche de ville via le backend, carte Leaflet/OSM à la demande, ciel en mots, README confidentialité) |
