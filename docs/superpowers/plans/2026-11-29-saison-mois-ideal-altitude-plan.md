# Plan — Mois idéal par critère d'altitude (arbitrage audit croisé m2)

**Statut** : fait (tolérance `ALTITUDE_TIE_TOLERANCE_DEG = 1.0°` retenue pour absorber le bruit de phase du pas de 20 min au transit, qui faisait passer octobre devant décembre pour Orion M42 à 0,01° près). **Décision** : arbitrage humain du 2026-11-29 sur le constat m2 (point 2) de
`docs/audits/2026-11-29-audit-astroplan-claude-par-gemini.md`. **Spec** : §4.4 amendée de
`docs/superpowers/specs/2026-11-29-pistes-tonightplan-design.md`.

## Règle cible

- Mois favorables : **inchangés** (minutes visibles ≥ max(120, 25 % de la nuit noire du mois)).
- Mois idéal : parmi les mois favorables, celui où l'altitude maximale atteinte pendant la nuit
  noire (au-dessus de l'horizon du site et de l'altitude minimale utile) est la plus haute ;
  à égalité, le plus de minutes visibles. `None` si aucun mois favorable (inchangé).

## Fichiers impactés

- `src/astroplan/domain/season.py` : clé de tri de `best_month` dans `compute_season`
  (`(max_alt, minutes)` au lieu de `(minutes, max_alt)`). `max_alt` est déjà calculé par
  `_month_visibility` (échantillons au pas de 20 min).
- `tests/domain/test_season.py` : tests ci-dessous.
- Aucun changement d'API ni d'interface (`best_month` garde son type et son sens affiché).

## Étapes

1. Test qui échoue : NGC 6543 depuis Lyon (45,76° N, 2026) → `best_month` ∈ {6, 7, 8}
   (aujourd'hui 12). → vérifier : le test échoue sur le code actuel.
2. Inverser la clé de tri. → vérifier : le test passe.
3. Non-régression : `test_season_by_target_at_45_north` (Orion → décembre ou janvier) doit
   rester vert ; contrôler la distribution des `best_month` sur les 1 285 cibles curées
   (script de Gemini, section m2) et la consigner dans le rapport d'audit.
4. Performance : `test_performance_curated_catalog_under_three_seconds` reste vert.
5. Contrôles complets (ruff, mypy, pytest, vitest, build), puis commit
   `fix(season): m2 mois idéal par altitude maximale (arbitrage)` et mise à jour de la section 7
   du rapport et de `audit-state-claude-par-gemini.json` (statut `corrige`).

## Risques

- Pas d'échantillonnage fin : deux mois voisins peuvent avoir une altitude maximale quasi égale
  (cible qui transite en pleine nuit plusieurs mois de suite). Le départage par les minutes reste
  cohérent ; pas de seuil de tolérance ajouté sauf si les résultats le justifient.
- Le cache mémoire `season_cache` est recalculé au redémarrage : rien à invalider.
