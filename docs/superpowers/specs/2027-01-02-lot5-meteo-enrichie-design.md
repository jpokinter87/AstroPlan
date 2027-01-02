# Spec — Lot 5 : Météo astronomique enrichie

Date : 2027-01-02  
Périmètre : PC d'abord (moteur Python partagé PC / Pyodide + interface React PC).  
Référence : [Feuille de route](2027-01-01-feuille-de-route-evolutions.md#lot-5--météo-astronomique-enrichie).

---

## 1. Objectif

Aller au-delà de la seule couverture nuageuse pour aider l'astrophotographe à anticiper les quatre paramètres météo qui conditionnent la netteté et le taux de rebut sur le terrain :

1. **Jet-stream en altitude (250–300 hPa)** : indicateur simple de *seeing* atmosphérique (turbulence en haute troposphère).
2. **Amplitude thermique nocturne (`ΔT`)** : alerte de dérive de mise au point due à la dilatation thermique du tube au fil de la nuit.
3. **Aérosols et poussières (Open-Meteo Air Quality / CAMS)** : indicateur optionnel de transparence (brume, fumées, poussières sahariennes) avec repli hors-ligne et hors-portée totalement transparent.
4. **Seuil de vent maximal configurable par rig** : alerte personnalisée selon la prise au vent et la focale du matériel actif (un Newton 200/1000 tolère bien moins de vent qu'un objectif 135 mm ou un Seestar).

---

## 2. Architecture et contrats de données

### 2.1 Seuil de vent par rig (`Rig.max_wind_kmh`)

- **Modèle** (`src/astroplan/domain/models.py`) :
  - Ajout de `max_wind_kmh: float | None = Field(default=None, ge=5.0, le=120.0, allow_inf_nan=False)` sur `Rig`.
  - `None` signifie « non spécifié » (seuils génériques conservés : rafales ≤ 30 km/h vert, ≤ 45 km/h orange, > 45 km/h rouge ; aucune alerte spécifique rig).
- **Persistance SQLite** (`src/astroplan/storage/database.py` & `repositories.py`) :
  - Colonne `max_wind_kmh REAL` dans la table `rigs` (nullable).
  - Migration douce dans `Database.init_schema()` : si la colonne `max_wind_kmh` n'existe pas encore dans `PRAGMA table_info(rigs)`, exécuter `ALTER TABLE rigs ADD COLUMN max_wind_kmh REAL`.
  - Prise en compte dans `RigRepository._from_row`, `create`, `update`, `upsert`.
  - Rétrocompatibilité totale avec `ConfigBundle` v1 (`config_exchange.py`) et les anciens exports JSON (champ absent → `None`), ainsi qu'avec le contrat DriftApp (`test_contrat_driftapp.py`).

### 2.2 Jet-stream, amplitude thermique et rafales max (`WeatherService`)

- **Requête Open-Meteo Forecast** (`OPEN_METEO_URL`) :
  - Ajout des deux variables horaires `wind_speed_250hPa` et `wind_speed_300hPa` à la liste `hourly` existante (aucun appel réseau supplémentaire ; unité `km/h` par défaut d'Open-Meteo).
- **Par heure (`WeatherHour`)** :
  - `jet_stream_kmh: float | None = None` : maximum des vitesses disponibles à 250 hPa et 300 hPa, arrondi à 0,1 km/h.
  - `aerosol_optical_depth: float | None = None` : épaisseur optique des aérosols à 550 nm (AOD, sans unité, arrondi à 2 décimales).
  - `dust_ug_m3: float | None = None` : concentration en poussières minérales (`µg/m³`, arrondi à 1 décimale).
- **Synthèse nocturne (`WeatherForecast`)** :
  - `max_gusts_kmh: float | None = None` : rafale maximale de la nuit (calculée sur `hours[].gusts_kmh`).
  - `mean_jet_stream_kmh: float | None = None`, `max_jet_stream_kmh: float | None = None`, `seeing_hint_fr: str | None = None` :
    - `≤ 70 km/h` (< ~20 m/s) → `"Bon (jet calme)"`
    - `≤ 125 km/h` (~20–35 m/s) → `"Moyen (jet modéré)"`
    - `> 125 km/h` (> ~35 m/s) → `"Turbulent (jet-stream fort)"`
  - `temp_min_c: float | None = None`, `temp_max_c: float | None = None`, `temp_delta_c: float | None = None`, `temp_max_drop_per_hour_c: float | None = None`, `focus_drift_risk: bool = False` :
    - Calculés sur les heures nocturnes disposant d'une température (dès 2 points pour `temp_delta_c` et `temp_max_drop_per_hour_c`).
    - `focus_drift_risk = True` si `temp_delta_c >= 4.0` °C (seuil usuel de dérive de mise au point sur tube optique).
  - `mean_aod: float | None = None`, `max_dust_ug_m3: float | None = None`, `transparency_hint_fr: str | None = None` :
    - Calculés si des données Air Quality sont fusionnées :
      - Si `mean_aod > 0.35` ou `max_dust_ug_m3 > 50` → `"Transparence dégradée (brume / poussières)"`
      - Sinon si `mean_aod > 0.15` ou `max_dust_ug_m3 > 20` → `"Transparence moyenne (voile léger)"`
      - Sinon → `"Bonne transparence"`
- **Semaine (`WeekNight`)** :
  - Ajout de `max_wind_kmh: float | None = None` et `max_gusts_kmh: float | None = None` (remplis depuis `parse_hourly`, déjà disponible dans le payload 8 jours, sans aucun appel réseau supplémentaire).

### 2.3 Aérosols / poussières optionnels (Open-Meteo Air Quality)

- **URL** : `AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"`.
- **Variables** : `hourly=aerosol_optical_depth,dust`.
- **Portée temporelle** : CAMS couvre environ J-2 à J+5 ; en dehors de cette plage (`delta_days < -2 or delta_days > 5`), aucun appel Air Quality n'est effectué.
- **Activation** :
  - `GET /api/weather?site_id=...&night_date=...&twilight_mode=...&include_aerosols=false` (`include_aerosols` vaut `False` par défaut pour préserver la sobriété réseau et les tests/clients existants).
  - Cache disque dédié (`weather_<hash>_aq.json`, TTL 1 h, repli périmé hors-ligne si disponible).
  - Tout échec réseau ou réponse incomplète est absorbé proprement sans jamais empêcher l'affichage de la prévision météo principale.

---

## 3. Interface utilisateur (PC)

### 3.1 Page « Matériel (Rigs) » (`RigsPage.tsx`)
- Ajout d'un champ optionnel **« Vent / rafales max (km/h) »** dans le formulaire rig (laisser vide = seuils génériques), avec aide contextuelle (ex. 15–20 km/h Newton/SCT longue focale, 25–30 km/h lunette courte).
- Affichage discret du seuil configuré dans la liste des rigs si renseigné (ex. `· Vent ≤ 20 km/h`).

### 3.2 Bandeau météo & grille horaire (`PlannerPage.tsx`, `WeatherGrid.tsx`, `weather.ts`)
- **Bandeau synthèse météo** :
  - Conservation de la note nuageuse, nuages moyens et vent/rafales max.
  - Ajout des badges contextuels lorsqu'ils sont pertinents :
    - **Alerte vent rig** (`badge-danger`) si `rig.max_wind_kmh` est défini et que `max(max_gusts_kmh, max_wind_kmh)` le dépasse : `Vent > limite <rig> (rafales XX / limite YY km/h)`.
    - **Jet-stream / seeing** : badge discret (vert / jaune / rouge selon le niveau) indiquant `Seeing : Bon / Moyen / Turbulent (jet XX km/h)`, accompagné d'un rappel si la focale est exigeante (`pixel_scale_arcsec < 1.5"` et jet > 125 km/h).
    - **Amplitude thermique (`ΔT`)** : badge `badge-warning` si `focus_drift_risk` (`ΔT X,X °C : surveiller la mise au point`).
    - **Transparence / aérosols** : badge si activé et disponible (`AOD 0.12 · Bonne transparence`, ou alerte poussières si `max_dust_ug_m3 > 20`).
- **Grille horaire (`WeatherGrid.tsx`)** :
  - Case à cocher **« Aérosols / poussières (CAMS, J+5) »** (mémorisée dans `localStorage` sous `astroplan.weatherIncludeAerosols`, défaut `false`), rechargée immédiatement à la bascule.
  - Lignes dynamiques ajoutées uniquement quand la série contient au moins une valeur :
    - `Jet-stream km/h` (coloration `good` ≤ 70, `mid` ≤ 125, `bad` > 125).
    - `Aérosols (AOD)` (affiché à 2 décimales, `good` ≤ 0.15, `mid` ≤ 0.35, `bad` > 0.35).
    - `Poussières µg/m³` (`good` ≤ 20, `mid` ≤ 50, `bad` > 50).
  - Coloration de `Rafales km/h` adaptée au `max_wind_kmh` du rig actif quand il est configuré (`≤ 70 %` bon, `≤ 100 %` moyen, `> 100 %` mauvais), avec mention de la limite du rig dans le libellé ou l'en-tête.
  - Badges d'en-tête pour `ΔT` (ex. `ΔT 5,2 °C (12° → 7°)` + alerte mise au point si ≥ 4 °C) et alerte vent rig.
- **7 prochaines nuits (`WeekAheadList.tsx`)** :
  - Si le rig actif définit `max_wind_kmh` et qu'une nuit dépasse cette limite (en vent ou rafales), afficher un badge discret `badge-warning` `Vent > limite`.
- **Export PDF (`exporter.py`)** :
  - Compléter la ligne météo du rapport PDF avec le jet-stream, `ΔT` (si risque de dérive MAP) et l'alerte vent rig si présents.

---

## 4. Critères de succès & tests

- **Backend (pytest)** :
  - `Rig.max_wind_kmh` validé, persisté en SQLite, migré proprement sur une ancienne base sans la colonne, et préservé lors d'un round-trip export/import de configuration.
  - `WeatherService.parse_hourly` calcule `jet_stream_kmh`, `mean_jet_stream_kmh`, `max_jet_stream_kmh`, `seeing_hint_fr`, `max_gusts_kmh`, `temp_min_c`, `temp_max_c`, `temp_delta_c`, `temp_max_drop_per_hour_c`, `focus_drift_risk` ; reste 100 % tolérant aux anciens payloads sans jet-stream.
  - `WeatherService.get_night_weather(..., include_aerosols=True)` interroge Open-Meteo Air Quality, met en cache, fusionne AOD et poussières, calcule `transparency_hint_fr`, et se replie proprement hors-ligne / erreur HTTP / date > J+5.
  - `compute_week_ahead` remplit `max_wind_kmh` et `max_gusts_kmh` sur chaque `WeekNight`.
  - Contrat DriftApp (`test_contrat_driftapp.py`) et test croisé Pyodide (`test_pyodide_engine_answers_like_the_pc`) verts.
- **Frontend (vitest + tsc + vite build)** :
  - Tests unitaires dans `weather.test.ts` couvrant les seuils `jet_stream`, `aod`, `dust`, et `gusts` avec seuil personnalisé par rig, ainsi que le calcul d'alerte vent rig.
  - Build TypeScript + Vite sans erreur.
- **Documentation** : `README.md`, `docs/manuel-utilisation.md` et `docs/manuel-utilisation.pdf` synchronisés.
