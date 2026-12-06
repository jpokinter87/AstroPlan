# Catalogue étendu — plan

Spec : `docs/superpowers/specs/2026-12-06-catalogue-etendu-design.md`.

1. **Modèle** : `Target.extended: bool = False` (`domain/models.py`) ; type TS `extended?: boolean`.
2. **Dépôt** (TDD, `tests/catalog/`) : un objet étendu est trouvé par `get()` et par `search("LDN 1221")`,
   absent de `search("")`, de `search(..., curated_only=True)` et de `list_all()` ; un objet du
   catalogue principal reste prioritaire à alias égal. → `pytest tests/catalog`.
3. **Script** `scripts/extended_catalog.py` : télécharge `catalog.txt`, filtre le périmètre, écarte
   les doublons du catalogue embarqué, calcule les constellations, écrit le `.json.gz`.
   → vérifier : LDN1221 présent, taille du fichier, aucun doublon avec le catalogue.
4. **API** : `GET /api/catalog/search?q=LDN 1221` et `/catalog/tonight?q=LDN1221` renvoient l'objet ;
   `/plan` accepte `pinned_target_ids=["LDN1221"]`. → test API.
5. **UI** : badge « Hors sélection » (liste + fiche). → capture d'écran avec LDN 1221 épinglée.
6. **Docs** : README + manuel (+ PDF), commit `feat(catalogue)`, push.
