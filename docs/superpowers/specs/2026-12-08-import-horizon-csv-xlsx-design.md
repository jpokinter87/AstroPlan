# Import d'horizon depuis un tableur (.csv, .xlsx) — design

## Besoin

Un relevé d'horizon fait à la main (`horizon_Ubik.xlsx`) est saisi dans un tableur : une ligne
« Azimut » et une ligne « Hauteur », 46 points, cellules vides autour. AstroPlan n'importe que
le `.hrz` (deux colonnes numériques). Objectif : importer ces relevés tels quels, et aussi
des `.csv`.

## Décisions

- **Formats** : `.hrz` / `.txt` (parseur existant, inchangé), `.csv`, `.xlsx` (première feuille
  active, valeurs calculées des formules). Pas de `.xls` ni `.ods`.
- **Disposition détectée** : paires en colonnes (une ligne par point) ou en lignes (une série
  par ligne, comme le fichier d'exemple). Cellules et lignes vides ignorées ; libellés
  facultatifs. Si la première série est libellée « hauteur / altitude / élévation », l'ordre
  est inversé.
- **CSV** : séparateur `;`, tabulation ou `,` ; virgule décimale acceptée (`12,5;20`).
- **Validation** : mêmes bornes que le `.hrz` (azimut 0–360, hauteur −10–90, négatif ramené à 0).
- **API** : `POST /api/sites/parse-horizon` `{filename, content_base64}` remplace
  `POST /api/sites/parse-hrz` ; dispatch par extension.
- **Dépendance** : `openpyxl` (le bouton `↻ MAJ` lance `uv sync`).
- **UI** (Sites) : bouton « Importer horizon », `accept=".hrz,.txt,.csv,.xlsx"`.

## Hors périmètre

Choix de la feuille, export CSV/XLSX.
