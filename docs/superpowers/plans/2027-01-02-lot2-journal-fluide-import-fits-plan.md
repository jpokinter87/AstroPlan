# Lot 2 — Journal fluide & import FITS — plan

Spec : `docs/superpowers/specs/2027-01-02-lot2-journal-fluide-import-fits-design.md`.

1. **Backend — Service d'analyse d'en-têtes FITS (TDD)** :
   - `src/astroplan/services/fits_import.py` : parsing `astropy.io.fits.Header`, filtrage dark/flat/bias, résolution cible (`OBJECT` + nom de fichier + catalogue), date astronomique midi→midi, gestion `STACKCNT`/`NCOMBINE`, mapping filtres (`FilterCode`), correspondance rig, regroupement en `FitsSessionCandidate`.
   - `tests/services/test_fits_import.py` : brutes multiples, passage minuit, masters empilés Seestar/Siril, calibration ignorée, filtres variés, correspondance rig, fichiers invalides.

2. **Backend — Route API `POST /api/journal/parse-fits`** :
   - Exposer la route dans `src/astroplan/api/routes/journal.py`.
   - Test d'intégration dans `tests/api/test_api.py`.

3. **Frontend — Extracteur d'en-têtes FITS & types TS (TDD)** :
   - `frontend/src/utils/fitsHeader.ts` (+ `.test.ts`) : extraction pure de l'en-tête ASCII jusqu'à la carte `END`, lecture asynchrone via `File.slice`.
   - Types (`frontend/src/types/astro.ts`) et méthode `api.parseFitsHeaders` (`frontend/src/api/client.ts`).

4. **Frontend — Journal fluide, pont Planifier → Journal & modale FITS** :
   - `frontend/src/App.tsx` : état `pendingJournalDrafts` et passage à `PlannerPage` / `JournalPage`.
   - `frontend/src/pages/PlannerPage.tsx` : boutons « Logger » (sur chaque carte cible) et « Consigner » (sur chaque session sauvegardée).
   - `frontend/src/pages/JournalPage.tsx` : autocomplétion catalogue, pré-remplissage / enchaînement multi-cibles depuis `Planifier`, modale « Importer FITS… » (fichiers, dossier, glisser-déposer, aperçu éditable et enregistrement en lot).

5. **Vérifications & Documentation** :
   - `ruff format`, `ruff check`, `mypy src`, `pytest` (y compris reconstruction roue Pyodide + test croisé), `npm test`, `npm run build`.
   - Mise à jour de `README.md`, `docs/manuel-utilisation.md`, régénération `docs/manuel-utilisation.pdf`, commit & push sur `origin main`.
