# Gabarit du rapport d'audit

Copier ce gabarit tel quel. Ne pas supprimer de section : écrire « Néant » si vide.

````markdown
# Audit de code — <Projet>

| Champ | Valeur |
|---|---|
| Auteur du code | <IA A / humain> |
| Auditeur | <IA B, modèle exact> |
| Date | AAAA-MM-JJ |
| Dépôt / SHA audité | <chemin ou URL> @ `<sha court>` |
| Périmètre | <inclus> — Exclus : <exclus> |
| Round | 1 (audit initial) |

## 1. Synthèse exécutive
<5 à 10 lignes : verdict global, les 3 problèmes les plus graves, recommandation
(ex. « utilisable, mais les scores lunaires sont faux : corriger C1 avant tout usage »).>

| Gravité | Nombre | Dont CONFIRMÉ |
|---|---|---|
| Critique | n | n |
| Majeur | n | n |
| Mineur | n | n |
| Info | n | — |

## 2. Méthode et contrôles automatiques
- Outils lancés et résultats bruts (tests, lint, format, typage, build, audit deps, couverture).
- Fichiers lus (renvoi annexe A), scripts de preuve (renvoi annexe B).
- Limites de l'audit (ce qui n'a pas pu être vérifié et pourquoi).

## 3. Points forts
- <constats positifs vérifiés>

## 4. Constats

### C1 — <titre court> · Critique · CONFIRMÉ
- **Localisation** : `chemin/fichier.py:123-130`
- **Constat** : <ce qui est faux, en une ou deux phrases>
- **Preuve / scénario** : <entrée → observé vs attendu ; commande et sortie citées>
- **Impact** : <conséquence concrète pour l'utilisateur>
- **Correctif recommandé** : <changement minimal>
- **Test de non-régression** : <test à ajouter, qui échoue avant et passe après>

### M1 — …
### m1 — …
### I1 — …

## 5. Conformité à la spécification
| Exigence (source) | Statut | Commentaire |
|---|---|---|

## 6. Plan de remédiation priorisé
1. <ID> — <action> — effort estimé (S/M/L)

## 7. Droit de réponse de l'auteur (à remplir par l'IA A)
| ID | Réponse (ACCEPTÉ / CONTESTÉ / PRÉCISÉ) | Argument ou preuve | Commit du correctif |
|---|---|---|---|
| C1 | | | |

## 8. Contre-vérification (à remplir par l'auditeur, round 2)
| ID | Verdict (CLOS / ROUVERT / MAINTENU) | Vérification effectuée |
|---|---|---|

## Annexes
### A. Fichiers lus
### B. Scripts de preuve et sorties
### C. Pistes écartées
````
