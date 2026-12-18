# Sessions sauvegardées — plan de réalisation

Spec : `docs/superpowers/specs/2026-12-18-android-v2-sessions-design.md`.
Méthode : un lot à la fois, tests d'abord pour la logique pure, capture de l'UI à la fin de
chaque lot, APK testé sur le téléphone, push après accord de JP (regrouper : pas de push d'un
changement invisible seul).

## Lot S1 — Feuille « Sessions » du téléphone (sauvegarder, lister, supprimer)
- `mobile/src/pages/tonight/sessions.ts` (+ `sessions.test.ts`) : `defaultSessionName(nightDate, plan)`
  (même format que le PC), `sessionAvailability(session, sites, rigs)` (site ou matériel absent).
  Si le format du nom est repris du PC, le partager dans `frontend/src/utils/` plutôt que le dupliquer.
- `mobile/src/pages/tonight/SessionsSheet.tsx` : champ nom + « Sauvegarder ce plan », liste
  (nom, date, cibles, couverture), Rouvrir (désactivé dans ce lot) et Supprimer avec confirmation.
- `SheetId` gagne `"sessions"` ; bouton « Sessions » dans la rangée *Programme* de `TonightPage` ;
  `TonightPage` remonte le plan affiché (callback) pour que `App` le passe à la feuille.
- Vérifier : vitest mobile ; capture de la feuille (liste vide et avec 2 sessions).

## Lot S2 — Rouvrir sur le téléphone (figé + recalcul)
- `App` : état `openedSession` ; `openSession(s)` bascule site/rig/date/crépuscule puis pose
  `openedSession` ; toute action utilisateur sur le contexte, les options ou les épingles le remet à `null`.
  `recalcFromSession(s)` : épingles = cibles de la session, `targetCount` = leur nombre, `openedSession = null`.
- `TonightPage` : si `openedSession`, programme = `openedSession.plan`, courbes via
  `api.evaluatePlan` avec les créneaux sauvegardés (réponse dépassée ignorée), frise sans
  `onUpdateSlots`, alternatives masquées, bandeau « Session : nom » [Recalculer avec ces cibles] [Fermer].
- Logique pure testée : construction de la requête d'évaluation depuis une session, et
  `fromSession` → épingles + nombre de cibles.
- Vérifier : vitest mobile ; capture du bandeau et du plan figé ; test manuel : changer la date → bandeau fermé.

## Lot S3 — Rouvrir sur le PC
- `PlannerPage` : bouton « Rouvrir » à côté de « Supprimer » ; même état `openedSession`
  (bascule via `onChangeSite/onChangeRig/onChangeDate/onChangeTwilight`), `displayedPlan`
  donne la priorité au plan figé, courbes via `evaluatePlan`, bandeau identique, frise en
  lecture seule ; `runPlan` déclenché par une action utilisateur ferme la session.
- Réutiliser les helpers purs de S1/S2 placés dans `frontend/src/utils/` (partagés).
- Vérifier : `tsc` + vitest PC ; capture du Planificateur avec une session rouverte.

## Lot S4 — Documentation, APK, annonce
- README (section Planificateur et section téléphone), `docs/manuel-utilisation.md`
  (section téléphone : nouvelle sous-partie « Garder un plan pour le terrain »), PDF régénéré.
- APK release signée, test sur le téléphone par JP (scénario des critères de succès, hors ligne).
- Après accord : commit `feat`, push `origin main`, `npm run build` après le bump ; message
  WhatsApp pour Serge (skill message-user).
- Mettre à jour le tableau v2 de `docs/superpowers/plans/2026-12-17-android-avancement.md`.

## Vérifications finales
`uv run --extra dev pytest -q`, `ruff check src tests`, `mypy src` ; PC `tsc --noEmit` + vitest ;
mobile vitest ; test croisé `tests/mobile_cross`.
