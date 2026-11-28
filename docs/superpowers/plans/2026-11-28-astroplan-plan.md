# Plan de développement — AstroPlan

- **Date** : 2026-11-28
- **Spécification de référence** : `docs/superpowers/specs/2026-11-28-astroplan-design.md`
- **Principes directeurs** : développement incrémental par phases verticales vérifiables, TDD sur toute la logique métier et astronomique, commandes Python via `uv run --extra dev`, aucune abstraction spéculative.

---

## Vue d'ensemble des phases

| Phase | Contenu principal | Livrable vérifiable |
| :--- | :--- | :--- |
| **Phase 0** | Socle projet Python (`uv`), outillage qualité et squelette Frontend Vite/React/TS | `pytest`, `ruff`, `mypy` et `npm run build` verts sur le squelette |
| **Phase 1** | Cœur optique, mosaïque, horizon `.hrz` et moteur de filtres | Tests unitaires purs 100 % verts sur formules et cas limites |
| **Phase 2** | Moteur astronomique hors-ligne (`astropy`) | Éphémérides, crépuscules, Lune, méridien, fenêtres multi-intervalles (< 0.5 s / 300 cibles) |
| **Phase 3** | Catalogue DSO embarqué (curaté FR + OpenNGC) | Recherche et fiches complètes 100 % hors-ligne |
| **Phase 4** | Scoring multi-critères & planificateur 1 / 2 / 3 objets | Optimiseur exact avec cibles épinglées et plans alternatifs |
| **Phase 5** | Persistance SQLite, préréglages matériel & Journal multi-nuits | CRUD complet + migrations + suivi d'intégration |
| **Phase 6** | API FastAPI, services DSS/Open-Meteo (avec cache) & exports PDF/JSON/CSV | API testable via `TestClient` + génération PDF/JSON/CSV réelle |
| **Phase 7** | Interface web React/TS (5 écrans, composants SVG, mode vision nocturne) | Application interactive complète dans le navigateur |
| **Phase 8** | Assemblage statique, CLI `astroplan`, validation E2E & README | `uv run astroplan` lance toute l'app ; suite complète verte |

---

## Phase 0 — Socle projet & outillage

### Fichiers à créer
- `pyproject.toml` :
  - Dépendances runtime : `fastapi`, `uvicorn[standard]`, `pydantic`, `astropy`, `numpy`, `httpx`, `reportlab`, `timezonefinder` (détection auto fuseau IANA depuis lat/lon).
  - Dépendances `[project.optional-dependencies] dev` : `pytest`, `pytest-asyncio`, `ruff`, `mypy`, `respx` (mock HTTP propre pour DSS / Open-Meteo).
  - Entrypoint `[project.scripts]` : `astroplan = "astroplan.cli:main"`.
  - Configuration `ruff` (ligne 100, règles standard), `mypy` (typage strict sur `src/astroplan/domain`), `pytest`.
- `.gitignore` (Python, `.venv`, `data/`, `frontend/node_modules`, `frontend/dist`, caches).
- `src/astroplan/__init__.py`, `src/astroplan/config.py`.
- `frontend/` : squelette Vite + React + TypeScript + Vitest (configuration proxy `/api` → `http://127.0.0.1:8000`).

### Critères de succès & vérification
- `uv sync --extra dev` réussit.
- `uv run --extra dev ruff check .` et `uv run --extra dev mypy src` passent sans erreur.
- `uv run --extra dev pytest` s'exécute proprement.
- `cd frontend && npm install && npm run build` réussit.

---

## Phase 1 — Optique, mosaïque, horizon `.hrz` et filtres (TDD)

### Fichiers à créer
- `src/astroplan/domain/models.py` : modèles Pydantic/dataclasses typés (`HorizonPoint`, `Site`, `Rig`, `OpticsSummary`, `MosaicPanel`, `FramingAnalysis`, `FilterRecommendation`, `Target`, `ObjectType`, `SensorType`, `FilterCode`).
- `src/astroplan/domain/optics.py` :
  - Calcul `effective_focal_length_mm`, `f_ratio`, `fov_width_deg`, `fov_height_deg`, `fov_diagonal_deg`, `pixel_scale_arcsec`.
  - Analyse de cadrage (`TOO_SMALL`, `OPTIMAL`, `TIGHT`, `MOSAIC_REQUIRED`, `MOSAIC_TOO_LARGE`).
  - Optimisation orientation capteur (si `allow_camera_rotation=True`), calcul grille `rows × cols` avec `overlap_pct`, et calcul des centres `(RA, Dec)` de chaque panneau par projection gnomonique (gestion propre près du pôle céleste).
- `src/astroplan/domain/horizon.py` :
  - Interpolation linéaire circulaire modulo 360° (y compris cas limite `359° → 0°`, horizon vide, point unique).
  - Calcul de `effective_min_altitude(az_deg, site)`.
  - Parseur et sérialiseur `.hrz` (format Stellarium / N.I.N.A. : commentaires `#`, espaces/tabs, `360° → 0°`, validation des bornes).
- `src/astroplan/domain/filters.py` :
  - Moteur de recommandation de filtres croisant `ObjectType`, `SensorType` (`OSC`/`MONO`), `bortle_class`, `moon_impact`, et `owned_filters`.
- Tests unitaires (`tests/domain/test_optics.py`, `tests/domain/test_horizon.py`, `tests/domain/test_filters.py`).

### Critères de succès & vérification
- Cas vérifiés sur setups réels connus (ex. RedCat 51 + ASI533MC, Newton 200/800 + ASI2600MM, Seestar S50) : FOV exact à `< 0.01°`, échantillonnage exact à `< 0.01"/px`.
- Mosaïque testée sur M31 (178'×63') avec un champ étroit (vérification grille `N×M`, recouvrement, symétrie des centres RA/Dec).
- Aller-retour parse → serialize `.hrz` fidèle + gestion erreurs sur fichiers malformés.
- `uv run --extra dev pytest tests/domain` + `ruff check` + `mypy src` verts.

---

## Phase 2 — Moteur astronomique hors-ligne (`astropy`)

### Fichiers à créer
- `src/astroplan/domain/astronomy.py` :
  - Initialisation hors-ligne explicite (`iers.conf.auto_download = False`, `solar_system_ephemeris.set("builtin")`).
  - `compute_night_bounds(site, night_date, twilight_mode)` : crépuscules astronomique/nautique/civil + coucher/lever Soleil + repli gracieux aux hautes latitudes en été (`warning`).
  - `compute_moon_ephemeris(site, times_utc)` : illumination (%), nom de phase FR, altitude horaire, lever/coucher lunaire.
  - `compute_targets_visibility(site, targets, night_bounds, step_minutes=5)` :
    - Calcul vectorisé `AltAz` pour toutes les cibles sur la grille temporelle.
    - Comparaison au profil d'horizon + plancher `min_useful_altitude_deg`.
    - Extraction de **tous les intervalles contigus** `[start, end]` avec raffinement linéaire à la minute aux franchissements.
    - Calcul heure de transit au méridien, altitude max, séparation angulaire minimale à la Lune (uniquement quand la Lune est levée).
- Tests unitaires (`tests/domain/test_astronomy.py`).

### Critères de succès & vérification
- Validation sur des dates/lieux de référence (ex. Paris / Lyon / Pic du Midi, solstice d'hiver & d'été, pleine Lune & nouvelle Lune, hémisphère Sud) : cohérence des crépuscules, transits et phases lunaires.
- Test d'un obstacle artificiel au sud (ex. pic à 60° autour de l'azimut 180°) prouvant le découpage correct en **2 fenêtres distinctes** avant/après l'obstacle.
- Test de performance : 300 cibles sur une nuit de 10 h calculées en `< 0.5 s`.
- Vérification qu'aucun accès réseau n'est déclenché par `astropy`.
- `uv run --extra dev pytest tests/domain/test_astronomy.py` + `mypy src` verts.

---

## Phase 3 — Catalogue DSO embarqué (curaté FR + OpenNGC)

### Fichiers à créer
- Script utilitaire de construction/validation du jeu de données (`scripts/build_catalog.py`, non requis au runtime) pour générer/valider les données embarquées depuis OpenNGC (licence CC-BY-SA-4.0, attribution incluse).
- `src/astroplan/catalog/data/curated_fr.json` : ~250–300 cibles phares d'astrophotographie (110 Messier complets + NGC/IC/Sharpless/Barnard incontournables) avec :
  - Nom commun français, présentation éditoriale FR concise et utile (intérêt, détails visuels, astuce cadrage/pose),
  - Dimensions angulaires photographiques réalistes, angle de position, type précis (`HII`, `SNR`, `PN`, `RN`, `DN`, `G`, `GCl`, `OCl`, `MIX`), difficulté, rang curaté.
- `src/astroplan/catalog/data/openngc_compact.json.gz` (ou SQLite lecture seule) : catalogue NGC/IC complet compressé pour la recherche libre hors-ligne.
- `src/astroplan/catalog/repository.py` : chargement en mémoire rapide, recherche multi-alias (`M31`, `NGC 224`, `Andromède`), filtrage par type/taille/magnitude/curaté, génération de présentation fallback FR pour les objets non curatés.
- Tests (`tests/catalog/test_repository.py`).

### Critères de succès & vérification
- Intégrité validée sur 100 % des cibles (RA ∈ `[0, 360)`, Dec ∈ `[-90, 90]`, dimensions > 0, types valides, pas d'ID dupliqué).
- Les 110 Messier + grands classiques grand champ (NGC 7000, IC 1805, IC 1848, NGC 2244, NGC 6960/6992, IC 434, NGC 1499, etc.) présents avec noms et descriptions FR.
- Recherche insensible aux espaces/casse/accents (`"m 31"`, `"andromede"`, `"ngc224"` → M31).
- Temps de chargement `< 100 ms`.

---

## Phase 4 — Scoring & Planificateur de nuit (1, 2 ou 3 objets)

### Fichiers à créer
- `src/astroplan/domain/planner.py` :
  - `score_target_slot(...)` : score transparent `0..100` décomposé en 5 sous-scores (visibilité/altitude, cadrage/mosaïque, Lune/Bortle/filtres, intérêt/luminosité, statut journal).
  - `plan_night(request)` :
    - Mode `1`, `2` ou `3` objets.
    - Respect strict : fenêtres hors-horizon, `min_slot_minutes`, `transition_minutes` entre cibles, `allow_mosaics` / `max_mosaic_panels`, `pinned_target_ids` (0 à `K`), filtre de types et exclusion optionnelle des cibles `completed`.
    - Optimiseur exact sur pas de 15 min retournant le meilleur plan + jusqu'à 2 plans alternatifs diversifiés.
  - `validate_custom_plan(...)` : réévalue les scores, alertes (méridien, Lune, mosaïque, dépassement horizon) lorsque l'utilisateur ajuste manuellement une cible ou un créneau.
- Tests (`tests/domain/test_planner.py`).

### Critères de succès & vérification
- Mode 1 objet privilégie la cible à plus forte qualité + longue fenêtre.
- Modes 2 et 3 objets enchaînent des cibles complémentaires (ex. cible couchant tôt en début de nuit → cible culminant en milieu de nuit → cible levant tard en fin de nuit) sans chevauchement et en respectant le temps de transition.
- Cible épinglée toujours présente dans le plan (ou erreur métier explicite si jamais visible cette nuit-là).
- Nuit de pleine Lune : les nébuleuses en émission avec Dual-Band/Narrowband surpassent nettement les galaxies faibles.
- Temps de planification complet (300 cibles, mode 3 objets) `< 0.5 s`.

---

## Phase 5 — Persistance SQLite, Préréglages & Journal d'observations

### Fichiers à créer
- `src/astroplan/storage/database.py` : initialisation SQLite, WAL mode, migrations simples versionnées (`schema_version`).
  - Tables : `sites`, `site_horizon_points`, `rigs`, `saved_sessions`, `observation_projects`, `observation_logs`.
- `src/astroplan/storage/presets.py` : catalogue de préréglages modifiables (lunettes, Newtons, SCT, objectifs photo, caméras ZWO/QHY/APN, smart telescopes Seestar/Dwarf/Vespera).
- `src/astroplan/storage/repositories.py` : CRUD complet Sites, Rigs, Sessions sauvegardées, Projets & Logs du Journal (calcul cumul d'heures par cible et par filtre).
- Tests (`tests/storage/test_repositories.py`) utilisant des bases SQLite temporaires (`tmp_path`).

### Critères de succès & vérification
- Création, édition, suppression, site/rig par défaut, conservation exacte des points d'horizon et filtres possédés.
- Journal : ajout/suppression de logs met à jour automatiquement les totaux d'heures et le pourcentage d'avancement.
- `uv run --extra dev pytest tests/storage` vert.

---

## Phase 6 — API FastAPI, Services (DSS, Open-Meteo) & Exports

### Fichiers à créer
- `src/astroplan/services/sky_preview.py` : client `httpx` asynchrone vers CDS `hips2fits` (DSS2 color), cache disque persistant dans `data/cache/sky/`, timeout 5 s, réponse dégradée propre hors-ligne.
- `src/astroplan/services/weather.py` : client `httpx` vers Open-Meteo (nuages totaux/bas/moyens/hauts, température, humidité, point de rosée → alerte buée `T - T_dew < 3°C`, vent), cache TTL 1 h, dégradation propre hors-ligne ou date hors fenêtre prévisionnelle.
- `src/astroplan/services/exporter.py` :
  - Export **JSON** structuré.
  - Export **CSV** (1 ligne par cible ou par panneau de mosaïque avec coordonnées RA/Dec décimales + HMS/DMS).
  - Export **PDF** (`reportlab`) : fiche de session lisible, graphique d'altitude avec silhouette d'horizon généré proprement, tableau des créneaux, filtres, cadrage/mosaïque et coordonnées des panneaux.
- `src/astroplan/api/app.py` et routes modulaires dans `src/astroplan/api/routes/` :
  - `sites.py` (CRUD + import/export `.hrz`)
  - `rigs.py` (CRUD + presets + prévisualisation optique temps réel)
  - `catalog.py` (recherche, détail, visibilité ce soir, aperçu cadrage/mosaïque, proxy sky-preview)
  - `planner.py` (génération 1/2/3 objets, réévaluation manuelle, CRUD sessions sauvegardées)
  - `journal.py` (projets + logs multi-nuits)
  - `weather.py` (météo horaire)
  - `exports.py` (téléchargement PDF, JSON, CSV)
- `src/astroplan/cli.py` : lancement `uvicorn`, ouverture optionnelle du navigateur, support `--host`, `--port`, `--data-dir`.
- Tests (`tests/services/test_sky_preview.py`, `tests/services/test_weather.py`, `tests/services/test_exporter.py`, `tests/api/test_api.py` avec `respx` et `TestClient`).

### Critères de succès & vérification
- Tous les endpoints testés (cas nominaux + erreurs 400/404).
- Sky preview et Open-Meteo testés en mode en ligne (mocké via `respx`), cache hit, et hors-ligne (timeout/erreur réseau → pas d'erreur 500).
- Export PDF produit un fichier `%PDF-` valide et non vide ; JSON/CSV parsables et complets (y compris les panneaux de mosaïque).
- `uv run --extra dev pytest` + `ruff check` + `mypy src` 100 % verts.

---

## Phase 7 — Interface Web React / TypeScript

### Structure & composants clés (`frontend/src/`)
1. **Design system & thèmes (`styles/`)** :
   - Variables CSS pour **Mode Sombre Astronomie** (défaut) et **Mode Vision Nocturne Rouge** (bascule immédiate persistée dans `localStorage`).
   - Layout responsive sobre et lisible, navigation par 5 onglets.
2. **Client API typé (`api/client.ts`, `types/`)** aligné sur les schémas Pydantic.
3. **Écran Sites & Horizons (`pages/SitesPage.tsx`, `components/HorizonEditor.tsx`)** :
   - Formulaire site (lat/lon, élévation, Bortle 1–9, altitude min utile).
   - **Éditeur SVG interactif** (Azimut 0–360° avec repères N/E/S/O × Altitude 0–90°) : clic pour ajouter un point, glisser-déposer pour ajuster, clic droit/bouton pour supprimer, ligne du plancher minimal utile affichée.
   - Tableau de points synchronisé + boutons **Importer `.hrz`** et **Exporter `.hrz`**.
4. **Écran Matériel (`pages/RigsPage.tsx`)** :
   - Sélecteur de préréglages (télescopes, caméras/APN, smart telescopes) pré-remplissant le formulaire modifiable.
   - Affichage temps réel : focale effective, `F/D`, FOV (`°` et `'`), échantillonnage (`"/px`).
   - Cases à cocher des filtres possédés + réglages mosaïque (recouvrement %, max panneaux, rotation capteur).
5. **Écran Catalogue & Cadrage (`pages/CatalogPage.tsx`, `components/MosaicPreview.tsx`)** :
   - Barre de recherche, filtres (visibles ce soir, type, curatés, statut journal, sans mosaïque).
   - Fiche objet : présentation FR, badges (type, magnitude, dimensions, difficulté), filtres recommandés (avec indication « possédé » / « suggéré »), courbe d'altitude.
   - **Aperçu cadrage / mosaïque interactif** : image DSS2 (ou grille schématique hors-ligne) + superposition exacte du rectangle FOV ou de la grille mosaïque `N×M` avec zones de recouvrement, curseur d'angle de rotation PA, boussole N/E.
6. **Écran Planificateur de nuit (`pages/PlannerPage.tsx`, `components/NightTimeline.tsx`, `components/AltitudeChart.tsx`)** :
   - Barre de contrôle : Date, Site, Rig, Mode **1 / 2 / 3 objets**, options (crépuscule, durée min, transition, autoriser mosaïques, masquer terminés, cibles épinglées).
   - Bandeau résumé nuit : horaires crépuscules, phase/lever/coucher Lune, ruban météo horaire (nébulosité, vent, alerte buée si disponible).
   - **Graphique d'altitude SVG** : courbes des cibles planifiées + courbe lunaire + silhouette d'horizon (zone occultée hachurée) + ligne d'altitude min utile + marqueurs passage au méridien + bandes des créneaux attribués.
   - **Timeline Gantt interactive** : ajustement des bornes de créneaux, remplacement rapide d'une cible par une autre compatible, sélection parmi les plans alternatifs.
   - Cartes détaillées par créneau (présentation, filtres, cadrage/mosaïque + aperçu modal, score détaillé) + boutons **Sauvegarder** et **Exporter PDF / JSON / CSV**.
7. **Écran Journal d'observations (`pages/JournalPage.tsx`)** :
   - Vue par statut (`À faire`, `En cours`, `Terminé`), barres de progression en heures, formulaire d'ajout de log d'exposition.

### Critères de succès & vérification
- `cd frontend && npm run build` sans erreur ni warning TypeScript.
- Tests composants/utilitaires frontend (`npm test`) verts.
- Vérification visuelle dans le navigateur (desktop + mode vision nocturne rouge) des 5 onglets et des interactions clés (édition horizon, calcul mosaïque, génération 1/2/3 objets, téléchargement PDF/JSON/CSV).

---

## Phase 8 — Assemblage final, validation E2E & documentation

### Tâches
- Servir `frontend/dist` directement depuis FastAPI lorsque présent (SPA fallback), afin qu'une seule commande `uv run astroplan` démarre toute l'application localement.
- Initialisation conviviale au premier lancement : si aucun site/rig n'existe, proposer un assistant rapide ou un jeu d'exemple éditable.
- Suite complète de validation finale :
  - `uv run --extra dev ruff format --check .`
  - `uv run --extra dev ruff check .`
  - `uv run --extra dev mypy src`
  - `uv run --extra dev pytest`
  - `cd frontend && npm run build && npm test`
  - Scénario bout-en-bout complet dans le navigateur (création site + import `.hrz`, création rig, planification 1 puis 2 puis 3 objets, inspection cadrage/mosaïque, ajout au journal, export PDF/JSON/CSV).
- Rédaction d'un `README.md` clair (installation `uv`, lancement, import `.hrz`, fonctionnement hors-ligne).

---

## Risques suivis pendant l'exécution

1. **Performance catalogue + calcul AltAz** : mesurer dès la Phase 2 et la Phase 4 avant d'attaquer l'API.
2. **Qualité des données curatées** : vérifier systématiquement les coordonnées J2000 et les tailles apparentes sur les cibles phares contre OpenNGC (et ajuster les grands champs photographiques comme M31, NGC 7000, IC 1805, Veil Nebula).
3. **Ergonomie terrain** : vérifier que le mode vision nocturne rouge conserve un contraste lisible sur tous les graphiques SVG (courbes, horizon, overlay mosaïque).
