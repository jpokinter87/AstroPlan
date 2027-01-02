# Lot M1 — Ergonomie « Ce soir » & Mode « En direct » (APK) — design

## Besoin

Porter le **Lot 1 PC** (`v0.61.0`) sur l'application Android (`mobile/`) pour rendre la préparation et le suivi nocturne sur téléphone aussi fluides que sur PC :
1. Rejeter ou remplacer une cible proposée directement depuis la liste des créneaux de `Ce soir`, et basculer son épingle sans avoir à ouvrir sa fiche.
2. Sauter en un toucher vers la **prochaine Nouvelle Lune** depuis la feuille de date.
3. Suivre la soirée en **mode « En direct »** (statut en cours, prochain événement, trait « Maintenant » sur la frise et la courbe d'altitude).
4. Visualiser la couverture nuageuse horaire directement sous la courbe d'altitude tactile (ruban nuageux + nébulosité à l'heure touchée).

## Architecture et réutilisation (`@shared/`)

Le backend Python embarqué dans Pyodide et `@shared/` fournissent déjà :
- `excluded_target_ids` dans `api.generatePlan` (`@shared/api/client.ts`)
- `next_new_moon_date` dans `PlanResponse` (`@shared/types/astro.ts`)
- `NightTimeline` avec les props `nowMs` et `highlight` (`@shared/components/NightTimeline.tsx`)
- `describeLiveNight`, `cloudSegmentsForNight`, `cloudCoverAt`, `formatShortDateFr` (`@shared/utils/liveNight.ts`)

Aucun changement backend n'est requis pour le Lot M1.

## Décisions retenues

### 1. Exclusions, remplacement et épinglage direct dans `Ce soir` (`TonightPage.tsx`, `App.tsx`)
- État `excludedTargetIds: string[]` dans `App.tsx` (même cycle de vie que `pinnedTargetIds` : en mémoire pour la session, transmis à `TonightPage`, et pris en compte pour fermer une session rouverte si modifié).
- Cohérence épingle / exclusion (identique au PC) :
  - Épingler une cible la retire automatiquement de `excludedTargetIds`.
  - Exclure une cible la retire automatiquement de `pinnedTargetIds`.
- Barre de puces d'exclusions dans `TonightPage` (juste après les épingles) :
  - Chaque cible exclue apparaît sous forme de puce `✕ <ID>` (un toucher la rétablit) + un bouton `Effacer` si ≥ 2 exclusions.
- Sur chaque carte de créneau de `TonightPage` (en dehors du bouton principal d'ouverture de fiche pour éviter tout bouton imbriqué invalide HTML) :
  - Barre d'actions compacte tactile (hauteur ≥ 40 px) sous la fiche du créneau :
    - **« ★ Épingler » / « ★ Épinglée »** : bascule l'épingle (toujours disponible hors session figée, ou même sur session figée pour préparer un recalcul).
    - **« ↻ Remplacer »** (hors session rouverte, si le plan comporte ≥ 2 cibles) : ajoute la cible aux exclusions, la désépingle si besoin, et appelle `api.generatePlan` avec `pinned_target_ids = autres cibles du plan affiché` et `excluded_target_ids = [...excluded, cible]` sans altérer les épingles utilisateur ; le résultat remplace `adjusted` (plan affiché) et fusionne ses courbes dans `adjustedCurves`. Un état `replacingId` indique le recalcul en cours et évite les doubles clics.
    - **« ✕ Exclure »** (hors session rouverte) : ajoute la cible à `excludedTargetIds` (le `useEffect` relance automatiquement le calcul des 3 alternatives sans cette cible).
  - Note : le bouton « + Journal » sera ajouté au Lot M4 lors de l'arrivée de l'onglet Journal mobile.

### 2. Raccourci « 🌑 Prochaine Nouvelle Lune » dans `DateSheet` (`PickSheets.tsx`, `App.tsx`)
- `TonightPage` remonte `resp.next_new_moon_date` (via un callback `onNextNewMoon?: (iso: string | null) => void`) vers `App.tsx`.
- `DateSheet` reçoit `nextNewMoonDate: string | null`.
- Sous le bouton « Cette nuit » (désactivé si `nightDate === todayIsoDate()`), si `nextNewMoonDate` est connu, un bouton **« 🌑 Nouvelle Lune · <date courte FR> »** permet de sauter directement à cette nuit.

### 3. Mode « En direct » dans `Ce soir` (`TonightPage.tsx`, `TouchAltitudeChart.tsx`)
- Horloge `nowMs` rafraîchie toutes les 60 s dans `TonightPage` (initialisée à `Date.now()`).
- Calcul `liveStatus = describeLiveNight({ nowMs, todayIso: todayIsoDate(), nightBounds: resp.night_bounds, slots: plan.slots, moon: resp.moon, isSmartTelescope, timezone })`.
- Bandeau compact au-dessus de la frise :
  - Phase `before` : `⏳ Début de la nuit utile à HH:MM (dans X h Y min)`
  - Phase `live` : badge `● En direct`, statut (`En cours : M42…`) et prochain événement (`Prochain : …`).
- `nowMs` est transmis à `NightTimeline` (trait vertical « Maintenant ») et à `TouchAltitudeChart` (trait vertical « Maintenant »).

### 4. Ruban nuageux horaire & nébulosité tactile (`TouchAltitudeChart.tsx`, `altitude.ts`)
- `TouchAltitudeChart` accepte deux props optionnelles rétrocompatibles :
  - `nowMs?: number | null`
  - `weatherHours?: WeatherHour[]`
- Lorsque `weatherHours` fournit des tranches recouvrant la nuit (`cloudSegmentsForNight`) :
  - La marge basse du SVG passe de `20` à `30` (et hauteur `210`) pour dessiner une bande fine (6 px) de nébulosité colorée (`--success` / `--warning` / `--danger`) juste sous l'axe `0°`, au-dessus des heures.
  - La légende affiche un repère discret `Nuages (vert/orange/rouge)`.
- Dans `readoutAt` (`altitude.ts`), ajout du champ optionnel `cloudPct: number | null` calculé avec `cloudCoverAt(weatherHours, ms)`, affiché dans l'encart tactile (`· Nuages XX %`) lorsque disponible.
- `TonightPage` passe `weatherHours={props.weather.forecast?.available ? props.weather.forecast.hours : undefined}` et `nowMs={liveNowMs}` à `TouchAltitudeChart`.

## Critères de succès

1. Tous les tests existants + nouveaux tests vitest (`mobile/npm test`) passent.
2. `cd mobile && npm run build` compile TypeScript (`tsc -b`) et Vite sans erreur ni avertissement bloquant.
3. Les 4 thèmes (`auto`, `night`, `dusk`, `day`) conservent des contrastes lisibles (couleurs par variables CSS existantes uniquement).
4. Zéro bouton imbriqué (accessibilité HTML valide) dans les cartes de créneaux.
