# Application Android — avancement (point de reprise)

Spec : `../specs/2026-12-17-application-android-design.md` ; plan : `2026-12-17-application-android-plan.md` ;
résultats du lot 0 : `../specs/2026-12-17-android-lot0-resultats.md`.

## État au 17/12/2026

| Lot | État |
| :--- | :--- |
| 0 — Faisabilité | **GO**, mesuré sur le téléphone de référence (Android 10) |
| 1 — Échange de configuration | **Livré** (v0.37.0, poussé) |
| 2 — Socle mobile | **Livré** (v0.38.0, poussé). Reste : capture du téléphone en mode avion avec l'APK `~/Téléchargements/astroplan-0.38.0-debug.apk` (attendu : « Moteur prêt en … s, sans réseau », « AstroPlan v0.38.0 ») ; vérifier que le job CI `mobile` passe sur GitHub (`gh run list`) |
| 3 — Coquille | **En cours** (voir ci-dessous) |

## Lot 3 — fait

- PC, sans changement de comportement : `loadStoredThemeChoice` / `storeThemeChoice` /
  `THEME_STORAGE_KEY` déplacés dans `frontend/src/utils/theme.ts` ; filtre SVG Nuit extrait dans
  `frontend/src/components/NightRedFilter.tsx` (utilisé par `App.tsx`). 79 vitest PC OK.
- `mobile/public/{fonts,fonts.css,img}` : liens symboliques vers `frontend/public` (polices, motif
  des panneaux de `theme.css`).
- `@capacitor/app` 9.0.2 installé (bouton retour).
- `mobile/src/shell/logic.ts` + `logic.test.ts` (9 tests OK) : `formatNightLabel`, `shiftNight`,
  `pickSelection`, `systemBarsFor`, `decideBack`.

## Lot 3 — reste à faire

1. Composants dans `mobile/src/shell/` :
   - `TopBar` : `📍 site ▾` · `🔭 rig ▾` · `◂ date ▸` (libellé `formatNightLabel`, flèches `shiftNight`) ;
   - `Sheet` : feuille depuis le bas (fond cliquable pour fermer), feuilles Site / Rig (liste, lien
     « Gérer » vers Réglages) et Date (`<input type="date">` + « Cette nuit » = `todayIsoDate()` de
     `@shared/utils/format`) ;
   - `TabBar` : Ce soir · Cibles · Réglages (cibles tactiles ≥ 44 px) ;
   - `ProblemBanner` + petit pub-sub `problems.ts` (`reportProblem`) : échec de chargement des
     sites/rigs avec « Réessayer » ; échec du moteur = écran plein (déjà dans `App.tsx`).
2. Pages provisoires : Ce soir (résumé site · rig · nuit, « programme : lot 6 »), Cibles (lot 5),
   Réglages = **choix du thème (4 modes)** réel + version ; sites/matériel/config au lot 4.
3. `mobile/src/App.tsx` : écran de chargement tant que moteur + sites/rigs ne sont pas prêts, puis
   la coquille ; sélection via `pickSelection` ; thème comme le PC (`resolveThemeChoice` réévalué
   chaque minute avec les coordonnées du site actif, `document.documentElement.dataset.theme`) ;
   importer `@shared/styles/theme.css` + `mobile/src/mobile.css` (marges
   `max(env(safe-area-inset-*), var(--safe-area-inset-*, 0px))`) ; `<NightRedFilter />`.
4. Barres système : `SystemBars` de `@capacitor/core` (ne règle que la couleur des icônes) ;
   `systemBarsFor(theme)` → Nuit : `SystemBars.hide()` (décision : masquer plutôt que teinter,
   seul moyen sûr de n'avoir aucune icône blanche) ; sinon `show()` + `setStyle`. Mettre aussi le
   `windowBackground` Android en sombre (`#1a1612`) pour le cas où la WebView ne passe pas sous
   les barres (Android 10 / WebView < 140).
5. Bouton retour : `App.addListener("backButton")` de `@capacitor/app` + `decideBack` ;
   `background` → `App.minimizeApp()` (le moteur reste chargé).
6. Vérifier : `npx tsc -b`, vitest (mobile + PC), build ; capture Chromium des 4 thèmes
   (playwright, comme au lot 2 : `vite preview` puis `uv run --with playwright python -I …`) ;
   APK puis captures des 4 thèmes sur le téléphone ; commit `feat(mobile)` ; demander avant de pousser.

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
