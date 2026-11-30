# Conventions du dépôt AstroPlan

## Versioning sémantique automatique

- **Source unique de vérité** : `version` dans `pyproject.toml` (synchronisé automatiquement avec `frontend/package.json` et `CHANGELOG.md`).
- **Activer le hook Git local** (une fois après un `git clone`) :
  ```bash
  git config core.hooksPath .githooks
  ```
- **Conventional Commits** sur `main` :
  - `feat!:` ou `BREAKING CHANGE:` → incrément **MAJOR** (`X+1.0.0`)
  - `feat:` / `feat(scope):` → incrément **MINOR** (`x.Y+1.0`)
  - `fix:`, `perf:`, `refactor:` → incrément **PATCH** (`x.y.Z+1`)
  - `docs:`, `chore:`, `test:`, `ci:` → pas de bump automatique
- Le hook `.githooks/post-commit` crée automatiquement le commit `chore(release): vX.Y.Z` (sans tag local : le tag `vX.Y.Z` est créé par la CI au push).
- Désactivation ponctuelle : `ASTROPLAN_SKIP_BUMP=1 git commit ...`.
- Bump manuel : `uv run python scripts/bump_version.py --level patch|minor|major --summary "..."`.
- Sur GitHub, `.github/workflows/release.yml` crée automatiquement le tag et la **GitHub Release** dès qu'une nouvelle version est poussée sur `main`, et le bouton **`↻ MAJ`** d'AstroPlan propose aussitôt la mise à jour aux utilisateurs locaux.
- **Publication systématique après accord** : dès que des changements validés par l'utilisateur sont finalisés et vérifiés, toujours **committer et pousser sur `origin main`** (`git push origin main`) afin que les mises à jour et releases GitHub soient immédiatement disponibles. Si le commit déclenche un bump de version, relancer `cd frontend && npm run build` pour que le bundle local embarque la nouvelle version.

## Documentation et manuel d'utilisation PDF

- Dès qu'une modification majeure intervient dans `README.md` (nouvelle fonctionnalité, changement d'installation, lanceurs, confidentialité ou comportement utilisateur), **mettre à jour systématiquement** :
  1. `docs/manuel-utilisation.md` (en cohérence avec la section concernée du `README.md`) ;
  2. `docs/manuel-utilisation.pdf` en exécutant :
     ```bash
     uv run --with fpdf2 python scripts/manuel_pdf.py
     ```
- Committer `docs/manuel-utilisation.md` et `docs/manuel-utilisation.pdf` avec (ou immédiatement après) la mise à jour du `README.md` afin que le PDF distribué reste toujours synchronisé.
