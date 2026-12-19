# Écran de démarrage animé (téléphone) — conception

*Cadré avec JP le 19/12/2026.*

## Besoin

Au lancement de l'appli Android, l'écran n'affiche que « AstroPlan » et une ligne d'état
(« Préparation du moteur : Python… »). JP veut un écran plus soigné : le logo en grand, animé
(les plans se mettent en place, puis l'étoile monte sur l'arc), le titre en grands caractères
dessous, et sous le titre le déroulement des pré-chargements.

## Décisions de JP

- **Téléphone seul** (le PC s'ouvre presque instantanément).
- Logo **redessiné en SVG** (fidèle au PNG `src/astroplan/assets/icons/astroplan.png`, pas au
  pixel près), chaque plan animé séparément.
- L'étoile part de l'extrémité gauche de l'arc et **monte jusqu'au sommet**, où elle reste en
  scintillant doucement : on retrouve le logo.
- Étapes en **liste qui défile** : étapes finies avec ✓ et leur durée, étape en cours en
  pulsation, compteur total en secondes.
- Image d'ouverture Android : **fond uni sans logo** (même teinte `#1a1612`), pour que
  l'animation démarre sans saut.
- Si le moteur est prêt avant la fin, **on finit l'animation** (≈ 3 s depuis l'ouverture), puis
  l'écran s'efface en fondu sur l'appli.
- **Mode Nuit** : le filtre rouge s'applique comme partout.

## Animation (≈ 3 s, CSS seul)

| Temps | Plan |
|---|---|
| 0 – 0,6 s | fond et lueur dorée centrale apparaissent |
| 0,2 – 1,4 s | l'arc se trace de gauche à droite ; les graduations s'allument dans la foulée |
| 0,7 – 1,5 s | la montagne et les sapins montent depuis le bas |
| 1,3 – 2,7 s | l'étoile naît à l'extrémité gauche de l'arc (≈ -112°) et glisse jusqu'au sommet (0°) par rotation autour du centre de l'arc |
| 2,7 – 3,0 s | éclat de l'étoile, puis scintillement lent en boucle |
| 1,5 – 2,1 s | le titre « AstroPlan » apparaît sous le logo |

## Étapes affichées

Étapes du moteur (`boot.ts`) renommées pour l'écran : Démarrage, Moteur Python, Bibliothèques
de calcul, Données enregistrées, Application ; plus **Sites et matériel** (chargement des données
après le moteur, aujourd'hui invisible). En cas d'échec, l'erreur s'affiche en rouge sous la liste
(comportement actuel conservé, l'animation reste).

## Hors champ

PC ; préférence « réduire les animations » ; changement des étapes du moteur.

## Critères de succès

- Tests unitaires de la logique (liste des étapes, durées, condition de fin) verts ; tsc et
  vitest du mobile verts.
- Captures de l'écran à plusieurs instants de l'animation (mode normal et Nuit).
- APK : plus de logo fixe à l'ouverture, animation complète puis fondu vers l'appli ; validé par JP.
