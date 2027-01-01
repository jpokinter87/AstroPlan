# Feuille de route — Évolutions AstroPlan

Date : 2027-01-01  
Stratégie de déploiement : **PC d'abord**, puis portage sur l'application Android une fois chaque lot validé sur le terrain.  
Méthode : chaque lot fait l'objet d'une spec (`docs/superpowers/specs/`) et d'un plan (`docs/superpowers/plans/`) dédiés avant implémentation.

---

## Lots retenus

### Lot 1 — Ergonomie du planificateur & « Mode En direct »
- Actions directes sur chaque cible planifiée : exclure pour la nuit / remplacer, « + Journal », « ★ Épingler ».
- Cohérence du recalcul des paramètres du planificateur.
- Raccourcis de navigation par date (`◀` · `Ce soir` · `▶` · `🌑 Prochaine Nouvelle Lune`).
- Mode « En direct » : curseur temps réel « Maintenant » sur la courbe d'altitude et la frise, prochain événement de la nuit.
- Surlignage de la fenêtre dégagée sur la frise (`highlight`) et ruban nuageux horaire sous la courbe d'altitude.

### Lot 2 — Journal fluide & import FITS
- Autocomplétion catalogue dans le formulaire d'ajout au Journal.
- Pont « Consigner dans le journal » depuis une session sauvegardée ou un créneau planifié.
- Import d'un lot / dossier de fichiers FITS (`astropy.io.fits`) pour pré-remplir automatiquement objet, date, filtre, nombre de poses et durée unitaire.

### Lot 3 — Cadrage avancé
- Détection et affichage des objets catalogue voisins dans le champ sur l'aperçu DSS2.
- Décentrage libre du cadre (offset AD/Déc mémorisé par couple rig + cible ; coordonnées J2000 du centre réel reprises dans le plan et les exports).
- Tableau comparatif « Quel rig choisir ? » dans la fiche Catalogue.

### Lot 4 — Vue « Ciel entier » (carte polaire Zénith–Horizon)
- Carte polaire SVG interactive (Nord en haut, zénith au centre) avec silhouette de l'horizon réel, trajectoires des cibles de la soirée, Lune, méridien et curseur d'heure.

### Lot 5 — Météo astronomique enrichie
- Jet-stream en altitude (250–300 hPa) → indicateur simple de *seeing*.
- Amplitude thermique nocturne (`ΔT`) → alerte de dérive de mise au point.
- Aérosols / poussières (Open-Meteo Air Quality, optionnel avec repli hors-ligne propre).
- Seuil de vent maximal configurable par rig.

### Lot 6 — Campagnes multi-nuits
- Alertes « Fin de saison » sur les projets `En cours` du Journal.
- Stratégie mixte Lune / sans-Lune sur une même nuit et répartition conseillée par filtre.
- Collections / challenges (Messier, Caldwell, Débutant…) reliés au Journal.

### Lot 7 — Cibles personnalisées & Comètes brillantes
- Création et sauvegarde de cibles personnalisées (AD/Déc) dans l'interface (s'appuyant sur les cibles libres déjà supportées par le backend).
- Import en 1 clic des éléments orbitaux MPC (`Soft00Cmt.txt`) + calcul orbital 100 % hors-ligne (position, magnitude estimée, visibilité, cadrage) pour planifier les comètes brillantes comme un objet DSO.

---

## Chantiers en réserve (à envisager ultérieurement)

- **Exports séquenceurs** : N.I.N.A. (`.json` / `.xml`), KStars/Ekos, SkySafari (`.skylist`), copie rapide ASIAIR/Seestar.
- **Smartscopes en mode alt-az** : calcul de rotation de champ, perte par recadrage, pose unitaire max et alerte « trou du zénith ».
- **Repères terrain** : étoile brillante de mise au point (Bahtinov) par créneau et repères / alertes de proximité des planètes brillantes.
- **Terrain hors-ligne & PC ↔ Android** : pack « Départ sur le terrain » (pré-cache météo + DSS2 + photos HD en 1 clic) et partage PC ↔ téléphone par QR code sur le réseau local.
