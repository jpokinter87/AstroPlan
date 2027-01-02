# Lot 4 — Vue « Ciel entier » (carte polaire Zénith–Horizon 360°) — plan

Spec : `docs/superpowers/specs/2027-01-02-lot4-vue-ciel-entier-design.md`.

1. **Backend — Azimuts lunaires (TDD)** :
   - `src/astroplan/domain/models.py` : ajouter `sample_azimuths_deg: list[float] = Field(default_factory=list)` sur `MoonSummary`.
   - `src/astroplan/domain/astronomy.py` : renseigner `sample_azimuths_deg` dans `compute_moon_ephemeris`.
   - `tests/domain/test_astronomy.py` : vérifier longueur et plage `[0, 360[` des azimuts lunaires.

2. **Frontend — Projection polaire & helpers purs (TDD)** :
   - `frontend/src/types/astro.ts` : `sample_azimuths_deg?: number[]` sur `MoonSummary`.
   - `frontend/src/utils/allSky.ts` (+ `.test.ts`) : `polarPoint`, `interpolateAltAz` (wrap 360°), `buildHorizonMaskPath`, découpage des tronçons de trajectoire dans/hors créneau.

3. **Frontend — Composant `AllSkyChart.tsx` & styles** :
   - `frontend/src/components/AllSkyChart.tsx` : SVG polaire Zénith–Horizon 360°, curseur horaire, animation ▶/⏸, bouton Maintenant, panneau récapitulatif instantané.
   - `frontend/src/styles/theme.css` : mise en page responsive carte polaire + panneau de lecture.

4. **Frontend — Intégration dans `PlannerPage.tsx` et `CatalogPage.tsx`** :
   - Sélecteur `Courbe d'altitude` / `Ciel entier 360°` / `Les deux` (mémorisé) dans `PlannerPage`.
   - Bascule `Courbe` / `Ciel 360°` dans la carte trajectoire de `CatalogPage`.

5. **Vérifications & Documentation** :
   - `ruff format`, `ruff check`, `mypy src`, reconstruction roue Pyodide + `pytest`, `npm test`, `npm run build`.
   - `README.md`, `docs/manuel-utilisation.md`, régénération `docs/manuel-utilisation.pdf`, commit & push sur `origin main`.
