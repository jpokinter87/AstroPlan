# Catalogue étendu : chercher et épingler un objet hors sélection — design

## Besoin

Un utilisateur cherche LDN 1221 (nébuleuse obscure de 4,8′ en Céphée) et ne la trouve pas :
le catalogue d'AstroPlan est une **sélection** (curaté FR + OpenNGC + quotas par famille
Stellarium : LDN ≥ 18′, 80 maximum, etc.). Le cas va se reproduire pour d'autres petits objets.

Objectif : tout objet des catalogues de **nébuleuses et d'amas** de Stellarium doit pouvoir être
**trouvé par la recherche**, ouvert en fiche, **épinglé** et planifié, sans pour autant encombrer
les suggestions automatiques.

## Décisions

- **Périmètre** (choix utilisateur du 2026-12-06) : catalogues de nébuleuses, amas et objets
  particuliers de Stellarium — B, Sh2, VdB, RCW, LDN, LBN, Cr, Mel, Ced, Arp, HCG, PK, PN G,
  SNR G, VdBH, DWB, Tr, St, Ru, VdB-Ha. Exclus : les galaxies PGC/UGC (des dizaines de milliers,
  gain faible) et tout objet portant un numéro M/NGC/IC (déjà couverts par OpenNGC).
- **Données embarquées, hors ligne** : `src/astroplan/catalog/data/stellarium_extended.json.gz`,
  généré par `scripts/extended_catalog.py` depuis `catalog.txt` de Stellarium (même source que
  `scripts/stellarium_catalog.py`, dont il réutilise le parseur de types et les URL). Les objets
  déjà présents dans le catalogue (même alias, zéros de tête ignorés) sont écartés. Constellation
  IAU calculée hors ligne (Astropy), description générée, difficulté « difficile ».
- **Modèle** : `Target.extended: bool = False`, `True` pour ces objets.
- **Dépôt** (`CatalogRepository`) :
  - `get()` retrouve aussi un objet étendu (le catalogue principal reste prioritaire) ;
  - `search()` inclut les objets étendus **seulement si une requête texte est saisie** et que
    `curated_only` est faux, après les résultats du catalogue principal ;
  - `list_all()` / `list_curated()` les excluent : ni suggestions, ni plan automatique, ni calcul
    des saisons.
- **Épinglage / planification** : aucun changement — le planificateur résout les cibles épinglées
  par `catalog.get()`.
- **UI** (page Catalogue) : badge « Hors sélection » sur la ligne et la fiche, avec infobulle
  expliquant qu'il n'est jamais proposé automatiquement et qu'il faut l'épingler.

## Hors périmètre

Recherche en ligne (SIMBAD…), saisie de coordonnées libres dans l'UI, galaxies PGC/UGC.
