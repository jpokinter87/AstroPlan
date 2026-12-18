# Android v2 — Météo — plan

Spec : `../specs/2026-12-18-android-v2-meteo-design.md`. Point de reprise :
`2026-12-17-android-avancement.md` (section v2).

## Lot M1 — Moteur : prévision gardée hors ligne (PC + mobile)

1. Tests d'abord (`tests/services/test_week_ahead.py`, `test_services.py`) :
   cache périmé + hors ligne → prévision rendue, `stale` vrai ; instantané écrit par « 7 nuits »
   puis relu le lendemain (date de début différente) hors ligne, pour la nuit et pour la semaine ;
   `fetched_at_utc` = heure du cache. → vérifier : les tests échouent.
2. `WeatherService` : repli périmé dans `_fetch_payload`, instantané par lieu, champs
   `fetched_at_utc` / `stale` dans `WeatherForecast` et `WeekAhead`, types TS `types/astro.ts`.
   → vérifier : `pytest` complet, `ruff`, `mypy`, test croisé mobile.
3. Commit `feat(meteo): …` (bump mineur).

## Lot M2 — Mobile : bandeau et feuille Météo

1. Fonctions pures testées (`tonight/weather.ts`) : libellé d'âge, lignes horaires, icône.
2. `WeatherBanner`, `WeatherSheet` (heures + 7 nuits), feuille `"weather"` dans `App.tsx`,
   chargement dans `TonightPage`. → vérifier : `tsc`, vitest, captures Chromium (4 thèmes),
   puis téléphone avec réseau et en mode avion.
3. Commit `feat(mobile): …`, APK.

## Lot M3 — Fenêtre dégagée

1. Interrupteur dans `OptionsSheet`, attente de la météo, fenêtre transmise au plan ;
   `highlight` sur `NightTimeline`. → vérifier : vitest, plan restreint sur le téléphone, PC
   inchangé (vitest PC).
2. Commit `feat(mobile): …`.

## Lot M4 — Documentation et annonce

README (section Android), manuel + PDF, point de reprise mis à jour, message à Serge.
