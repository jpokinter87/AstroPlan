# Écran de démarrage animé — plan

Spec : `docs/superpowers/specs/2026-12-19-ecran-demarrage-anime-design.md`.

1. `mobile/src/shell/splash.ts` + tests : liste des étapes (ajout, durées, libellés), condition
   de fin (moteur prêt **et** 3 s écoulées) → vérifier : vitest `src/shell/splash.test.ts`.
2. `mobile/src/shell/SplashLogo.tsx` (SVG animé) et `Splash.tsx` (logo, titre, étapes),
   styles dans `mobile.css` ; branchement dans `App.tsx` (étape « Sites et matériel », fondu de
   sortie par-dessus l'appli) → vérifier : tsc + vitest mobile, captures (`vite preview` 8798,
   Playwright) à 0,8 s / 1,8 s / 3,5 s, normal et Nuit.
3. Android : thème de lancement sur fond uni (icône transparente, plus de `splash.png`),
   `scripts/build_android_icons.py` allégé de la génération des `splash.png`
   → vérifier : APK release, testé par JP.
4. Manuel (`docs/manuel-utilisation.md`) : une phrase sur l'écran de démarrage si une section
   en parle ; PDF régénéré si modifié.
5. Commit `feat(mobile)`, après accord de JP : push, `npm run build` du frontend après le bump.

Risque : rotation de l'étoile (le groupe tourne autour du centre de l'arc, l'étoile est
contre-tournée pour rester droite) ; Android 12+ affiche l'icône du lanceur sur l'écran système
si `windowSplashScreenAnimatedIcon` n'est pas remplacé par une image transparente.
