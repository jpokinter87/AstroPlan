# Cadres des rigs sur la Photo HD — plan

Spec : `docs/superpowers/specs/2026-12-16-cadres-rigs-photo-hd-design.md`

Fichiers : `frontend/src/components/TargetImageModal.tsx` (+ `.test.ts`),
`frontend/src/styles/theme.css`, `README.md`, `docs/manuel-utilisation.md` (+ PDF).
Aucun changement backend (API existantes : `listRigs`, `getOrientation`, `previewFraming`).

1. Fonctions pures testées (vitest) : `rigFrameColor(i)`, `overlayFovDeg(recommandé, cadres)`,
   `frameLegend(nom, framing)`, lecture/écriture de la sélection mémorisée
   → vérifier : tests rouges puis verts.
2. Visionneuse : liste déroulante à cases (rigs), chargement des cadres (orientation mémorisée
   puis `previewFraming`), scène carrée img + SVG sous la même transformation zoom/pan,
   champ du relevé élargi, grisage + bascule depuis Wikimedia
   → vérifier : `npx vitest run`, `npm run build`, capture sur le serveur 8799 (M31 avec
   Seestar + un rig perso).
3. README + manuel + PDF ; commit `feat(photo-hd)`, build, PDF de la nouvelle version, push.
