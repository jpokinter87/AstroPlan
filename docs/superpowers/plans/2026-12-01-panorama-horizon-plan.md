# Plan d'implémentation — Horizon depuis panorama 360°

Spec de référence : `docs/superpowers/specs/2026-12-01-panorama-horizon-design.md`

## Fichiers impactés

1. **`frontend/src/utils/panoramaHorizon.ts`** *(nouveau, fonctions pures testables sans DOM)* :
   - `parseGpanoXmp(bytes: Uint8Array): GpanoMetadata | null`
   - `detectProjectionMode(width, height, xmp)` (`"equirectangular"` | `"cylindrical"`)
   - `computeVerticalCalibration(...)` & `yFracToAltitudeDeg(...)` / `altitudeDegToYFrac(...)`
   - `azimuthForColumn(xFrac, northXFrac)` & `computeNorthXFracFromLandmark(clickXFrac, landmarkAzDeg)`
   - `detectSkyHorizon(rgba, width, height, options)` → tableau de `yFrac` (longueur `width`)
   - `buildHorizonPointsFromProfile(yFracs, options)` → `HorizonPoint[]` avec marge de sécurité et simplification Ramer–Douglas–Peucker
2. **`frontend/src/utils/panoramaHorizon.test.ts`** *(nouveau)* :
   - Tests unitaires Vitest couvrant XMP `GPano`, projection sphérique vs cylindrique, calibration azimut (Nord + repères S/E/O), calibration verticale (préréglage + 1 point de hauteur connue), détection ciel bleu / ciel couvert / mur clair sur image synthétique RGBA, marge de sécurité et simplification Douglas-Peucker.
3. **`frontend/src/components/PanoramaHorizonModal.tsx`** *(nouveau)* :
   - Modale d'assistant complet : import drag-and-drop / sélecteur de fichier, mini-guide terrain dépliable, canevas interactif avec grille azimut (`N / NE / E / SE / S / SO / O / NO`) et altitude (`0° / 30° / 60°`), modes d'interaction clairs (**Retoucher la courbe**, **Placer un repère cardinal**, **Déplacer l'horizon 0°**, **Point de hauteur connue**), curseurs sensibilité / marge / finesse, aperçu du nombre de points générés, bouton « Appliquer cet horizon ».
4. **`frontend/src/pages/SitesPage.tsx`** :
   - Ajout du bouton **« Importer depuis photo 360° »** à côté de **« Importer .hrz »** dans le bloc *Masque d'occultation horizon*.
5. **`frontend/src/styles/theme.css`** :
   - Styles sobres et cohérents avec les 3 thèmes pour `.pano-modal-box`, `.pano-canvas-wrap`, `.pano-guide`.
6. **Documentation** :
   - `README.md`, `docs/manuel-utilisation.md`, régénération `docs/manuel-utilisation.pdf`.

## Critères de vérification

- `cd frontend && npm test` (tous les nouveaux tests `panoramaHorizon.test.ts` passent).
- `cd frontend && npm run build` (TypeScript strict + Vite build sans erreur).
- `uv run --extra dev ruff format --check src tests scripts && uv run --extra dev ruff check src tests scripts && uv run --extra dev mypy src && uv run --extra dev pytest`.
- Régénération `docs/manuel-utilisation.pdf` après bump de version (`v0.25.0`), rebuild `frontend/dist`, commit et `git push origin main`.
