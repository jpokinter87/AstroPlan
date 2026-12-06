# Fiabilité de la météo — plan

Spec : `docs/superpowers/specs/2026-12-06-fiabilite-meteo-design.md`.

1. **Calcul pur** `summarize_models(payload, night_bounds, timezone)` (TDD, `tests/services`) :
   moyennes par modèle sur la nuit, écart, libellé ; modèle sans données ignoré ; < 2 modèles → rien.
2. **Requête + cache** `get_model_spread()` ; branchée dans `get_night_weather` (appel en parallèle),
   silencieuse hors ligne. → test avec client HTTP simulé.
3. **Types et UI** : `WeatherForecast` TS ; badge + détail dans l'encadré météo de Planifier.
   → capture d'écran.
4. **Vérifs** : ruff, mypy, pytest, vitest, build ; README + manuel (+ PDF) ; commit `feat(meteo)`
   après accord.
