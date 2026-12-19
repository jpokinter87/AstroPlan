# Simplification des horizons (viseur et bouton « Simplifier ») — conception

*Cadré avec JP le 19/12/2026, après les relevés au viseur du jardin de Vauréal.*

## Besoin

Les relevés au viseur sont « touffus » : le tremblement de la main crée des zigzags de 1 à 3° que
la simplification actuelle (Ramer-Douglas-Peucker, tolérance 1°) prend pour des détails. JP veut :

1. un **lissage automatique** des relevés au viseur ;
2. un **bouton « Simplifier »** avec une finesse réglable, applicable à **tout horizon déjà
   enregistré**, sur le **téléphone et le PC** (le PC porte « jardin Vauréal »).

## Méthode (commune)

1. **Médiane glissante sur 5°** (2° de chaque côté) des hauteurs degré par degré : efface les
   pics et creux isolés de 1-2° sans adoucir les vraies marches (bord de toit, haie).
2. Arrondi à 0,5°, puis **Ramer-Douglas-Peucker** existant (`simplifyHorizonRdp`, azimut pondéré
   0,25).

Essai sur « jardin Vauréal » (39 points) : médiane 5° puis tolérance 0,8 / 1,5 / 2,5° →
30 / 23 / 17 points.

Limite assumée : un obstacle de moins de ~3° de large (poteau) peut disparaître ou baisser.
Sans conséquence pratique pour un horizon d'observation ; la marge « hauteur minimale utile »
reste là.

## Viseur

`finishSweep` (`mobile/src/pages/settings/sight/sweep.ts`) : chaque secteur parcouru d'un seul
tenant est filtré (médiane, fenêtre réduite aux bords : les bords restent exacts) avant RDP ; tour
complet : médiane circulaire. Tolérance portée de 1 à **1,5°** (« Équilibrée », comme le panorama).

## Bouton « Simplifier »

- Module partagé `frontend/src/utils/horizonSimplify.ts` (importé par le téléphone via `@shared`) :
  `simplifyHorizon(points, epsilonDeg)` : densifie l'horizon à 1° par interpolation linéaire
  circulaire (comme `horizon_altitude_at` côté Python), médiane circulaire 5°, arrondi 0,5°,
  RDP sur la boucle fermée. Moins de 3 points : rendu tel quel.
- Interface (téléphone `SiteEditor.tsx`, PC `SitesPage.tsx`), à côté des boutons d'horizon :
  liste « Finesse » (Haute précision 0,8° / Équilibrée 1,5° recommandé / Compacte 2,5°, mêmes
  libellés que le panorama) + bouton **« Simplifier »**, visible si l'horizon a au moins 3 points.
  Message « Horizon simplifié : 39 → 23 points. Pensez à enregistrer. »
- Rien n'est enregistré avant « Enregistrer » : ne pas enregistrer = annuler.

## Hors champ

Pas d'aperçu avant/après, pas de traitement par lot de tous les sites, pas de changement de
l'import de fichiers ni du panorama.

## Critères de succès

- Tests : médiane (pic isolé effacé, marche conservée, bords), `simplifyHorizon` (horizon plat →
  peu de points, marche conservée, jonction 359°→0°), viseur (zigzag de tremblement effacé).
- Vérifications habituelles vertes (mobile, frontend, Python inchangé).
- Captures : bouton sur le PC et sur le téléphone ; « jardin Vauréal » simplifié par JP lui-même.
