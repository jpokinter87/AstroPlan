# Import d'horizon .csv / .xlsx — plan

1. Tests domaine (`tests/domain/test_horizon.py`) : tableau en lignes, en colonnes avec
   en-tête, ordre inversé par libellé, CSV `;` + virgule décimale, XLSX (fichier généré en test),
   erreurs → échouent.
2. `domain/horizon.py` : `parse_horizon_table`, `parse_horizon_csv`, `parse_horizon_xlsx`,
   `parse_horizon_file(filename, data)` ; validation partagée avec `parse_hrz` → tests verts.
3. Route `parse-horizon` + test API ; suppression de `parse-hrz`.
4. Frontend : `api.parseHorizonFile`, bouton et `accept` → `npm run build`, tests front.
5. README + manuel (md + PDF), ruff, mypy, pytest complet, capture de la page Sites.
