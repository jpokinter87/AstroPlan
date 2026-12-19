# Viseur d'horizon sur le téléphone — plan de réalisation

Spec : `docs/superpowers/specs/2026-12-18-android-v2-viseur-horizon-design.md`.
Méthode : un lot à la fois, tests d'abord pour la logique pure, capture de l'UI à la fin de
chaque lot, APK testé sur le téléphone, push après accord de JP (regrouper : pas de push d'un
changement invisible seul).

## Lot V1 — Logique pure (tests d'abord)
- Positions célestes partagées : `frontend/src/utils/skyPosition.ts` (+ test) reprend de l'essai
  `equatorialToHorizontal`, `sunPosition`, `moonPosition`, `polarisPosition` ; `sunAltitudeDeg`
  de `theme.ts` s'appuie dessus (même résultat : test du thème inchangé).
- `mobile/src/pages/settings/sight/pointing.ts` (+ test) : visée depuis angles / quaternion,
  moyenne circulaire, écart d'azimut (repris de `sensors.ts`).
- `mobile/src/pages/settings/sight/sweep.ts` (+ test) :
  - `usableReferences(site, date)` : Lune / Polaire / ombre selon les seuils de la spec ;
  - `addReading(sweep, reading)` : profil par degré (hauteur max, degré retracé remplacé),
    angle cumulé parcouru ;
  - `closeLoop(sweep, errorDeg)` : correction `−e × t / T` (V3 : `startGap` mesure `e` en revisant
    le point de départ du tracé, correction répartie depuis ce point) ;
  - `finishSweep(sweep)` : degrés couverts → points simplifiés (`simplifyHorizonRdp`, ε = 1°),
    arrondi 0,5°, bornes [0, 90] ;
  - `mergeHorizon(old, new, coveredDegrees)` : remplacement des seuls secteurs couverts,
    jonction 359°→0° comprise.
- Vérifier : vitest PC + mobile, `tsc`.

## Lot V2 — Le viseur
- `sight/useOrientation.ts` : sources gyroscope (`RelativeOrientationSensor`) et boussole
  (`AbsoluteOrientationSensor`, repli `deviceorientationabsolute`), choix automatique, décalage
  de calage, lectures à ~30/s, arrêt propre.
- `sight/HorizonSight.tsx` : plein écran, caméra (`getUserMedia`), croix, étapes Caler → Tracer →
  Refermer (option) / Terminer, bandeau du profil, az/h, avertissements (précision réduite,
  téléphone trop incliné, visée douteuse, écart de fermeture), commandes groupées sous la croix.
- `SiteEditor` : bouton « Relever au viseur », fusion du résultat dans le formulaire (non
  enregistré), message. Retour Android : état `sightOpen` remonté jusqu'à `App`, action
  `close-sight` dans `decideBack` (+ test).
- Vérifier : vitest, `tsc` ; capture (navigateur : sans capteurs, message d'indisponibilité ;
  écran forcé avec lectures simulées pour le bandeau).

## Lot V3 — Essai terrain, nettoyage, documentation
- APK release → JP : tour complet calé sur la Lune (ou l'ombre) et refermé, secteur partiel,
  retour Android ; ajuster les seuils (rotation trop rapide, ε) d'après ses retours.
- Retirer « Essai des capteurs » (`SensorTestScreen.tsx`, `sensors.ts` absorbé, vue `sensors`,
  entrée de Réglages, styles `.m-sensor-*` non repris). Garder la permission CAMERA.
- README (section téléphone : relever l'horizon au viseur), `docs/manuel-utilisation.md`
  (section téléphone, sites : « Relever l'horizon au viseur »), PDF.
- Après accord : commit `feat`, push `origin main`, `npm run build` après le bump ; tableau v2
  de `docs/superpowers/plans/2026-12-17-android-avancement.md` à « clos ».

**Fait le 19/12** : essais viseur-3 à viseur-8 ; ajouts demandés par JP pendant les essais :
astres depuis le GPS du téléphone, nouveau site sans coordonnées ni horizon (téléphone et PC),
tolérance 3°, appui long sur le graphique, caméra en 1920 × 1080, fermeture sur le point de
départ ; captures provisoires (📷) ajoutées pour les essais puis retirées.

## Vérifications finales
`uv run --extra dev pytest -q`, `ruff check src tests`, `mypy src` ; PC `tsc --noEmit` + vitest ;
mobile `tsc` + vitest ; test croisé `tests/mobile_cross`.
