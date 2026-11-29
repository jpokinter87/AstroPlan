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
