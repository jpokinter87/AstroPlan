# Données et ressources tierces embarquées

AstroPlan redistribue les données et ressources suivantes, chacune sous sa propre licence.
Les services en ligne consultés à l'usage (météo, relevés du ciel, photos, carte) sont crédités
dans la section « Crédits données astronomiques » du `README.md`.

## Catalogue OpenNGC — CC-BY-SA-4.0

- **Source** : [OpenNGC](https://github.com/mattiaverga/OpenNGC), © Mattia Verga et contributeurs,
  fichiers `NGC.csv` et `addendum.csv`.
- **Licence** : [Creative Commons Attribution-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/).
- **Fichiers dérivés** (générés par `scripts/build_catalog.py`) :
  `src/astroplan/catalog/data/openngc_compact.json.gz` et `src/astroplan/catalog/data/curated_fr.json`.
  Conformément à la clause de partage à l'identique, ces fichiers de données dérivés sont
  redistribués sous la même licence CC-BY-SA-4.0.

## Catalogue des objets du ciel profond de Stellarium

- **Source** : [Stellarium](https://github.com/Stellarium/stellarium), fichiers
  `nebulae/default/catalog.txt` et `names.dat`.
- **Licence** : celle du dépôt Stellarium (voir son fichier `COPYING`).
- **Fichier dérivé** (généré par `scripts/extended_catalog.py`) :
  `src/astroplan/catalog/data/stellarium_extended.json.gz`.

## Polices DejaVu Sans

- **Fichiers** : `src/astroplan/assets/fonts/DejaVuSans.ttf`, `DejaVuSans-Bold.ttf` (export PDF).
- **Licence** : licence Bitstream Vera, changements DejaVu dans le domaine public ; texte complet dans
  `src/astroplan/assets/fonts/LICENSE-DejaVu.txt`.

## Dépendances logicielles

Les bibliothèques installées par `uv` (PyPI) et `npm`, ainsi que Pyodide et ses paquets embarqués
dans l'application Android, restent sous leurs licences respectives, indiquées dans leurs métadonnées.
