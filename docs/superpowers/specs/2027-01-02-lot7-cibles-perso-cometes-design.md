# Spec — Lot 7 : Cibles personnalisées & Comètes brillantes

Date : 2027-01-02  
Périmètre : PC d'abord (moteur orbital Python 100 % hors-ligne partagé PC / Pyodide + stockage SQLite + interface React PC).  
Référence : [Feuille de route](2027-01-01-feuille-de-route-evolutions.md#lot-7--cibles-personnalisées--comètes-brillantes).

---

## 1. Objectif

Ouvrir AstroPlan aux objets absents du catalogue DSO embarqué et aux cibles mobiles du système solaire :

1. **Cibles personnalisées** : créer, modifier, supprimer et sauvegarder localement (SQLite) des cibles libres par leurs coordonnées J2000 (saisie en degrés décimaux ou `HH:MM:SS` / `±DD°MM'SS"`), taille angulaire, type et notes — utilisables dans toute l'application (**Catalogue**, **Cadrage DSS2**, **Planifier**, **Ciel entier 360°**, **Journal**, **Exports**).
2. **Comètes brillantes (MPC `Soft00Cmt.txt`)** :
   - Import en 1 clic depuis le Minor Planet Center (`https://www.minorplanetcenter.net/iau/Ephemerides/Comets/Soft00Cmt.txt`) ou par collage / fichier texte local (hors-ligne).
   - Stockage des éléments orbitaux dans SQLite.
   - Calcul orbital **100 % hors-ligne** (orbites elliptiques, paraboliques et hyperboliques + position Terre via Astropy intégré) donnant pour n'importe quelle nuit : position J2000 `(AD, Déc)`, magnitude estimée, distances `r` (Soleil) et `Δ` (Terre) en UA, élongation solaire, déplacement apparent (`"/min`), visibilité réelle hors-horizon, cadrage DSS2 sur le champ d'étoiles traversé cette nuit, et planification en un clic comme un objet DSO.

---

## 2. Architecture backend

### 2.1 Type `ObjectType.COMET`
- Ajout de `COMET = "COMET"` à `ObjectType` (`src/astroplan/domain/models.py`) avec libellé `"Comète"`.
- Prise en compte dédiée :
  - `filters.py` : recommande le large bande (`UV/IR Cut` / `L-Pro` en OSC, `LRGB` en MONO) et déconseille la bande étroite Hα/OIII.
  - `requirements.py` : ciel `SUBURBAN` si `magnitude <= 9.0` sinon `RURAL`, intégration `(0.5, 2.0)` h.
  - `exposure.py` : durée de référence `1.0` h (cible mobile sur une seule nuit), exposant ciel large bande.
  - Aucun impact sur `BROADBAND_FAINT_TYPES` / `NightSummary` ni sur les contrats DriftApp / Pyodide existants.

### 2.2 Mécanique orbitale & parseur MPC (`src/astroplan/domain/comets.py`)
- Modèles :
  - `CometElements` : `id` (URL-safe, ex. `COMET_12P`, `COMET_C2023_A3`), `designation`, `name`, `perihelion_year`, `perihelion_month`, `perihelion_day`, `q_au`, `eccentricity`, `arg_perihelion_deg`, `asc_node_deg`, `inclination_deg`, `abs_mag`, `slope_param`, `updated_at`.
  - `CometEphemeris` : `ra_deg`, `dec_deg`, `r_au`, `delta_au`, `elongation_deg`, `magnitude`, `motion_arcsec_min`.
- **`parse_mpc_soft00cmt(text: str) -> list[CometElements]`** :
  - Parseur du format officiel MPC `Soft00Cmt.txt` (colonnes fixes 1..158), tolérant aux lignes vides ou malformées.
  - Déduplique les identifiants si nécessaire et génère un `id` URL-safe (`COMET_...`) compatible avec toutes les routes `/api/catalog/{target_id}/...`.
- **`compute_comet_ephemeris(comet: CometElements, when_utc: datetime) -> CometEphemeris`** :
  - Équation de Kepler (elliptique `e < 1 - 1e-5`, Newton-Raphson), équation de Barker (parabolique `|1 - e| <= 1e-5`, formule analytique cubique), équation hyperbolique (`e > 1 + 1e-5`, Newton-Raphson).
  - Rotation plan orbital → écliptique J2000 → équatorial J2000 (obliquité moyenne `23.4392911°`).
  - Position héliocentrique de la Terre via `astropy.coordinates.get_body_barycentric` (`solar_system_ephemeris='builtin'`, 100 % hors-ligne PC & Pyodide).
  - Magnitude visuelle estimée : `m = H + 5 * log10(Δ) + 2.5 * K * log10(r)`.
  - Déplacement apparent (`"/min`) par différence finie sur ±30 min.
- **`comet_to_target(comet: CometElements, eph: CometEphemeris, night_date: date) -> Target`** :
  - Convertit la comète en `Target` standard (`object_type=COMET`, taille par défaut `15' × 15'`, description enrichie en français avec magnitude, distances `r`/`Δ`, élongation et vitesse apparente).

### 2.3 Stockage SQLite (`storage/database.py` & `storage/repositories.py`)
- Table `custom_targets` + `CustomTargetRepository` (`list_all`, `get`, `create`, `update`, `delete`, `to_target`).
- Table `comets` + `CometRepository` (`list_all`, `get`, `replace_all`, `upsert_many`, `delete`, `clear`, `last_updated_at`).
- Dans `AppContainer` (`api/deps.py`) : ajout de `custom_targets`, `comets`, et de la méthode `resolve_target(target_id, night_date=None) -> Target | None` qui résout par ordre : catalogue embarqué → cibles personnalisées → comètes (éphéméride calculée à minuit solaire de `night_date` ou `date.today()`).
- Toutes les routes qui résolvent un `target_id` (`catalog.py`, `planner.py`, `journal.py`) s'appuient sur `resolve_target`, et `/api/catalog/search` inclut les cibles personnalisées et les comètes importées correspondant à la requête.

### 2.4 Routes REST (`src/astroplan/api/routes/custom.py`)
- **Cibles personnalisées** (`/api/custom-targets`) :
  - `GET /api/custom-targets` → `list[CustomTarget]`
  - `POST /api/custom-targets` (201) → `CustomTarget`
  - `PUT /api/custom-targets/{target_id}` → `CustomTarget`
  - `DELETE /api/custom-targets/{target_id}` (204)
- **Comètes** (`/api/comets`) :
  - `GET /api/comets?site_id=...&night_date=...&twilight_mode=astronomical&max_magnitude=14.0&visible_only=false&q=` → `CometsNightResponse` (éphémérides + visibilité réelle hors-horizon + tri par magnitude croissante).
  - `POST /api/comets/sync-mpc` → télécharge `Soft00Cmt.txt` depuis le MPC (timeout 15 s, erreur claire hors-ligne) et met à jour la base SQLite.
  - `POST /api/comets/import-text` → importe un texte / fichier `Soft00Cmt.txt` fourni localement (mode hors-ligne ou comète fraîchement publiée).
  - `DELETE /api/comets/{comet_id}` (204) et `DELETE /api/comets` (204).

---

## 3. Interface utilisateur (PC)

- Utilitaire de parsing des coordonnées (`frontend/src/utils/coordinates.ts` + tests) : accepte indifféremment degrés décimaux (`83.822` / `-5.391`) ou sexagésimal (`05h 35m 17s`, `05:35:17`, `-05° 23' 28"`, `-05 23 28`).
- Dans **Catalogue (`CatalogPage.tsx`)**, bascule en tête : **`Catalogue DSO`** / **`Mes cibles`** / **`Comètes`**.
  - **Mes cibles** : formulaire de création / édition (Nom, AD, Déc, Type, Taille grand/petit axe, Magnitude optionnelle, Constellation, Notes) + liste des cibles enregistrées avec sélection directe dans la fiche détail (trajectoire, Ciel entier 360°, Cadrage DSS2, Comparateur rigs, **★ Épingler**, **+ Journal**, Modifier, Supprimer).
  - **Comètes** :
    - Bouton **« ☄ Importer / MAJ depuis MPC »** (1 clic) + bouton **« Coller / fichier MPC… »** (modale d'import local).
    - Filtres : recherche, **Magnitude max** (`10 / 12 / 14 / 16 / Toutes`), **Visibles ce soir uniquement**.
    - Liste triée par magnitude estimée (`mag`, `r`, `Δ`, élongation, vitesse `"/min`, durée visible / alt max).
    - Clic sur une comète → ouvre la fiche détail complète (altitude / Ciel 360°, cadrage DSS2 sur la position exacte de la comète cette nuit, comparateur de rigs, **★ Épingler** vers Planifier, **+ Journal**).

---

## 4. Critères de succès

- Tests unitaires `tests/domain/test_comets.py` : parseur `Soft00Cmt.txt`, orbites elliptique (ex. 12P/Pons-Brooks), parabolique (`e = 1.0`), hyperbolique (ex. C/2023 A3 ou `e = 1.0002`), magnitude, élongation, vitesse apparente, conversion en `Target`.
- Tests stockage & API : CRUD `custom_targets`, import MPC (mocké `respx`) + import texte + `GET /api/comets` + épinglage d'une cible personnalisée et d'une comète dans `POST /api/planner/plan` + détail `/api/catalog/{id}/detail`.
- Tests frontend (`coordinates.test.ts` + tests existants), `tsc -b && vite build`, `ruff`, `mypy`, `build_mobile_assets.py`, `pytest` complet (DriftApp + Pyodide).
- `README.md`, `docs/manuel-utilisation.md` et `docs/manuel-utilisation.pdf` synchronisés (incluant la mention confidentialité MPC optionnelle).
