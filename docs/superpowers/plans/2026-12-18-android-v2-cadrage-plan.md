# Cadrage et mosaïque sur le téléphone — plan de réalisation

Spec : `docs/superpowers/specs/2026-12-18-android-v2-cadrage-design.md`.
Méthode : un lot à la fois, tests d'abord pour la logique pure, capture de l'UI à la fin de
chaque lot, APK testé sur le téléphone, push après accord de JP (regrouper : pas de push d'un
changement invisible seul).

## Lot C1 — Géométrie partagée et aperçu en lecture seule
- `frontend/src/utils/framing.ts` (+ `framing.test.ts`) : `skyFieldDeg(target, framing, optics)`,
  `skyPreviewPath(target, fieldDeg)` (taille 768, arrondis du PC), `framingLayout(framing,
  optics, fieldDeg, size, showMosaic)` (taille/pas des panneaux, lignes/colonnes affichées,
  ellipse de l'objet). `MosaicPreview` du PC les utilise (comportement identique).
- `mobile/src/pages/targets/FramingViewer.tsx` : plein écran, image via `useApiImage`, SVG
  (cadre, panneaux P1…Pn, ellipse, boussole, champ), badges, bascule Mosaïque / Champ natif,
  gestes `photoGestures`, repli hors ligne, note, tableau repliable des coordonnées.
  Champ de l'image calculé à l'ouverture et figé.
- `TargetScreen` : bouton « Cadrage » (prop `onFraming(detail)`) ; `App` affiche le viewer.
- Vérifier : vitest PC + mobile, `tsc` ; capture mobile (M31 mosaïque, cible en 1×1, repli).

## Lot C2 — Orientation réglable et mémorisée
- `FramingViewer` : Auto / Paysage / Portrait + curseur ASIAIR (si `allow_camera_rotation`),
  `previewFraming` avec garde de réponse dépassée, `saveOrientation` / `clearOrientation`
  différé (400 ms) et envoyé à la fermeture ; sinon « Cadrage fixe ».
- Retour : si l'angle a changé, recharger la fiche et relancer le calcul de *Ce soir*
  (compteur dans les dépendances, comme `runNonce` du PC) ; plan figé de session non touché.
- Logique pure testée si elle sort du composant (Paysage/Portrait selon l'optique).
- Vérifier : vitest ; capture (curseur, angle ASIAIR) ; test : angle conservé après réouverture.

## Lot C3 — Préchargement des images du programme
- `mobile/src/pages/tonight/prefetch.ts` (+ test) : `planSkyPaths(slots, optics)` via
  `skyFieldDeg` + `skyPreviewPath` (mêmes chemins que l'aperçu, sans doublon) ;
  `prefetchSkyImages(paths)` : `createLimiter(2)`, mémoire des chemins déjà demandés,
  échecs ignorés, blob libéré aussitôt.
- `TonightPage` (ou `App`) : appel après chaque programme affiché (calculé ou session rouverte).
- Test : le chemin préchargé est identique à celui que demande l'aperçu pour la même cible.
- Vérifier : vitest ; test manuel dans le navigateur (requêtes visibles, puis hors ligne).

## Lot C4 — Documentation, APK, annonce
- README (section téléphone : retirer « aperçu du ciel et mosaïque » de « Pas encore sur le
  téléphone »), `docs/manuel-utilisation.md` (section téléphone : « Vérifier le cadrage »), PDF.
- APK release signée, test par JP sur le téléphone (critères de succès, dont mode avion).
- Après accord : commit `feat`, push `origin main`, `npm run build` après le bump ; message
  WhatsApp pour Serge (skill message-user).
- Mettre à jour le tableau v2 de `docs/superpowers/plans/2026-12-17-android-avancement.md`.

## Vérifications finales
`uv run --extra dev pytest -q`, `ruff check src tests`, `mypy src` ; PC `tsc --noEmit` + vitest ;
mobile `tsc` + vitest ; test croisé `tests/mobile_cross`.
