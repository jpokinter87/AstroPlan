# Lot 4 — Vue « Ciel entier » (carte polaire Zénith–Horizon 360°) — design

## Besoin

Compléter la courbe d'altitude temporelle par une **carte polaire interactive Zénith–Horizon (360°)** montrant tout le ciel au-dessus du site d'observation, afin de visualiser immédiatement :
- le **masque d'horizon réel complet sur 360°** (arbres, toits, murs) et le plancher d'altitude minimale utile ;
- les **trajectoires des cibles** de la soirée (trait épais sur leur créneau, pointillé hors créneau, losange au méridien / culmination) et celle de la **Lune** ;
- la **position instantanée** de chaque cible et de la Lune à une heure choisie au curseur (ou animée sur la nuit, ou calée sur « Maintenant » en mode terrain).

## Décisions retenues

### 1. Backend — Azimuts lunaires (`MoonSummary.sample_azimuths_deg`)
- `compute_moon_ephemeris` (`src/astroplan/domain/astronomy.py`) calcule déjà `moon_altaz` en `AltAz` : exposer `sample_azimuths_deg: list[float]` (défaut `[]`) sur `MoonSummary` sans aucun coût supplémentaire, rétrocompatible avec le contrat DriftApp et les sessions existantes.

### 2. Projection polaire & géométrie pure (`frontend/src/utils/allSky.ts`)
- Projection azimutale équidistante vue vers le ciel :
  - **Zénith (90°)** au centre, **Horizon (0°)** sur le cercle extérieur de rayon `R` (`r = R × (1 − alt / 90)`).
  - **Nord (0°)** en haut, **Sud (180°)** en bas, **Est (90°)** à gauche, **Ouest (270°)** à droite (convention carte céleste cohérente avec la boussole de `MosaicPreview`).
- Masque d'horizon 360° : chemin SVG en règle `evenodd` entre le cercle extérieur (0°) et la silhouette réelle échantillonnée tous les 2° via `rawHorizonAt(site, az)`.
- Interpolation linéaire de `(alt, az)` (gestion propre du passage 359° ↔ 0°) à n'importe quel instant `tMs` de la nuit pour les cibles et la Lune.

### 3. Composant réutilisable `AllSkyChart.tsx`
- Affiche la grille (cercles 0°/30°/60°, plancher utile, méridien N–S, 8 points cardinaux), le masque d'horizon 360°, l'arc lunaire, les trajectoires des cibles (épais dans le créneau / pointillé hors créneau / ◆ au transit) et les marqueurs à l'heure du curseur.
- Contrôles sous la carte : curseur horaire (pas de 5 min), boutons **▶ Animer / ⏸ Pause** et **Maintenant** (si la nuit est en cours).
- Panneau latéral compact listant à l'heure du curseur la hauteur, l'azimut/cap et la marge au-dessus de l'horizon pour chaque cible (plus la Lune), avec badge *Active* / *Masquée* / *Sous l'horizon*.
- 100 % compatible avec les 4 thèmes (dont *Nuit rouge pur*).

### 4. Intégration UI
- **Planifier (`PlannerPage.tsx`)** : sélecteur de vue dans *Programme de la nuit* (**Courbe d'altitude** / **Ciel entier 360°** / **Les deux**, choix mémorisé en `localStorage`).
- **Catalogue (`CatalogPage.tsx`)** : bascule compacte **Courbe** / **Ciel 360°** dans la carte *Trajectoire & occultation d'horizon*.

## Hors périmètre

- Tracé de la Voie Lactée / constellations de fond (possible en enrichissement ultérieur sans toucher l'API).
- Portage Android (lot ultérieur).
