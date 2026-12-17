# Application Android — avancement (point de reprise)

Spec : `../specs/2026-12-17-application-android-design.md` ; plan : `2026-12-17-application-android-plan.md` ;
résultats du lot 0 : `../specs/2026-12-17-android-lot0-resultats.md`.

## État au 17/12/2026

| Lot | État |
| :--- | :--- |
| 0 — Faisabilité | **GO**, mesuré sur le téléphone de référence (Android 10) |
| 1 — Échange de configuration | **Livré** (v0.37.0, poussé) |
| 2 — Socle mobile | **Livré et validé** (v0.38.0) : téléphone en mode avion « Moteur prêt en 4.7 s, sans réseau » ; CI verte |
| 3 — Coquille | **Livré et validé** (v0.39.0, polices v0.39.1) : 4 thèmes, feuilles, bouton retour, aucune barre système en Nuit, vérifiés sur le téléphone |
| 4 — Sites, matériel, configuration | **À faire** (prochain lot) |

## Lot 3 — fait

- PC, sans changement de comportement : préférences de thème dans `frontend/src/utils/theme.ts`,
  filtre SVG Nuit dans `frontend/src/components/NightRedFilter.tsx`.
- `mobile/src/shell/` : `logic.ts` (testé), `problems.ts` (testé : un abonné tardif reçoit le
  problème en cours), `TopBar` (2 lignes : site · rig, puis ◂ nuit ▸), `Sheet`, `PickSheets`
  (Site, Matériel, Nuit du), `TabBar`, `ProblemBanner`.
- `mobile/src/pages/` : Ce soir (résumé, programme au lot 6), Cibles (lot 5), Réglages (thème
  4 modes réel + version).
- `mobile/src/App.tsx` : écran de chargement jusqu'au moteur + sites/rigs, puis la coquille ;
  thème comme le PC ; barres système (Nuit : masquées ; sinon style selon le thème) ; bouton
  retour (`decideBack`, arrière-plan = `minimizeApp`). `windowBackground` Android `#1a1612`.
- Bump de version : `mobile/package.json` désormais synchronisé (script + hook).
- Vérifié : `tsc`, vitest mobile 15 + PC 79, build, captures Chromium des 4 thèmes et des
  feuilles. APK : `~/Téléchargements/astroplan-0.39.2-debug.apk`.

## Prochaine étape

Lot 4 (voir le plan) : écrans Réglages → sites, matériel, import/export de configuration ; les
liens « Gérer… » des feuilles Site et Matériel y mènent déjà.

## Outillage (installé dans le dossier personnel)

Node 24 `~/.local/node24/bin`, JDK 21 `~/.local/jdk21`, SDK Android `~/.local/android-sdk`,
Pyodide en cache `~/.cache/astroplan/`. Construire l'APK :

```bash
uv run python scripts/build_mobile_assets.py
cd mobile && export PATH=~/.local/jdk21/bin:~/.local/node24/bin:$PATH \
  ANDROID_HOME=~/.local/android-sdk JAVA_HOME=~/.local/jdk21 && npm run apk
```

Pièges : `npx cap` est réécrit par rtk en `npm run cap` → `./node_modules/.bin/cap` ; test croisé :
`ASTROPLAN_NODE=~/.local/node24/bin/node uv run --extra dev pytest tests/mobile_cross`.
