# Plan d'implémentation — Lot 5 : Météo astronomique enrichie

Spec de référence : [2027-01-02-lot5-meteo-enrichie-design.md](../specs/2027-01-02-lot5-meteo-enrichie-design.md)

## Étapes

1. **Seuil de vent configurable par rig (Backend & SQLite)**
   - Ajouter `max_wind_kmh: float | None = Field(default=None, ge=5.0, le=120.0, allow_inf_nan=False)` à `Rig` (`src/astroplan/domain/models.py`).
   - Ajouter la colonne `max_wind_kmh REAL` dans `SCHEMA_SQL` et une migration douce (`PRAGMA table_info(rigs)` → `ALTER TABLE`) dans `Database.init_schema()` (`src/astroplan/storage/database.py`).
   - Mettre à jour `RigRepository` (`_from_row`, `create`, `update`, `upsert`) dans `src/astroplan/storage/repositories.py`.
   - Vérifier / ajouter des tests dans `tests/storage/test_repositories.py` et `tests/services/test_config_exchange.py` (création, mise à jour, migration d'une DB sans colonne, export/import).
   - **Vérification** : `uv run --extra dev pytest tests/storage/ tests/services/test_config_exchange.py`.

2. **Enrichissement du service météo, semaine, route API & export PDF**
   - Étendre `WeatherHour` (`jet_stream_kmh`, `aerosol_optical_depth`, `dust_ug_m3`) et `WeatherForecast` (`max_gusts_kmh`, `mean_jet_stream_kmh`, `max_jet_stream_kmh`, `seeing_hint_fr`, `temp_min_c`, `temp_max_c`, `temp_delta_c`, `temp_max_drop_per_hour_c`, `focus_drift_risk`, `mean_aod`, `max_dust_ug_m3`, `transparency_hint_fr`) dans `src/astroplan/services/weather.py`.
   - Ajouter `wind_speed_250hPa,wind_speed_300hPa` à la requête Forecast Open-Meteo et calculer jet-stream + amplitude thermique + rafales max dans `parse_hourly`.
   - Ajouter le client Air Quality optionnel (`AIR_QUALITY_URL`, cache disque dédié `_aq.json`, repli hors-ligne et hors-portée J-2…J+5) dans `WeatherService.get_night_weather(..., include_aerosols: bool = False)` et exposer `include_aerosols: bool = False` sur `GET /api/weather` (`src/astroplan/api/routes/weather.py`).
   - Exposer `max_wind_kmh` et `max_gusts_kmh` sur `WeekNight` (`src/astroplan/services/week_ahead.py`).
   - Enrichir le résumé météo du PDF dans `src/astroplan/services/exporter.py`.
   - Écrire des tests unitaires ciblés dans `tests/services/test_services.py` et `tests/services/test_week_ahead.py` (jet-stream, ΔT, aérosols succès + échec/hors-ligne + date > J+5, rétrocompatibilité payload minimal).
   - **Vérification** : `uv run --extra dev pytest tests/services/test_services.py tests/services/test_week_ahead.py tests/api/`.

3. **Interface utilisateur (Types, utils, RigsPage, WeatherGrid, WeekAheadList, PlannerPage)**
   - Mettre à jour `frontend/src/types/astro.ts` (`Rig`, `WeatherHour`, `WeatherForecast`, `WeekNight`) et `frontend/src/api/client.ts` (`getWeather(..., includeAerosols)`).
   - Enrichir `frontend/src/utils/weather.ts` (métriques `jet_stream`, `aod`, `dust`, surcharge de seuil pour `gusts`, helper `rigWindStatus`, `seeingLevel`) et `frontend/src/utils/weather.test.ts`.
   - Ajouter le champ optionnel « Vent / rafales max (km/h) » dans `frontend/src/pages/RigsPage.tsx` (et résumé dans la liste des rigs).
   - Mettre à jour `frontend/src/components/WeatherGrid.tsx` (lignes Jet-stream / AOD / Poussières conditionnelles, coloration rafales adaptée au rig, badges `ΔT` + vent rig, case à cocher optionnelle « Aérosols / poussières »).
   - Mettre à jour `frontend/src/components/WeekAheadList.tsx` (badge discret si le vent/rafales dépasse la limite du rig actif).
   - Mettre à jour `frontend/src/pages/PlannerPage.tsx` (état `includeAerosols` persisté en `localStorage`, badges enrichis dans le bandeau météo, passage du rig actif / seuil de vent à `WeatherGrid` et `WeekAheadList`).
   - **Vérification** : `cd frontend && npm test && npm run build`.

4. **Qualité globale, documentation, manuel PDF & publication**
   - Mettre à jour `README.md` et `docs/manuel-utilisation.md` (section météo & matériel + confidentialité Air Quality).
   - Exécuter `ruff format --check`, `ruff check`, `mypy src`, `uv run python scripts/build_mobile_assets.py`, `uv run --extra dev pytest`, `cd frontend && npm test && npm run build`.
   - Committer (`feat(weather): ...`), régénérer `docs/manuel-utilisation.pdf` après bump automatique, reconstruire `frontend/dist`, committer le PDF et pousser sur `origin main`.
