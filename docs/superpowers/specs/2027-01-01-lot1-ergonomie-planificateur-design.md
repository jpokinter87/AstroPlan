# Lot 1 — Ergonomie du planificateur & Mode « En direct » — design

## Besoin

Rendre l'onglet **Planifier** (PC) plus fluide lors de la préparation d'une soirée et plus lisible sur le terrain pendant la nuit :
1. Pouvoir rejeter ou remplacer une cible proposée sans repartir de zéro, et accéder aux actions *Épingler* / *+ Journal* directement depuis les cartes du plan.
2. Rendre le recalcul cohérent : aujourd'hui certains réglages recalculent automatiquement et d'autres exigent un clic sur *Planifier la soirée* sans avertissement.
3. Naviguer rapidement d'une nuit à l'autre ou jusqu'à la prochaine Nouvelle Lune.
4. Suivre l'avancement en direct pendant la nuit (curseur « Maintenant », prochain événement) et corréler d'un coup d'œil les courbes d'altitude avec la couverture nuageuse horaire et la fenêtre dégagée.

## Décisions retenues

### 1. Actions directes sur les cibles planifiées (`Exclure`, `Remplacer`, `Épingler`, `+ Journal`)
- **Backend** :
  - Ajout de `excluded_target_ids: list[str]` (défaut `[]`) à `PlanRequest` et `ApiPlanRequest`.
  - Dans `_build_candidates` (`src/astroplan/domain/planner.py`) : toute cible présente dans `excluded_target_ids` est écartée (sauf si elle est explicitement épinglée ; côté UI, exclure désépingle et épingler retire des exclusions).
  - Rétrocompatible avec le contrat DriftApp (`tests/api/test_contrat_driftapp.py`).
- **Frontend (`PlannerPage.tsx`)** :
  - État `excludedTargetIds: string[]` affiché sous forme de badges réversibles (`✕ NGC 7000 ×` + bouton `Effacer`) dans la barre d'épinglage/exclusions.
  - Sur chaque carte de cible planifiée :
    - **« ↻ Remplacer »** (visible si le plan comporte ≥ 2 cibles et hors session rouverte) : ajoute la cible à `excludedTargetIds`, désépingle si besoin, et appelle `api.generatePlan` en figeant temporairement les *autres* cibles du plan affiché (`pinned_target_ids = otherIds`) sans modifier les épingles utilisateur ; le plan obtenu devient le plan affiché (`customPlan`) et ses courbes sont fusionnées.
    - **« ✕ Exclure »** (hors session rouverte) : ajoute la cible à `excludedTargetIds` (et désépingle si besoin) ; le recalcul automatique régénère les 3 alternatives sans cette cible.
    - **« ★ Épingler » / « ★ Épinglée »** : bascule l'épingle (et retire la cible des exclusions si présente).
    - **« + Journal » / « ✓ Journal »** : crée le projet dans le journal (`status: "todo"`, `goal_hours: slot.exposure?.moonless_hours ?? 4`), désactivé si la cible est déjà suivie (`slot.project_status` non nul ou ajoutée pendant la session).

### 2. Recalcul automatique cohérent & raccourcis de date
- **Recalcul automatique** : tout changement de paramètre (site, rig, date, crépuscule, nombre d'objets, cases à cocher, types, constellations, épingles, exclusions) déclenche `runPlan()` automatiquement ; les champs numériques (`minSlotMinutes`, `transitionMinutes`) sont débouclés de **250 ms** pour éviter des calculs intermédiaires pendant la frappe. Le bouton en en-tête devient un rafraîchissement manuel (*« Recalculer »*).
- **Raccourcis de date** :
  - Backend (`astronomy.py`) : fonction pure `compute_next_new_moon_date(from_date: date, longitude_deg: float = 0.0) -> date` qui échantillonne 35 nuits consécutives à minuit solaire local via `Astropy` (`get_body("sun")` / `get_body("moon")`, sans dépendance `tzdata`, compatible Pyodide) et retourne le premier minimum local d'élongation strictement après `from_date` (100 % hors-ligne, saute à la lunaison suivante si `from_date` est déjà la Nouvelle Lune).
  - Champ `next_new_moon_date: date | None = None` exposé dans `ApiPlanResponse` (aucune requête supplémentaire, compatible DriftApp).
  - Frontend (`PlannerPage.tsx`) : barre compacte sous/à côté de l'input date : `◀` (−1 j), `Ce soir` (désactivé si déjà aujourd'hui), `▶` (+1 j), et `🌑 Nouvelle Lune` (saute à `next_new_moon_date`, date affichée en infobulle).

### 3. Mode « En direct », fenêtre dégagée sur la frise & ruban nuageux
- **Surlignage fenêtre dégagée** : `PlannerPage` passe `highlight={clearWindow}` à `NightTimeline` (le rendu et la classe `.timeline-highlight` existent déjà).
- **Mode « En direct »** :
  - Fonction pure `describeLiveNight(nowMs, nightBounds, slots, moon, isSmartTelescope, timezone)` (dans `frontend/src/utils/liveNight.ts`) :
    - Si `nowMs` est dans `[night_start_utc, night_end_utc]` : indique la cible en cours (ou *Transition* / *Hors créneau*) et le **prochain événement** parmi : fin de créneau / changement de cible, méridien / culmination d'une cible active, lever/coucher de la Lune, fin de nuit utile — avec délai restant (`dans X h Y min`).
    - Si la nuit affichée est celle d'aujourd'hui et `nowMs < night_start_utc` : mention discrète *« Début de la nuit utile dans X h Y min »*.
  - Horloge rafraîchie chaque minute dans `PlannerPage` ; un trait vertical **« Maintenant »** est tracé dans `NightTimeline` et `AltitudeChart` uniquement lorsque `nowMs` est dans `[night_start_utc, night_end_utc]`.
- **Ruban nuageux horaire sur la courbe d'altitude** :
  - `AltitudeChart` accepte une prop optionnelle `weatherHours?: WeatherHour[]`.
  - Lorsqu'elle est fournie, une bande fine (8 px) au bas de la zone de tracé colorie chaque tranche horaire recoupant la nuit selon `weatherLevel("cloud", h.cloud_cover_pct)` (`--success`, `--warning`, `--danger`, lisibles dans les 4 thèmes y compris Nuit rouge pur).
  - L'infobulle au survol affiche aussi la couverture nuageuse prévue à l'heure survolée si disponible.

## Hors périmètre (lots suivants)

- Portage sur l'application Android (prévu après validation terrain sur PC).
- Autocomplétion / import FITS du Journal (Lot 2).
- Décentrage et détection de voisins dans le champ (Lot 3).
