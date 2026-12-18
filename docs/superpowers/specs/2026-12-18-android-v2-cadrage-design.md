# Cadrage et mosaïque sur le téléphone — conception

*Chantier v2 de l'application Android, cadré avec JP le 18/12/2026.*

## Besoin

Sur le terrain, Serge veut **vérifier le cadrage d'une cible** avec son matériel : où tombe le
champ du capteur sur le ciel réel, combien de panneaux de mosaïque, et dans quelle orientation.
Il doit pouvoir **corriger l'orientation** sur place et retrouver l'image du ciel **sans réseau**.
Aujourd'hui le téléphone n'affiche que le texte « Mosaïque R×C ».

## Décisions de JP

| # | Question | Décision |
|---|----------|----------|
| 1 | Quoi | **Aperçu de cadrage** (image du ciel + cadre du rig + panneaux de mosaïque, bascule Mosaïque / Champ natif), comme `MosaicPreview` du PC ; pas les « Cadres des rigs » de la Photo HD |
| 2 | Orientation | **Réglable et mémorisée** par rig + cible sur le téléphone : Auto / Paysage / Portrait + curseur, angle affiché en ASIAIR ; la mosaïque se recalcule |
| 3 | Coordonnées J2000 des panneaux | Tableau **repliable** sous l'image, seulement pour une mosaïque |
| 4 | Hors ligne | **Préchargement** des images du ciel des cibles du plan dès qu'il est calculé avec du réseau, plus un **repli** (cadre sur fond noir, « Image du ciel indisponible hors ligne ») |

## Existant

- Moteur (inchangé) : `POST /api/catalog/framing` (`previewFraming`, cadrage pour un angle
  donné), `GET/PUT/DELETE /api/rigs/{rig}/orientations/{cible}` (angle mémorisé, repris par le
  plan), `GET /api/catalog/sky-preview` (DSS2, cache disque ; sur le téléphone ce cache est dans
  `/data`, persisté dans IndexedDB : une image vue une fois reste disponible hors ligne).
  La durée du créneau ne change que `minutes_per_panel` : la géométrie du cadrage est la même
  dans le plan et dans la fiche cible.
- PC : `frontend/src/components/MosaicPreview.tsx` (géométrie, SVG, orientation, tableau),
  `asiairAngleDeg` / `paFromAsiairDeg` / `formatRaHms` / `formatDecDms` dans `utils/format.ts`.
- Téléphone : `TargetScreen` (fiche cible, ouverte depuis *Ce soir* et *Cibles*, a déjà
  `detail.framing` et `detail.optics`), `PhotoViewer` plein écran avec gestes
  (`photoGestures.ts` : pincer, glisser, double tap), `apiImages.ts` (`fetchImageUrl`,
  `createLimiter`, `useApiImage`). Les rigs (`allow_camera_rotation`) sont chargés dans `App`.

## Comportement

### Ouvrir
Dans la fiche cible, un bouton **« Cadrage »** à côté de « Photo HD » ouvre l'aperçu en plein
écran (même principe que la Photo HD), pour le rig courant. Titre : `M31 · <nom du rig>`,
bouton « Fermer ».

### L'aperçu
- Image du ciel DSS2 carrée, cadre du capteur et panneaux numérotés `P1…Pn` orientés selon
  l'angle, ellipse de l'objet, boussole N/E, champ affiché.
- Badges : statut du cadrage, grille `R×C (n pan.)` ou `1×1 (l°×h°)`, `~x min/panneau`.
- Bascule **Mosaïque R×C / Champ natif** si la cible demande une mosaïque.
- Pincer pour zoomer (1× à 8×), glisser, double tap pour revenir (gestes de la Photo HD).
- Le **champ de l'image est fixé à l'ouverture** : tourner le capteur ne recharge pas l'image
  (sinon, hors ligne, l'image disparaîtrait à chaque angle). Différence assumée avec le PC.
- Repli : si l'image ne vient pas, cadre et panneaux sur fond noir quadrillé avec
  « Image du ciel indisponible hors ligne ».
- Note du moteur (`note_fr`) sous l'image ; tableau repliable **« Coordonnées des panneaux (n) ▸ »**
  (AD / Déc J2000) pour une mosaïque seulement.

### Orientation
- Rig avec rotation : boutons **Auto / Paysage / Portrait** et curseur **« Angle du capteur
  (ASIAIR) »** 0–179° par pas de 5°, comme le PC. Chaque changement recalcule le cadrage
  (`previewFraming`, réponse dépassée ignorée) et mémorise l'angle (`saveOrientation`, ou
  `clearOrientation` pour Auto), enregistrement différé de 400 ms pour le curseur et envoyé
  à la fermeture s'il est encore en attente.
- Rig sans rotation (smartscopes) : « Cadrage fixe (0° — ce rig ne dispose pas de rotation du
  capteur) », pas de réglage.
- Au retour, si l'angle a changé : la fiche cible se recharge et *Ce soir* recalcule le
  programme (l'angle mémorisé est repris par le plan). Un plan de session rouverte (figé)
  n'est pas modifié.

### Préchargement hors ligne
Après chaque calcul du programme de *Ce soir* (y compris un plan de session rouverte), le
téléphone demande en arrière-plan l'image du ciel de chaque cible du programme, **avec
exactement le même chemin que l'aperçu** (même fonction partagée), donc le même fichier de
cache. Deux requêtes à la fois au plus, une seule fois par chemin et par lancement de
l'application, échecs ignorés en silence (hors ligne : rien à faire). Sauvegarder une session
n'a rien à ajouter : son plan a déjà été calculé, donc préchargé.

## Partage PC / téléphone
La géométrie pure (champ de l'image, chemin `sky-preview`, taille et pas des panneaux, grille
affichée) sort de `MosaicPreview` dans `frontend/src/utils/framing.ts`, testée, utilisée par le
PC, l'aperçu du téléphone et le préchargement. Le PC garde exactement son comportement.

## Hors périmètre
« Cadres des rigs » (plusieurs rigs superposés) sur le téléphone, choix du relevé (Pan-STARRS,
Legacy) dans l'aperçu, transfert des angles entre PC et téléphone, préchargement du catalogue.

## Risques
- **Clé de cache** : une différence d'arrondi entre préchargement et aperçu ferait rater le
  cache hors ligne. Parade : une seule fonction pour le chemin, test qui le vérifie.
- **Angle mémorisé changé après le préchargement** : le champ peut changer légèrement
  (grille différente). La marge de 45 % le rend rare ; sinon le repli s'affiche, et l'image
  sera bonne au prochain calcul avec réseau.
- Gestes : le curseur d'angle ne doit pas déclencher le glisser de l'image (hors de la zone image).

## Critères de succès
1. Depuis *Ce soir* ou *Cibles* → fiche → **Cadrage** : image, cadre, panneaux et boussole
   corrects (comparés au PC pour M31 et un rig à mosaïque).
2. Changer l'angle met la grille à jour ; fermer puis rouvrir garde l'angle ; *Ce soir* reprend
   l'angle ; « Auto » revient à l'angle calculé.
3. Calculer *Ce soir* avec réseau, passer en mode avion, ouvrir le cadrage de chaque cible du
   programme : l'image s'affiche.
4. Hors ligne sur une cible jamais vue : repli lisible, pas d'erreur.
5. PC inchangé (vitest, comparaison visuelle de l'aperçu).
