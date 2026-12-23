# Instructions pour les agents IA (AstroPlan)

Ce fichier s'adresse à tout agent IA travaillant sur ce dépôt (Codex, Gemini, Claude…).
Les conventions détaillées du dépôt sont dans `CLAUDE.md` : elles s'appliquent à tous les agents.

## Conventions essentielles
- Python ≥ 3.12, commandes via `uv run --extra dev …` (pytest, ruff, mypy).
- Avant d'annoncer « terminé » : `ruff format`, `ruff check`, `mypy src`, `pytest` ;
  frontend : `npm run build` et `npm test` dans `frontend/`.
- Conventional Commits sur `main` : `feat:` → MINOR, `fix:`/`perf:`/`refactor:` → PATCH,
  `docs:`/`chore:`/`test:`/`ci:` → pas de bump. Le hook `.githooks/post-commit` crée le commit
  de release ; activer avec `git config core.hooksPath .githooks`.
- **Synchronisation manuel PDF** : toute modification majeure de `README.md` (nouvelle
  fonctionnalité, installation, lanceurs, confidentialité…) impose de mettre à jour
  `docs/manuel-utilisation.md` et de régénérer `docs/manuel-utilisation.pdf` via
  `uv run --with fpdf2 python scripts/manuel_pdf.py`.
- **Commit et push sur GitHub** : toujours committer **et pousser** (`git push origin main`)
  dès que des changements sont apportés après l'accord de l'utilisateur (reconstruire
  `frontend/dist` après le bump de version si le frontend a été modifié, afin que la release
  GitHub et le bouton **MAJ** restent immédiatement disponibles).

## Audits croisés entre IA
Le code de ce dépôt fait l'objet d'audits croisés : une IA audite le code écrit par une autre,
l'auteure répond, l'auditrice contre-vérifie.

- **Méthode** : suivre `.claude/skills/audit-croise/SKILL.md` et ses annexes
  (`references/checklist.md`, `references/rapport-template.md`, `references/protocole-croise.md`).
  Ce skill est indépendant du modèle : lis-le et applique-le même si ton environnement ne
  gère pas les « skills ».
- **Rapports et état** : `docs/audits/` (rapport Markdown, scripts de preuve,
  `audit-state.json`).
- **Si tu dois répondre à un rapport** : remplis uniquement la section « Droit de réponse »
  (ACCEPTÉ / CONTESTÉ avec preuve exécutable / PRÉCISÉ), corrige avec un test qui échoue avant
  et passe après, un commit par constat (`fix(<zone>): <ID> …`), mets à jour `audit-state.json`.
  Ne modifie ni ne supprime jamais les constats de l'auditeur.
- **Si tu dois auditer** : lecture seule du code, preuve pour chaque constat, identifiants
  stables (`C1`, `M1`, `m1`, `I1`).

L'état de chaque audit (round, constats non clos) se lit dans `docs/audits/audit-state*.json` :
c'est la seule source à jour, ne pas le recopier ici.
