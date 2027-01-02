# Feuille de route — Migration mobile APK (Lots M1 à M5)

Date : 2027-01-02  
Référence PC : [2027-01-01-feuille-de-route-evolutions.md](./2027-01-01-feuille-de-route-evolutions.md) (Lots 1 à 7 livrés en `v0.61.0` → `v0.67.0`).  
Architecture : l'application Android (`mobile/`) embarque déjà le moteur Python complet `astroplan` via Pyodide et partage `@shared/` (`frontend/src/`). La migration porte donc essentiellement sur l'interface tactile `mobile/src/`, les tests `vitest`, et la compatibilité Android/WebView (notamment CORS).

## Rythme retenu

Livraison **lot par lot (M1 → M5)** : pour chaque lot, spec + plan dans `docs/superpowers/`, implémentation TDD, vérifications (`mobile`: `npm test` + `npm run build`, backend: `pytest` si touché), commit Conventional Commits et push sur `origin main` (déclenchant la release GitHub et la génération automatique de l'APK signé).

---

## Lots mobiles

### Lot M1 — Ergonomie « Ce soir » & Mode « En direct » *(Lot 1 PC)*
- Actions directes sur chaque cible planifiée dans `Ce soir` : **↻ Remplacer** (garde les autres cibles du plan affiché), **✕ Exclure** (régénère les alternatives sans cette cible) et **★ Épingler / Épinglée**, avec barre de puces d'exclusions réversibles (`✕ M42 ×`, `Effacer`).
- Raccourci **🌑 Prochaine Nouvelle Lune** dans la feuille de date (`DateSheet`), alimenté par `next_new_moon_date` de `PlanResponse` (100 % hors-ligne).
- **Mode « En direct »** : horloge rafraîchie chaque minute, bandeau temps réel (`describeLiveNight`) dans `Ce soir`, curseur vertical « Maintenant » sur `NightTimeline` et `TouchAltitudeChart`.
- **Ruban nuageux horaire** sous `TouchAltitudeChart` (`cloudSegmentsForNight`) et affichage de la nébulosité prévue dans l'encart tactile (`cloudCoverAt`).

### Lot M2 — Vue « Ciel entier 360° » & Météo enrichie *(Lots 4 & 5 PC)*
- Bascule **Courbe / Ciel 360°** dans `Ce soir` et `TargetScreen` réutilisant `@shared/components/AllSkyChart` (`compact={true}` adapté au tactile).
- Seuil de vent maximal par rig (`max_wind_kmh`) dans `RigEditor`.
- Météo enrichie dans `WeatherBanner` et `WeatherSheet` : jet-stream (seeing), amplitude thermique nocturne `ΔT` (dérive mise au point), alerte vent max du rig actif, option aérosols / poussières CAMS (avec repli hors-ligne propre).

### Lot M3 — Cadrage avancé *(Lot 3 PC)*
- Dans `FramingViewer` : affichage des objets catalogue voisins dans le champ (`getNearbyTargets`), décentrage libre tactile du cadre avec persistance (`getFramingCenter` / `saveFramingCenter` / `clearFramingCenter`), bouton « Recentrer » et affichage des coordonnées J2000 réelles.
- Dans `TargetScreen` : tableau comparatif « Quel rig choisir ? » (`getRigComparison`) lorsque ≥ 2 rigs sont configurés.

### Lot M4 — Onglet Journal complet, Campagnes multi-nuits & Stratégie mixte Lune *(Lots 2 & 6 PC)*
- Option **Stratégie mixte Lune** (`mixed_moon_strategy`) dans `OptionsSheet` / `Ce soir` et répartition conseillée par filtre (`filter_allocations`) sur les créneaux et la fiche cible.
- **4e onglet « Journal »** dans la barre de navigation (`Ce soir · Cibles · Journal · Réglages`) :
  - Projets d'observation (filtre par statut, avancement, ajout/suppression de sessions avec autocomplétion catalogue).
  - Pont **« + Journal »** depuis les créneaux de `Ce soir` et depuis `SessionsSheet`.
  - Import d'en-têtes FITS (`@shared/utils/fitsHeader.ts` + `api.parseFitsHeaders`).
  - Alertes **« Fin de saison »** (`getJournalSeasonAlerts`) et **Collections / Challenges** (`getJournalCollections`).

### Lot M5 — Cibles personnalisées & Comètes brillantes *(Lot 7 PC)*
- Sous-vues dans l'onglet `Cibles` (`Catalogue · Mes cibles · Comètes`) :
  - Création / édition / suppression de cibles personnalisées (AD/Déc avec parseur `@shared/utils/coordinates.ts`).
  - Liste des comètes brillantes avec synchro MPC (`Soft00Cmt.txt`, gestion CORS WebView Android via `CapacitorHttp` ou repli import fichier/collage), filtres magnitude/visibilité, épinglage et planification 100 % hors-ligne dans `Ce soir`.
