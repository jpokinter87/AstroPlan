# Spécification — « Est-ce que je sors ce soir ? » (pistes issues de TonightPlan)

- **Date** : 2026-11-29
- **Statut** : validée, prête pour le plan d'implémentation
- **Origine** : étude de TonightPlan (tonightplan.cosmiccaptures.com, v1.3.32). Pistes 1 à 7
  retenues ; pistes 8 (éphémérides : conjonctions, étoiles filantes) et 9 (export/import de la
  configuration) écartées.
- **Plan associé** : `docs/superpowers/plans/2026-11-29-pistes-tonightplan-plan.md`

## 1. Objectif

AstroPlan sait très bien répondre à « quoi photographier et dans quel ordre ». Il répond mal à
la question qui précède : **est-ce que la nuit vaut la peine de sortir, et quand ?** Ce
chantier ajoute :

1. une vue des 7 prochaines nuits ;
2. une météo détaillée heure par heure, avec la fenêtre la plus dégagée, utilisable par le
   planificateur ;
3. une synthèse lunaire de la nuit ;
4. la saison favorable de chaque cible ;
5. les exigences de chaque cible (ciel minimum, temps d'intégration) ;
6. une aide à la création d'un site (GPS, recherche de ville, carte, ciel décrit en mots) ;
7. des petits ajouts d'interface (badge Lune, filtre débutant, filtre direction, points
   cardinaux sur la courbe d'altitude).

Hors périmètre : photos ou notes propres à TonightPlan, taille en « nombre de Lunes », unités
impériales, carte de repérage, éphémérides d'événements, export/import de configuration.

## 2. Décisions validées

| Sujet | Décision |
|---|---|
| Création de site (piste 6) | GPS du navigateur + recherche de ville (géocodage Open-Meteo) + carte cliquable à fond OpenStreetMap |
| Fenêtre dégagée (piste 2) | Option à cocher dans le planificateur, **décochée par défaut** |
| Exigences par cible (piste 5) | Heuristique calculée + surcharge optionnelle dans le catalogue curé |

## 3. Principes transverses

- **Hors ligne d'abord** : tout ce qui relève du calcul (Lune, nuit noire, saisons, exigences)
  reste local. Seuls la météo, le géocodage et les tuiles de carte utilisent le réseau, avec
  timeouts courts et repli propre (même comportement que la météo actuelle).
- **Réutiliser l'existant** : `compute_night_bounds`, `compute_moon_ephemeris`,
  `compute_targets_visibility`, `compute_moon_severity`, les constantes de types de
  `domain/filters.py`, le service météo et son cache.
- **Calculs métier purs et testés** dans `src/astroplan/domain/` ; les routes restent minces.
- Les seuils heuristiques sont des **constantes nommées** en tête de module, documentées comme
  calibrage initial.

## 4. Fonctionnalités

### 4.1 Météo détaillée et fenêtre dégagée (piste 2)

**Données.** La requête Open-Meteo ajoute `visibility`, `wind_gusts_10m` et
`precipitation_probability` aux variables horaires existantes (nuages total/bas/moyens/hauts,
température, humidité, point de rosée, vent). `WeatherHour` gagne `visibility_km`,
`gusts_kmh`, `rain_probability_pct` (tous optionnels).

**Fenêtre dégagée.** Fonction pure `find_clear_window(hours, night_bounds)` :
- une heure est « claire » si sa couverture totale est connue et ≤ `CLEAR_SKY_MAX_CLOUD_PCT`
  (30 %) ;
- on retient la plus longue suite d'heures claires consécutives à l'intérieur de la nuit
  (heure `h` couvrant `[h, h+1[`, bornée à `[night_start, night_end]`) ;
- durée minimale `CLEAR_WINDOW_MIN_MINUTES` (60) ; sinon aucune fenêtre (`None`) ;
- à durée égale, la plus précoce.

`WeatherForecast` gagne `clear_window_start_utc` / `clear_window_end_utc` (optionnels).

**Planificateur.** `PlanRequest` et `ApiPlanRequest` gagnent `window_start_utc` /
`window_end_utc` (optionnels). `plan_night` restreint les bornes de nuit à leur intersection
avec cette fenêtre (si l'intersection est vide ou < `min_slot_minutes` : aucun plan et un
avertissement explicite). Le frontend n'envoie ces bornes que si la case
**« Planifier sur la fenêtre dégagée »** est cochée et qu'une fenêtre existe.

**Interface (Planifier).** Le bloc météo se déplie en grille horaire : lignes nuages
hauts/moyens/bas/total, puis température, écart au point de rosée, visibilité, rafales, pluie ;
une couleur par niveau ; ligne « Fenêtre la plus dégagée : 23 h → 02 h » ou « aucune ».

### 4.2 Synthèse lunaire de la nuit (piste 3)

Fonction pure `summarize_night(night_bounds, moon)` → `NightSummary` :
- `dark_minutes` : durée de la nuit noire ;
- `moon_free_dark_minutes` : minutes de nuit noire avec Lune sous l'horizon (à partir des
  échantillons de `MoonSummary`) ;
- `segments` : frise ordonnée (`twilight`, `dark`, `moon`) de `sunset` à `sunrise`, pour
  l'affichage ;
- `category` : `DARK` (« Nuit noire »), `PARTIAL` (« Lune partielle »), `MOONLIT`
  (« Nuit lunaire ») ;
- `filter_verdicts` : verdict `IDEAL` / `OK` / `NOT_IDEAL` pour 4 familles : large bande,
  bi-bande Ha/OIII, Ha/SII, OIII ;
- `favored_types` / `discouraged_types` : types d'objets conseillés ou à éviter cette nuit ;
- `headline_fr` : phrase de synthèse (« Nuit lunaire : privilégier la bande étroite et les
  amas »).

Règles (calibrage initial) : sévérité de nuit `s = (illumination / 100) × (1 − ratio_sans_Lune)`.
- Catégorie : `DARK` si illumination < 15 % ou ratio sans Lune ≥ 0,8 ; `MOONLIT` si
  illumination ≥ 60 % et ratio < 0,3 ; sinon `PARTIAL`.
- Large bande : `IDEAL` si s < 0,15, `OK` si s < 0,4, sinon `NOT_IDEAL`.
- Bi-bande et Ha/SII : `IDEAL` si s < 0,4, sinon `OK`.
- OIII : `IDEAL` si s < 0,15, `OK` si s < 0,3, sinon `NOT_IDEAL` (bande la plus proche du
  spectre lunaire).
- Favorisés : `CLUSTER_TYPES` toujours ; `NARROWBAND_TYPES` toujours (en bande étroite si s ≥ 0,4).
  À éviter : `BROADBAND_FAINT_TYPES` si s ≥ 0,4.

`night_summary` est ajouté à la réponse de `/api/planner/plan` et de `/api/catalog/tonight`.

**Interface.** Bandeau sous la météo (Planifier et Catalogue) : titre `headline_fr`,
illumination, heures sans Lune ; dépliable : frise crépuscule / nuit / Lune, tableau des
filtres, types conseillés et types barrés.

### 4.3 Les 7 prochaines nuits (piste 1)

Route `GET /api/weather/week?site_id&start_date&twilight_mode` → 7 entrées :
`night_date`, `night_bounds`, `moon_illumination_pct`, `moon_free_dark_minutes`,
`category`, et si disponible `mean_cloud_cover_pct`, `rating_fr`, `clear_window_*`.

- Les données lunaires et la nuit noire sont **toujours** fournies (hors ligne) en réutilisant
  `summarize_night`.
- La météo vient d'**un seul appel** Open-Meteo couvrant `start_date … start_date + 7 j`,
  mis en cache disque (TTL existant d'1 h, fichier distinct `weather_week_*`), découpé nuit
  par nuit avec la logique de `_parse_hourly` (même notation, même fenêtre).
- Hors ligne : `weather_available = false`, le reste est servi.

**Interface (Planifier).** Liste « Les 7 prochaines nuits » : une ligne par nuit (date,
pictogramme et note météo, Lune %, heures sans Lune) ; la meilleure nuit est mise en avant
(note météo puis heures sans Lune) ; un clic règle la date de nuit et relance le plan.

### 4.4 Saison favorable par cible (piste 4)

Fonction `compute_season(site, targets, year, twilight_mode)` : pour le 15 de chaque mois,
visibilité vectorisée de toutes les cibles (pas de 20 min, horizon du site compris).
- Mois « favorable » : minutes visibles ≥ max(120, 25 % de la nuit noire du mois).
- Mois « idéal » : ~~maximum de minutes visibles (à égalité, plus haute altitude au transit)~~
  **amendé le 2026-11-29 (arbitrage audit croisé m2)** : parmi les mois favorables, celui où
  l'altitude maximale atteinte pendant la nuit noire est la plus haute (à égalité, le plus de
  minutes visibles). Motif : le critère « durée » élisait décembre pour les cibles circumpolaires
  d'été (NGC 6543 : 42,7° en décembre contre 69,1° en juillet). À implémenter : plan
  `docs/superpowers/plans/2026-11-29-saison-mois-ideal-altitude-plan.md`.
- Résultat mis en cache **en mémoire** par (site, version de l'horizon, année, crépuscule).
- Objectif de performance : < 3 s au premier appel pour les 1 285 cibles curées, < 50 ms
  ensuite (mesure ajoutée aux tests de performance).

Route `GET /api/catalog/season?site_id&year&twilight_mode` → `{target_id: {good_months: [1..12],
best_month: n}}`.

**Interface.** Fiche cible (Catalogue) : barre de 12 mois (favorables surlignés, idéal marqué,
mois courant entouré) et phrase « Meilleure période : maintenant » / « Revenir en mars ».
Catalogue : menu « Saison » (Tous / Ce mois-ci / mois au choix) filtrant côté client.

### 4.5 Exigences par cible (piste 5)

Modèle : `SkyLevel` = `CITY` | `SUBURBAN` | `RURAL` | `DARK`, avec Bortle maximal compatible
9 / 7 / 4 / 2. Le catalogue curé accepte deux champs optionnels de surcharge :
`min_sky` et `integration_hours` (`[min, max]`).

Fonction pure `estimate_requirements(target)` → `{min_sky, integration_hours, source}`
(`source` = `catalog` si surcharge, sinon `estimate`). Heuristique (calibrage initial) :
- `OCl`, `GCl` → `CITY` ;
- `HII`, `SNR`, `PN` → `CITY` (en bande étroite), `SUBURBAN` si difficulté « difficile » ;
- `G` : brillance de surface si connue (< 23 → `SUBURBAN`, < 24 → `RURAL`, sinon `DARK`, en
  mag/arcsec² comme le catalogue OpenNGC ; recalibré en L4 : les seuils initiaux 13/14
  mag/arcmin² classaient M31, M33 et M51 en ciel noir), sinon magnitude (≤ 8 → `SUBURBAN`, ≤ 10 → `RURAL`, sinon `DARK`) ; « difficile » durcit d'un
  cran ;
- `RN`, `MIX` → `RURAL` (`SUBURBAN` si « facile ») ;
- `DN` → `DARK` ;
- temps d'intégration selon la difficulté : facile 1–3 h, intermédiaire 3–6 h,
  difficile 6–15 h ; `DARK` exigé : borne haute × 1,5.

Exposé dans `TargetNightDetail` et `CatalogTonightItem` (`requirements`).

**Interface.**
- Fiche cible : bloc « Ce qu'il faut » (ciel minimum sur l'échelle Ville → Ciel noir, filtres
  existants, temps d'intégration, mention « estimation » si `source = estimate`).
- Catalogue : case « Adaptées à mon ciel » (Bortle du site actif) et compteur
  « N cibles de plus sous un ciel plus noir ».
- Journal : à l'ajout d'un projet, objectif d'heures pré-rempli par la borne haute estimée
  (au lieu de 4 h fixes), modifiable.

### 4.6 Aide à la création d'un site (piste 6)

- **GPS** : bouton « Ma position » (`navigator.geolocation`, contexte sûr : `localhost`/
  `127.0.0.1`) remplissant latitude, longitude et altitude si fournie.
- **Recherche de ville** : route `GET /api/sites/geocode?q=` (backend, `httpx`, timeout court)
  vers l'API de géocodage d'Open-Meteo ; renvoie au plus 8 résultats (nom, région, pays,
  lat, lon, altitude, fuseau). Seul le texte saisi est transmis. Hors ligne : message clair.
- **Carte** : carte Leaflet à fond de tuiles OpenStreetMap dans la page Sites ; un clic place
  le site, le marqueur se déplace avec les champs ; attribution « © contributeurs
  OpenStreetMap » affichée (politique d'usage des tuiles OSM). La carte ne se charge que quand
  l'utilisateur l'ouvre (aucune requête de tuiles sinon).
- **Ciel décrit en mots** : 4 choix (Ville, Périurbain, Campagne, Ciel noir) avec description,
  réglant la classe de Bortle (8 / 6 / 4 / 2) ; le champ numérique reste disponible.
- README : section confidentialité mise à jour (géocodage et tuiles = seuls nouveaux appels
  réseau, déclenchés par l'utilisateur).

### 4.7 Petits ajouts (piste 7)

- **Badge « Sensible à la Lune »** dans la liste du Catalogue quand
  `filters.moon_warning` est présent (donnée déjà calculée).
- **Filtre « Débutant »** dans le Catalogue (difficulté « facile »).
- **Filtre direction** (N, NE, E, SE, S, SO, O, NO) : azimut de la cible à son altitude
  maximale pendant la visibilité, en 8 secteurs de 45° ; `CatalogTonightItem` gagne
  `best_azimuth_deg`.
- **Points cardinaux sur la courbe d'altitude** (`AltitudeChart`) : repères N/NE/E…
  aux passages de secteur, comme dans TonightPlan.

## 5. Critères de succès

- Chaque fonction métier nouvelle (`find_clear_window`, `summarize_night`, `compute_season`,
  `estimate_requirements`, secteur d'azimut) a des tests unitaires, dont des cas limites :
  nuit sans fenêtre claire, données nuageuses manquantes, nuit polaire (durée 0), Lune
  toujours levée / jamais levée, cible circumpolaire, cible jamais visible, surcharge catalogue.
- Les routes nouvelles ou modifiées ont des tests `TestClient`, réseau simulé (`respx`), y
  compris le mode hors ligne.
- `ruff`, `mypy` (strict), `pytest`, `tsc`, `vitest` et `npm run build` verts à chaque lot.
- Vérification manuelle dans le navigateur à chaque lot (script Playwright de parcours).
- Aucune régression des performances existantes ; `compute_season` dans l'objectif du §4.4.

## 6. Risques

| Risque | Parade |
|---|---|
| Heuristiques mal calibrées (ciel, intégration, verdicts) | Constantes nommées, surcharge catalogue (§4.5), mention « estimation » dans l'UI |
| Coût de `compute_season` | Vectorisation existante, pas de 20 min, cache mémoire, mesure dans les tests |
| Dépendance réseau (géocodage, tuiles) | Déclenchée par l'utilisateur, timeouts, repli ; aucun impact sur le calcul |
| Politique d'usage des tuiles OSM | Chargement à la demande, attribution, usage personnel léger |
| Prévision météo changeante | Fenêtre dégagée en option décochée par défaut (§2) |
