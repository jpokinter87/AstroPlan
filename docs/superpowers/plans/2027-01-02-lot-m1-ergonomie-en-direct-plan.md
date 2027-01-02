# Lot M1 — Ergonomie « Ce soir » & Mode « En direct » (APK) — plan

Spec : [2027-01-02-lot-m1-ergonomie-en-direct-design.md](../specs/2027-01-02-lot-m1-ergonomie-en-direct-design.md)

## Fichiers impactés

- `mobile/src/pages/chart/altitude.ts` et `mobile/src/pages/chart/altitude.test.ts`
- `mobile/src/pages/chart/TouchAltitudeChart.tsx` (+ nouveau test `TouchAltitudeChart.test.tsx`)
- `mobile/src/shell/PickSheets.tsx` (+ test dans `PickSheets.test.tsx`)
- `mobile/src/pages/tonight/plan.ts` et `mobile/src/pages/tonight/plan.test.ts` (helpers purs épingle/exclusion si besoin)
- `mobile/src/pages/TonightPage.tsx` (+ nouveau test `TonightPage.test.tsx`)
- `mobile/src/App.tsx`
- `mobile/src/mobile.css`

## Étapes

1. **Courbe d'altitude tactile (`altitude.ts`, `TouchAltitudeChart.tsx`)**
   - Étendre `readoutAt` avec le paramètre optionnel `weatherHours?: WeatherHour[]` et le champ `cloudPct: number | null`.
   - Ajouter `nowMs` (trait vertical « Maintenant ») et `weatherHours` (ruban nuageux horaire + légende + lecture dans l'encart) à `TouchAltitudeChart`.
   - Vérifier : tests unitaires `altitude.test.ts` et `TouchAltitudeChart.test.tsx` (ruban nuageux, nébulosité dans l'encart, curseur « Maintenant » dans/hors nuit).

2. **Feuille de date (`PickSheets.tsx`)**
   - Ajouter `nextNewMoonDate?: string | null` à `DateSheet`, désactiver « Cette nuit » si déjà sur aujourd'hui, afficher le bouton `🌑 Nouvelle Lune · <date>` si disponible.
   - Vérifier : test vitest dédié.

3. **Page « Ce soir » et coquille (`TonightPage.tsx`, `App.tsx`, `mobile.css`)**
   - Gérer `excludedTargetIds` dans `App.tsx` (cohérent avec `pinnedTargetIds` et `opened` session) et `nextNewMoonDate` remonté par `TonightPage`.
   - Dans `TonightPage.tsx` :
     - Passer `excluded_target_ids` à `api.generatePlan`.
     - Afficher les puces d'exclusions réversibles + bouton `Effacer`.
     - Horloge 60 s + bandeau Mode « En direct » (`describeLiveNight`) + `nowMs` passé à `NightTimeline` et `TouchAltitudeChart`.
     - Passer `weatherHours` à `TouchAltitudeChart`.
     - Ajouter les actions de carte (`★ Épingler`, `↻ Remplacer`, `✕ Exclure`) dans un conteneur frère du bouton principal d'ouverture de fiche.
   - Ajouter les styles tactiles sobres dans `mobile.css` (compatible thème Nuit rouge).
   - Vérifier : `TonightPage.test.tsx` couvrant exclusions, remplacement en gardant les autres cibles, épinglage direct, bandeau En direct, transmission `nextNewMoonDate`.

4. **Vérification globale & publication**
   - Exécuter `cd mobile && npm test && npm run build`.
   - Vérifier que `pytest` et `frontend` ne sont pas affectés (`uv run --extra dev pytest tests/test_mobile.py` si existant).
   - Committer (`feat(mobile): ...`) et pousser sur `origin main` (le hook de release incrémentera en `v0.68.0` et la CI GitHub Actions publiera l'APK signé).
