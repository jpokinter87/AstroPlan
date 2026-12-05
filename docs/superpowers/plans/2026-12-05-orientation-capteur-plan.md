# Orientation du capteur par cible — plan

Spec : `docs/superpowers/specs/2026-12-05-orientation-capteur-design.md`

1. Tests (échouent d'abord) : dépôt (set/get/clear/cascade), domaine (`plan_night` respecte
   `camera_pa_by_target`), API (GET/PUT/DELETE, 400 rig fixe, detail/plan reprennent l'angle).
   → vérifier : `uv run --extra dev pytest` rouge sur les nouveaux tests.
2. Backend : table + méthodes `RigRepository` ; `PlanRequest.camera_pa_by_target` ; routes rigs,
   catalog, planner. → vérifier : tests verts, `ruff check`, `ruff format`.
3. Frontend : client API, `MosaicPreview` (Auto/Paysage/Portrait + curseur mémorisé),
   `PlannerPage` (réévaluation à la fermeture). → vérifier : `npm test`, `npm run build`, capture.
4. README + manuel MD/PDF, commit `feat(framing): …`, push.
