# Simplification des horizons — plan

Spec : `docs/superpowers/specs/2026-12-19-simplification-horizon-design.md`.

1. `frontend/src/utils/horizonSimplify.ts` + tests (médiane, `simplifyHorizon`)
   → vérifier : `cd frontend && ./node_modules/.bin/vitest run src/utils/horizonSimplify.test.ts`.
2. Viseur : `finishSweep` filtré + tolérance 1,5° ; test « zigzag effacé »
   → vérifier : vitest mobile.
3. Bouton téléphone (`SiteEditor.tsx`) et PC (`SitesPage.tsx`)
   → vérifier : tsc des deux côtés, captures Playwright (PC 8799, mobile `vite preview` 8798).
4. Manuel (`docs/manuel-utilisation.md`) + README si concerné, PDF régénéré.
5. Commit `feat`, après accord de JP : push, build frontend, APK release.

Risque : la médiane baisse un sommet étroit (≤ 3°) ; accepté dans la spec.
