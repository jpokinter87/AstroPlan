# Miniatures des objets — plan

1. Tests : `build_wikimedia_thumb_url`, `fetch_thumbnail` (téléchargement + cache, original
   déjà petit, absence de photo), route `/thumbnail` (404, repli relevé, 204 hors ligne).
2. `TargetImageService.fetch_thumbnail` + route `/api/catalog/{id}/thumbnail`.
3. Composant `TargetThumbnail` (lazy, case neutre en erreur, clic → Photo HD) ; intégration
   dans `CatalogPage` (56 px) et `PlannerPage` (96 px).
4. Vérification : pytest, vitest, ruff, mypy, build ; essai réel sur M31, Melotte 15, NGC 3718
   (a révélé les paramètres `utm_` des URL Commons) ; captures.
5. README (fonctionnalité + confidentialité), manuel et PDF.
