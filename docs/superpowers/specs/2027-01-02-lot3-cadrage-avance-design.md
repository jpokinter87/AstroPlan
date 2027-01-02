# Lot 3 — Cadrage avancé (voisins dans le champ, décentrage & comparateur de rigs) — design

## Besoin

Aider l'astrophotographe à composer ses cadrages grand champ et choisir le bon setup :
1. Repérer automatiquement les **objets du catalogue voisins dans le champ** (ex. M81 + M82, Flamme + Tête de Cheval, M42 + Running Man, NGC 7000 + Pélican).
2. **Décentrer librement le cadre** (offset AD/Déc J2000) pour composer un duo ou éviter une étoile brillante, **mémoriser ce centre** par couple rig + cible (y compris pour les smartscopes sans rotateur), et reprendre ces coordonnées réelles dans le plan et les exports CSV/PDF.
3. Comparer en un coup d'œil tous les **rigs configurés** pour une même cible dans la fiche Catalogue (« Quel rig choisir ? »).

## Décisions retenues

### 1. Détection des objets voisins (`optics.py` + `GET /api/catalog/{target_id}/nearby`)
- Projection gnomonique inverse sur le plan tangent centré sur la cible (`xi_deg` Est `+RA`, `eta_deg` Nord `+Dec`), exacte y compris près du pôle céleste.
- Retourne jusqu'à 12 voisins dans `radius_deg` (curatés en priorité puis OpenNGC, triés par séparation angulaire), avec `separation_arcmin`, `xi_deg`, `eta_deg`, et le point milieu sphérique `(mid_ra_deg, mid_dec_deg)` pour centrer un duo en un clic.
- Dans `MosaicPreview.tsx` : affichage des marqueurs + étiquettes sur l'aperçu DSS2 et liste compacte sous l'aperçu avec badge « Dans le champ » et bouton **« Centrer duo »**.

### 2. Décentrage libre mémorisé (`framing_centers` + `optics.py` + `MosaicPreview.tsx`)
- Nouvelle table SQLite `framing_centers(rig_id, target_id, center_ra_deg, center_dec_deg, updated_at)` (clé primaire `(rig_id, target_id)`, `ON DELETE CASCADE` sur `rigs`) : indépendant de `allow_camera_rotation`, donc utilisable sur tous les rigs (smartscopes inclus).
- `FramingAnalysis` gagne `center_ra_deg: float | None = None` et `center_dec_deg: float | None = None` (None = centré sur la cible). Lorsque renseignés, `_build_mosaic_panels` calcule chaque panneau (y compris `P1` en 1×1) autour de ce centre.
- Routes REST : `GET / PUT / DELETE /api/rigs/{rig_id}/framing-center/{target_id}`.
- Repris automatiquement dans `/api/catalog/tonight`, `/api/catalog/{id}/detail`, `/api/planner/plan`, `/api/planner/evaluate`, ainsi que dans les exports **CSV** et **PDF** (« Centre cadrage J2000 »).
- Dans `MosaicPreview.tsx` : bouton **« ✥ Décentrer »** (glisser le cadre sur l'aperçu DSS2 avec mise à jour temps réel et sauvegarde automatique), bouton **« Recentrer »** si décentré, affichage permanent des coordonnées J2000 du centre réel lorsqu'il diffère de la cible + bouton **« Copier AD/Déc »**.

### 3. Tableau comparatif « Quel rig choisir ? » (`GET /api/catalog/{target_id}/rig-comparison`)
- Calcule pour tous les rigs configurés (sur la visibilité unique déjà calculée pour la cible) : FOV, statut de cadrage / mosaïque, taille en pixels, temps de pose conseillé, part réalisable cette nuit, stratégie de filtre (et compatibilité avec les filtres possédés), et marque le meilleur rig avec `recommended: true`.
- Dans `CatalogPage.tsx` : affiché uniquement lorsque l'utilisateur possède ≥ 2 rigs, avec bouton **« Activer »** en un clic sur chaque ligne.

## Hors périmètre

- Échange des centres décentrés dans `astroplan-config.json` (format v1 préservé pour la compatibilité Android actuelle).
- Portage Android (lot ultérieur).
