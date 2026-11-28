# Spécification — AstroPlan (Planificateur de session d'astrophotographie)

- **Date** : 2026-11-28
- **Statut** : Validé pour planification
- **Langue de l'interface** : Français

---

## 1. Objectif et périmètre v1

**AstroPlan** est une application web locale permettant à un astrophotographe amateur de planifier une nuit d'imagerie en ciel profond de façon réaliste, en croisant :

1. **La topographie réelle du site** : masque d'occultation d'horizon (arbres, reliefs, bâtiments) au format standard `.hrz` ou édité graphiquement, combiné à un plancher configurable d'altitude minimale utile.
2. **Le matériel optique exact (multi-rigs)** : calcul automatique du champ de vision (FOV), de l'échantillonnage (`"/px`), du rapport `F/D` et de la nécessité ou non d'une **mosaïque** (grille `N×M`, recouvrement, rotation capteur, temps par panneau).
3. **Les conditions astronomiques de la nuit** : crépuscules (astronomique/nautique/civil), phase et séparation angulaire de la Lune, passage au méridien (*meridian flip*).
4. **Les objets du ciel profond** : catalogue embarqué 100 % hors-ligne avec présentation éditoriale en français, filtres conseillés (adaptés OSC vs Mono, Lune, Bortle et filtres possédés) et aperçu visuel du cadrage sur fond de ciel réel (DSS/Aladin avec cache local et repli schématique hors-ligne).
5. **La planification de soirée (1, 2 ou 3 objets)** : optimisation automatique des créneaux de la nuit, possibilité d'épingler une cible prioritaire, alternatives proposées et ajustement manuel.
6. **L'aide terrain complémentaire** : prévisions météo/nuages/risque de buée (Open-Meteo), journal d'observations multi-nuits, mode vision nocturne rouge et export **PDF imprimable / JSON / CSV**.

### Hors-périmètre v1 (pistes v2)
- Export natif de séquences d'acquisition (N.I.N.A. Advanced Sequencer, KStars/Ekos `.esl`, ASIAIR).
- Génération automatique d'un horizon approximatif depuis un modèle numérique de terrain (DEM/Open-Elevation).
- Objets mobiles du système solaire (comètes, astéroïdes, planètes).
- Contrôle matériel en direct (ASCOM / INDI).

---

## 2. Architecture technique

### 2.1 Stack retenue
- **Backend** : Python 3.12+, `FastAPI`, `Pydantic v2`, `uvicorn`, gestion d'environnement via `uv`.
- **Calculs astronomiques** : `astropy` (+ `numpy`) en mode **100 % hors-ligne garanti** (`iers.conf.auto_download = False`, `solar_system_ephemeris = 'builtin'`).
- **Base de données locale** : `SQLite` (via `sqlite3` / `SQLAlchemy` léger ou requêtes paramétrées propres + migrations simples versionnées) stockée dans un répertoire de données utilisateur (`./data/astroplan.db` ou `ASTROPLAN_DATA_DIR`).
- **Frontend** : `React` + `TypeScript` + `Vite` (CSS moderne avec variables de thème Sombre / Vision nocturne rouge, graphiques interactifs SVG/Canvas sur mesure pour l'horizon, la courbe d'altitude, la timeline de nuit et l'overlay de cadrage/mosaïque).
- **Exécution unifiée** : en production/usage normal, FastAPI sert directement le build statique du frontend ; une seule commande (`uv run astroplan`) démarre l'application sur `http://127.0.0.1:8000` et ouvre le navigateur. En développement, Vite tourne en hot-reload avec proxy `/api`.
- **Export PDF** : `reportlab` (100 % Python pur, sans dépendance système Cairo/Pango) + génération de graphique d'altitude vectoriel/PNG haute résolution embarqué.
- **Qualité & vérifications** : `pytest` (unitaires, propriété/invariants astro, intégration API), `ruff` (format + lint), `mypy` (typage strict sur le cœur), tests frontend Vitest + build TypeScript.

### 2.2 Arborescence cible

```text
AstroPlan/
├── pyproject.toml
├── docs/superpowers/{specs,plans}/
├── data/                            # Données locales générées (ignorées par git : db, cache)
├── src/astroplan/
│   ├── __init__.py
│   ├── cli.py                       # Point d'entrée `astroplan` (serveur local)
│   ├── config.py                    # Chemins de données, cache, options
│   ├── domain/                      # Modèles purs (sans dépendance web/DB)
│   │   ├── models.py                # Site, HorizonProfile, Rig, Target, VisibilityWindow, Plan...
│   │   ├── optics.py                # FOV, pixel scale, framing, grille & centres de mosaïque
│   │   ├── horizon.py               # Interpolation circulaire, parse/serialize .hrz
│   │   ├── astronomy.py             # Crépuscules, AltAz vectorisé, Lune, méridien, fenêtres
│   │   ├── filters.py               # Recommandation de filtres (OSC/Mono, Bortle, Lune)
│   │   └── planner.py               # Scoring multi-critères + optimiseur 1/2/3 cibles
│   ├── catalog/
│   │   ├── data/                    # OpenNGC compact + curated_fr.json embarqués
│   │   └── repository.py            # Chargement, recherche, filtrage du catalogue
│   ├── storage/
│   │   ├── database.py              # Connexion SQLite + schéma/migrations
│   │   ├── presets.py               # Bibliothèque de préréglages télescopes/caméras/smart scopes
│   │   └── repositories.py          # CRUD Sites, Rigs, Sessions sauvegardées, Journal
│   ├── services/
│   │   ├── sky_preview.py           # Proxy + cache disque CDS hips2fits (DSS2)
│   │   ├── weather.py               # Client + cache Open-Meteo (nuages, vent, buée)
│   │   └── exporter.py              # Export PDF (ReportLab), JSON, CSV
│   └── api/
│       ├── app.py                   # Application FastAPI + montage fichiers statiques
│       └── routes/                  # sites, rigs, catalog, planner, journal, weather, exports
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── api/                     # Client TypeScript typé
│       ├── components/              # HorizonEditor, AltitudeChart, MosaicPreview, NightTimeline...
│       ├── pages/                   # PlannerPage, CatalogPage, SitesPage, RigsPage, JournalPage
│       └── styles/                  # Thèmes dark + red-night-vision
└── tests/
    ├── domain/                      # Tests unitaires purs (optique, horizon, astro, filtres, planner)
    ├── services/                    # Tests export, cache sky/weather mockés
    └── api/                         # Tests d'intégration FastAPI (TestClient)
```

---

## 3. Modèle de données

### 3.1 Site d'observation (`Site`)
- `id`, `name`, `latitude_deg` (`[-90, 90]`), `longitude_deg` (`[-180, 180]`), `elevation_m` (défaut `0`), `timezone` (auto-détectée ou IANA, ex. `Europe/Paris`).
- `bortle_class` (`1..9`, défaut `5`).
- `min_useful_altitude_deg` (plancher atmosphérique global, défaut `20.0°`).
- `horizon_points`: liste ordonnée de couples `(azimuth_deg ∈ [0, 360), altitude_deg ∈ [0, 90])`. Si vide, horizon plat à `0°`.
- `is_default`: booléen.

### 3.2 Configuration matérielle (`Rig`)
- `id`, `name`, `category` (`refractor`, `newtonian`, `sct`, `lens`, `smart_telescope`, `other`).
- **Optique** : `focal_length_mm`, `aperture_mm`, `reducer_factor` (défaut `1.0`, ex. `0.8` pour réducteur 0.8x, `2.0` pour Barlow).
  - Calculés automatiquement : `effective_focal_length_mm`, `f_ratio`.
- **Capteur / Caméra** : `camera_name`, `sensor_width_mm`, `sensor_height_mm`, `pixel_size_um`, `sensor_type` (`OSC` | `MONO`), `allow_camera_rotation` (booléen, défaut `True` ; ex. `False` si caméra fixe non rotative).
  - Calculés automatiquement : `fov_width_deg`, `fov_height_deg`, `fov_diagonal_deg`, `pixel_scale_arcsec`.
- **Filtres possédés** : liste de codes normalisés (`UV_IR_CUT`, `L_PRO`, `CLS_UHC`, `DUAL_HA_OIII`, `DUAL_SII_OIII`, `L`, `R`, `G`, `B`, `HA`, `OIII`, `SII`, `NONE`).
- **Paramètres de mosaïque par défaut** : `mosaic_overlap_pct` (défaut `15.0`), `max_mosaic_panels` (défaut `4`, réglable jusqu'à `9`).
- **Bibliothèque de préréglages embarquée** (modifiables / clonables en rig perso) :
  - Télescopes / lunettes courants : RedCat 51, Esprit 80/100, Evolux 82, 72ED, Newton 150/750, 200/800, 200/1000, C8 + réducteur 0.63x, Fra400, etc.
  - Caméras & APN courants : ZWO ASI533MC/MM, ASI2600MC/MM, ASI585MC, ASI183, APS-C (Canon/Nikon/Sony), Plein Format 24×36.
  - Télescopes intelligents : Seestar S50, Seestar S30, Dwarf II / Dwarf 3, Vespera II.

### 3.3 Catalogue d'objets (`Target`)
- **Identifiants** : `id` (ex. `M31`, `NGC7000`, `IC1805`, `SH2-155`), `catalog_ids` (alias Messier, NGC, IC, Sh2, Barnard), `common_name_fr` (ex. *Nébuleuse de l'Amérique du Nord*).
- **Astrométrie & morphologie** : `ra_deg`, `dec_deg`, `major_axis_arcmin`, `minor_axis_arcmin`, `position_angle_deg` (optionnel), `magnitude`, `surface_brightness`.
- **Classification** : `object_type` (`HII` nébuleuse en émission, `SNR` rémanent de supernova, `PN` nébuleuse planétaire, `RN` nébuleuse par réflexion, `DN` nébuleuse obscure, `G` galaxie, `GCl` amas globulaire, `OCl` amas ouvert, `MIX` nébuleuse mixte émission+réflexion).
- **Présentation éditoriale** : `description_fr` (présentation claire de l'objet, intérêt photographique, conseils de cadrage/pose), `difficulty` (`facile`, `intermediaire`, `difficile`), `curated_rank` (mise en avant des ~250–300 cibles phares d'astrophotographie).
- **Source embarquée 100 % hors-ligne** :
  1. Jeu curaté d'environ 250–300 cibles majeures (Messier complets + NGC/IC/Sharpless/Barnard emblématiques en astrophotographie) avec noms français, descriptions et dimensions photographiques réalistes (y compris les grands champs absents ou sous-estimés dans les vieux catalogues).
  2. Base **OpenNGC** embarquée en complément pour la recherche libre sur les milliers d'objets NGC/IC, avec génération automatique d'une fiche de présentation et de recommandations de filtres selon le type d'objet.

### 3.4 Journal d'observations (`ObservationProject` & `ObservationLog`)
- Par cible (`target_id`) :
  - `status` : `todo` (*À faire*), `in_progress` (*En cours*), `completed` (*Terminé*).
  - `goal_hours` : objectif d'intégration totale (ex. `6.0 h`).
  - `notes` : notes libres sur la cible.
- Entrées de session (`ObservationLog`) :
  - `date`, `site_id`, `rig_id`, `filter_used`, `exposure_count`, `sub_exposure_sec`, `total_minutes`, `notes`.
  - Calcul automatique du cumul d'heures par cible et par filtre, et pourcentage d'avancement vers `goal_hours`.

### 3.5 Session planifiée sauvegardée (`SavedSession`)
- `id`, `name`, `night_date` (date civile du début de soirée), `site_id`, `rig_id`, `mode_targets` (`1 | 2 | 3`), `twilight_mode`, `slots` (liste ordonnée de cibles avec `start_utc`, `end_utc`, `mosaic_grid`, `camera_pa_deg`, `recommended_filters`, `notes`), `created_at`.

---

## 4. Spécification du moteur astronomique et métier

### 4.1 Nuit astronomique & crépuscules
- Pour une date civile locale `D` (nuit du `D` au `D+1`) :
  - Calcul des instants de coucher/lever du Soleil et des seuils de crépuscule :
    - `astronomical` : Soleil < `-18°` (défaut)
    - `nautical` : Soleil < `-12°`
    - `civil` : Soleil < `-6°`
  - **Cas limites hautes latitudes (été)** : si le Soleil ne descend pas sous `-18°`, bascule explicite vers le crépuscule nautique (ou minimum solaire) avec bandeau d'avertissement clair dans l'UI.
  - Toutes les heures sont stockées/calculées en **UTC** dans le moteur et converties dans le fuseau horaire local du site à l'affichage et à l'export.

### 4.2 Profil d'horizon et fenêtres de visibilité
- **Interpolation circulaire** : pour un azimut `az ∈ [0, 360)`, interpolation linéaire entre le point précédent et le point suivant modulo `360°` (gestion exacte du bouclage `359° → 0°`).
- **Seuil effectif** : `alt_min(az) = max(horizon_alt(az), site.min_useful_altitude_deg)`.
- **Import / Export `.hrz`** :
  - Support du format Stellarium / N.I.N.A. : lignes `azimuth altitude` séparées par espaces ou tabulations, commentaires `#` ignorés, tolérance sur `360` ramené à `0` et tri automatique.
- **Calcul vectorisé des trajectoires** :
  - Échantillonnage régulier sur la nuit (pas de **5 minutes**) via `astropy` vectorisé sur un lot de cibles.
  - Une cible est visible à l'instant `t` ssi `alt(t) >= alt_min(az(t))`.
  - Extraction de **tous les intervalles contigus** `[t_rise, t_set]` (gère le cas d'un obstacle ponctuel comme un arbre ou un pignon qui coupe la fenêtre en deux !).
  - Raffinement linéaire à la minute près aux franchissements `alt - alt_min = 0`.
  - Calcul de l'**heure de transit au méridien**, de l'altitude maximale, de l'azimut au lever/transit/coucher, et signalement si le passage au méridien tombe dans le créneau prévu (avec marge optionnelle `meridian_flip_margin_min`, ex. 10 min).

### 4.3 Lune (phase & séparation angulaire)
- Calcul pour le milieu de nuit (et heure par heure sur le graphique) :
  - Fraction illuminée (`0 %` à `100 %`), nom de phase (Nouvelle Lune, Premier Quartier, Pleine Lune, etc.), heures de lever/coucher lunaire.
  - Pour chaque cible : **séparation angulaire minimale** entre la cible et la Lune pendant sa fenêtre de visibilité (lorsque la Lune est au-dessus de `0°`).
  - Règle d'impact :
    - Si la Lune est couchée pendant tout le créneau → impact nul (`0`).
    - Sinon, pénalité croissante avec `illumination` et décroissante avec `separation_deg` :
      - Forte sur les objets **large bande** (`G`, `RN`, `DN`, `OCl`).
      - Modérée sur `GCl` et `MIX`.
      - Faible sur les objets **bande étroite** (`HII`, `SNR`, `PN`) si l'utilisateur dispose d'un filtre Dual-Band ou Narrowband (Ha/OIII/SII), sauf séparation critique `< 25°`.

### 4.4 Optique, cadrage & calcul de mosaïque
Pour un rig donné (`fov_w`, `fov_h` en degrés via formule exacte `2 * arctan(sensor / (2 * f_eff))`) et une cible `(major_deg, minor_deg, pa_deg)` :
- Marge de respiration configurable (`framing_margin = 1.15`, soit 15 % autour de l'objet).
- Dimensions utiles souhaitées : `req_maj = major_deg * framing_margin`, `req_min = minor_deg * framing_margin`.
- Évaluation de l'orientation capteur :
  - Si `allow_camera_rotation = True` : on teste l'alignement du grand côté du capteur sur `pa_deg` (et `pa_deg + 90°`) pour minimiser le nombre de panneaux et maximiser le taux de remplissage.
  - Si `allow_camera_rotation = False` : orientation fixe (`0°` ou `90°` selon la config).
- **Classification du cadrage** :
  - `TOO_SMALL` : `major_deg < 0.06 * min(fov_w, fov_h)` ou diamètre < `25 px` (avertissement : objet très petit pour cette focale).
  - `OPTIMAL` : tient dans **1 panneau** avec remplissage entre `15 %` et `85 %` du champ.
  - `TIGHT` : tient dans **1 panneau** mais remplissage `85 %–100 %` (cadrage serré).
  - `MOSAIC_REQUIRED` : dépasse le champ d'un panneau → calcul de la grille minimale `rows × cols` avec pas `step_w = fov_w * (1 - overlap)`, `step_h = fov_h * (1 - overlap)`.
    - Calcul des **coordonnées `(RA, Dec)` de chaque panneau** par projection tangente (gnomonique) centrée sur l'objet et orientée selon `camera_pa_deg`.
    - Estimation du temps d'intégration disponible **par panneau** (`slot_duration / (rows * cols)`).
    - Statut `MOSAIC_TOO_LARGE` si `rows * cols > rig.max_mosaic_panels`.

### 4.5 Moteur de recommandation de filtres
Entrées : `object_type`, `rig.sensor_type` (`OSC` / `MONO`), `site.bortle_class`, `moon_impact`, `rig.owned_filters`.
Sorties structurées :
- `primary_recommendation` : stratégie idéale (ex. *Dual-Band Ha/OIII 3–7 nm* ou *SHO (Ha/OIII/SII)* ou *UV/IR Cut* ou *LRGB*).
- `matched_owned_filters` : filtres recommandés parmi ceux que l'utilisateur possède effectivement.
- `missing_filter_hint` : suggestion si aucun filtre possédé n'est optimal (ex. *"Un filtre Dual-Band Ha/OIII améliorerait nettement le contraste sous Lune/Bortle 6"*).
- `rationale_fr` : explication courte (1 phrase) justifiant la recommandation.

Matrice de base (affinée selon Lune et Bortle) :
- **`HII` / `SNR` / `PN`** :
  - OSC : `Dual-Band Ha/OIII` (recommandé en priorité, quasi indispensable sous Lune > 35 % ou Bortle ≥ 5), sinon `CLS/UHC` ou `UV/IR Cut` sous ciel noir sans Lune.
  - MONO : `SHO` (`Ha`, `OIII`, `SII`) ou `HOO` (`Ha`, `OIII`) ; `RGB` additionnel optionnel pour la couleur des étoiles.
- **`G` (Galaxies) / `RN` (Réflexion) / `DN` (Obscures) / `GCl` / `OCl`** :
  - OSC : `UV/IR Cut` (Bortle 1–4, faible Lune) ou filtre anti-PL large bande `L-Pro` (Bortle 5–7). Avertissement fort si Lune brillante/proche (ne pas utiliser de Dual-Band sur une galaxie, sauf ajout Ha sur galaxies riches en zones HII).
  - MONO : `LRGB` (+ couche `Ha` optionnelle sur grandes galaxies spirales comme M31/M33/M51/M101).
- **`MIX` (ex. M42, M20, NGC1977)** :
  - OSC : `UV/IR Cut` (ou `L-Pro`) pour préserver la réflexion bleue, ou `Dual-Band Ha/OIII` sous forte Lune (en précisant la perte des composantes de réflexion).
  - MONO : `LRGB + Ha` ou `HaLRGB`.

### 4.6 Scoring & Planification de soirée (1, 2 ou 3 objets)

#### Score composite transparent (`0..100`) pour une cible sur un créneau `[t_start, t_end]`
Chaque composante est exposée à l'utilisateur dans une infobulle/jauge :
1. **Qualité de visibilité (35 %)** : durée utile du créneau (saturation autour de 3h–4h pour 1 objet, proportionnelle au créneau en multi-objets) + altitude moyenne/maximale (pénalité de masse d'air sous 30°).
2. **Adéquation champ / cadrage (25 %)** : `OPTIMAL` (100), `TIGHT` (80), `MOSAIC_REQUIRED` selon le nombre de panneaux (75 pour 2 panneaux, 60 pour 4, dégressif si >4 ou si temps/panneau < 30 min), `TOO_SMALL` (25).
3. **Conditions Lune & Bortle (20 %)** : adéquation du type d'objet + filtres possédés face à la Lune et au Bortle du site.
4. **Intérêt photographique / luminosité (15 %)** : rang curaté + brillance de surface.
5. **Journal d'observations (5 % + filtres)** : bonus si cible `in_progress` (encourager à finir une intégration commencée), option pour exclure les cibles `completed`.

#### Optimisation multi-cibles (`K ∈ {1, 2, 3}`)
- Paramètres configurables par soirée :
  - `target_count`: `1`, `2` ou `3`.
  - `min_slot_minutes`: durée minimale par cible (défaut `90 min` en 1–2 objets, `60 min` en 3 objets).
  - `transition_minutes`: temps mort entre deux cibles pour pointage, centrage, mise au point, calibration guidage (défaut `15 min`).
  - `allow_mosaics`: booléen (défaut `True`).
  - `pinned_target_ids`: 0 à `K` cibles imposées par l'utilisateur (le planificateur place les cibles imposées sur leurs meilleurs créneaux et complète les créneaux restants).
  - `object_types`: filtre optionnel (ex. uniquement nébuleuses en émission par nuit de pleine Lune).
- **Algorithme** :
  - Discrétisation de la nuit en pas de 15 minutes (`T ≤ 56` tranches).
  - Présélection des `N` meilleures cibles candidates visibles cette nuit (`N = 40` + toutes les cibles épinglées).
  - Recherche exacte des combinaisons ordonnées de `K` cibles distinctes et de leurs bornes de découpage `[s_1, e_1], ..., [s_K, e_K]` respectant :
    - inclusion dans les fenêtres hors-horizon de chaque cible,
    - `e_i - s_i >= min_slot_minutes`,
    - `s_{i+1} >= e_i + transition_minutes`,
    - présence de toutes les cibles épinglées.
  - Objectif : maximiser la somme pondérée des scores de créneaux + couverture utile de la nuit (pénalité douce pour temps mort inexploité).
  - Retourne le **plan optimal** + **2 plans alternatifs diversifiés** (cibles principales différentes).
  - **Édition manuelle post-génération** : l'utilisateur peut remplacer une cible par une autre compatible sur ce créneau ou déplacer les curseurs de début/fin sur la timeline.

---

## 5. Intégrations optionnelles (avec résilience hors-ligne)

### 5.1 Aperçu du ciel (DSS2 / Aladin)
- Endpoint backend `GET /api/sky-preview?ra_deg=...&dec_deg=...&fov_deg=...&size_px=600`.
- Appelle le service public gratuit du CDS Strasbourg (`https://alasky.cds.unistra.fr/hips-image-services/hips2fits`, survey `CDS/P/DSS2/color`, timeout court `5s`).
- **Cache disque local** (`data/cache/sky/`) indexé par clé quantifiée `(ra, dec, fov)` : une cible consultée une fois reste disponible hors-ligne indéfiniment.
- **Repli hors-ligne propre** : si pas de réseau et pas en cache, l'API retourne `offline_fallback: true` et le composant frontend dessine un **fond de ciel schématique** (grille RA/Dec graduée, ellipse exacte de l'objet, boussole N/E) sous l'overlay de cadrage/mosaïque.

### 5.2 Météo & couverture nuageuse (Open-Meteo)
- Endpoint backend `GET /api/weather?site_id=...&date=...`.
- Appelle Open-Meteo (gratuit, sans clé API) pour récupérer heure par heure sur la fenêtre de nuit :
  - Nébulosité totale (`cloud_cover`), nuages bas/moyens/hauts,
  - Température (`temperature_2m`), humidité (`relative_humidity_2m`), **point de rosée (`dew_point_2m`)** → indicateur de risque de buée quand `T - T_dew < 3°C`,
  - Vent (`wind_speed_10m`) → alerte guidage si rafales fortes.
- Cache local TTL 1 heure ; si hors-ligne ou date > 14 jours, message discret sans bloquer la planification.

---

## 6. Exports

1. **Fiche de soirée imprimable / PDF (`POST /api/exports/pdf`)** :
   - En-tête : date de nuit, site (lat/lon, Bortle), rig (focale, F/D, capteur, FOV, échantillonnage), horaires de crépuscule, résumé Lune et météo (si disponible).
   - Graphique d'altitude de la nuit (courbes des 1–3 cibles sélectionnées + silhouette d'horizon + marqueurs de méridien et créneaux attribués).
   - Fiche détaillée par cible : présentation, coordonnées J2000 (HMS/DMS), créneau planifié, altitude min/max, heure de transit, filtres recommandés, cadrage / grille de mosaïque et tableau des coordonnées des panneaux si mosaïque.
2. **Export JSON (`POST /api/exports/json`)** : structure complète normalisée (métadonnées nuit + site + rig + créneaux + panneaux mosaïque) réutilisable par d'autres outils ou scripts.
3. **Export CSV (`POST /api/exports/csv`)** : une ligne par cible (ou par panneau de mosaïque : `M31_P1`, `M31_P2`…) avec RA/Dec en degrés et HMS/DMS, PA, début/fin locaux et UTC, filtre recommandé.

---

## 7. Interface utilisateur (UX)

- **Navigation claire en 5 onglets** :
  1. **Planifier une nuit** (écran principal) : sélection Date / Site / Rig / Mode (1, 2 ou 3 objets) + options rapides (épingler cible, autoriser mosaïques, filtre type) → bandeau nuit (crépuscules, Lune, météo horaire) → **Timeline Gantt de la nuit** + **Graphique d'altitude avec silhouette d'horizon** → cartes des cibles planifiées (avec bouton « Aperçu cadrage/mosaïque », changement de cible, export PDF/JSON/CSV, sauvegarde session).
  2. **Catalogue & Cibles** : liste filtrable/triable des objets visibles ce soir (ou tout le catalogue), fiche détaillée (présentation FR, filtres conseillés, courbe d'altitude, aperçu DSS + overlay cadrage/mosaïque interactif avec curseur d'angle de rotation PA, bouton « Épingler pour ce soir » / « Ajouter au journal »).
  3. **Sites & Horizons** : CRUD sites (lat/lon, altitude, Bortle, altitude min utile) + **Éditeur visuel interactif d'horizon** (ajout/déplacement/suppression de points sur graphique Azimut 0–360° × Altitude 0–90° + tableau synchronisé + import/export `.hrz`).
  4. **Matériel (Rigs)** : CRUD rigs avec sélecteur de préréglages (télescopes, caméras/APN, smart telescopes), calcul temps réel du FOV et de l'échantillonnage, sélection des filtres possédés et paramètres mosaïque.
  5. **Journal d'observations** : suivi des cibles `À faire` / `En cours` / `Terminé`, barre de progression vers l'objectif d'heures, ajout rapide de logs d'exposition.
- **Basculer thème** dans la barre supérieure : **Sombre Astronomie** (défaut) / **Vision Nocturne Rouge** (monochrome rouge faible luminance pour usage sous le ciel).

---

## 8. Risques et garde-fous techniques

| Risque | Mesure de mitigation |
| :--- | :--- |
| `astropy` tente de télécharger les tables IERS sans internet | Désactivation explicite (`iers.conf.auto_download = False`) au démarrage + test automatisé sans réseau |
| Lenteur du calcul AltAz sur des centaines de cibles | Vectorisation `astropy` par matrice `(N_targets × N_times)` + benchmark dans les tests (< 0.5 s pour 300 cibles) |
| Bruit / données incomplètes dans OpenNGC (ex. tailles manquantes sur nébuleuses étendues) | Couche curatée prioritaire (~250–300 cibles phares vérifiées avec vraies dimensions photographiques et descriptions FR) |
| Surcharge de complexité UI sur l'éditeur d'horizon et la mosaïque | Composants SVG dédiés, propres et testables, zéro dépendance lourde inutile |
| Indisponibilité DSS / Open-Meteo | Timeouts courts, cache disque, repli gracieux 100 % fonctionnel hors-ligne |
