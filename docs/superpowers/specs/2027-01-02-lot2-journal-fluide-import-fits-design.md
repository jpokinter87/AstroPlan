# Lot 2 — Journal fluide & import FITS — design

## Besoin

Rendre la tenue du **Journal d'observations** (PC) rapide et sans saisie répétitive :
1. Trouver une cible par son nom ou identifiant grâce à l'autocomplétion catalogue (au lieu d'un champ texte nu).
2. Consigner directement les poses d'une soirée planifiée ou sauvegardée depuis **Planifier** sans ressaisir la cible, la date, le site, le rig et le filtre.
3. Importer automatiquement les séances depuis des fichiers ou un dossier de brutes/masters **FITS** (Seestar, ASIAIR, N.I.N.A., Siril…) sans transférer les gigaoctets de pixels sur le réseau.

## Décisions retenues

### 1. Autocomplétion catalogue dans `JournalPage.tsx`
- Le champ « Ajouter une cible au suivi » interroge `api.searchCatalog(q, 8)` (debounce 180 ms), affiche identifiant, nom français et type, et remplit l'identifiant canonique au clic tout en laissant la saisie libre possible.
- À l'ouverture manuelle de la modale « Enregistrer une séance », le site et le rig par défaut reprennent le site/rig actif (et non un état vide au montage).

### 2. Pont « Planifier → Journal »
- Deux points d'entrée dans `PlannerPage.tsx` :
  - bouton **« Logger »** sur chaque carte cible du programme ;
  - bouton **« Consigner »** sur chaque ligne de *Sessions sauvegardées*.
- Ouvre l'onglet **Journal** avec la modale « Enregistrer une séance » pré-remplie (cible, date de la nuit, site, rig, filtre conseillé prioritaire, estimation du nombre de poses sur la durée du créneau).
- Si une session sauvegardée comporte plusieurs cibles (2 à 4), la modale affiche des onglets de cible (`1/N`, cochés une fois enregistrés) et enchaîne automatiquement sur la suivante après chaque enregistrement.

### 3. Import FITS par lecture des seuls en-têtes
- **Côté navigateur** (`frontend/src/utils/fitsHeader.ts`) :
  - Sélection de fichiers (`.fit`, `.fits`, `.fts`), d'un dossier entier (`webkitdirectory`) ou glisser-déposer.
  - Lecture uniquement des premiers 57 600 octets (`File.slice(0, 57600)`, soit 20 blocs FITS de 2 880 octets) jusqu'à la carte `END` : < 1 s pour 500 brutes, empreinte mémoire minimale et fonctionnement identique sur un Raspberry Pi distant.
- **Côté serveur** (`src/astroplan/services/fits_import.py` + `POST /api/journal/parse-fits`) :
  - Analyse des en-têtes via `astropy.io.fits.Header.fromstring` (100 % hors-ligne).
  - Ignore automatiquement les images de calibration (`IMAGETYP`/`FRAME` contenant `DARK`, `FLAT`, `BIAS`, `OFFSET`) et les fichiers non FITS, avec compteurs explicites.
  - Résout la cible depuis `OBJECT` (avec repli sur le nom de fichier Seestar/ASIAIR/N.I.N.A.) vers l'identifiant canonique du catalogue si connu.
  - Calcule la **date de soirée** depuis `DATE-OBS` (règle midi→midi : une pose prise avant 12 h appartient à la soirée de la veille).
  - Gère à la fois les **brutes individuelles** et les **images empilées** (`STACKCNT` / `NCOMBINE` Seestar, Siril, PixInsight) sans confondre pose unitaire et pose totale.
  - Mappe `FILTER` (ou le nom de fichier : `IRCUT`, `LP`, `L-eXtreme`, `Dual`, `Ha`, `OIII`, `SII`, `L/R/G/B`…) vers `FilterCode`, et associe `TELESCOP` / `INSTRUME` au rig configuré correspondant si trouvé.
  - Regroupe les fichiers en séances candidates `(cible, date, filtre, pose unitaire, rig)`.
- **Aperçu modifiable avant écriture** :
  - Modale dans `JournalPage.tsx` affichant le tableau des séances détectées (case à cocher, cible, date, filtre, nombre de poses, durée unitaire, site, rig, total).
  - Un clic sur **« Enregistrer »** consigne toutes les séances cochées via `POST /api/journal/logs` (qui crée ou passe automatiquement chaque projet en `En cours`).

## Hors périmètre

- Portage Android du Journal et de l'import FITS (lot ultérieur).
- Lecture de fichiers RAW DSLR/APN (CR2/NEF/ARW) ou XISF.
