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
| 4 — Sites, matériel, configuration | **Livré et validé** (v0.40.0 sites + horizon, puis matériel + configuration) : GPS, horizon au doigt, rig S50, partage et import de la config du PC vérifiés sur le téléphone |
| 5 — Cibles | **Livré et validé** (v0.42.0, v0.43.0) |
| 6 — Ce soir | **Livré et validé** (v0.44.0 à v0.46.0) |
| 7 — Publication | **Clos le 17/12/2026** (v0.47.0 APK signé, v0.48.0 mise à jour + journaux, docs) ; annonce envoyée à Serge |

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

## Lot 4, livraison A — fait

- Réglages : accueil → sous-écrans (`SettingsView` dans `shell/logic.ts`, retour Android remonte
  d'un niveau via `decideBack` → `settings-up`). « Gérer… » des feuilles ouvre le sous-écran.
- `mobile/src/pages/settings/` : `SitesScreen` (liste, défaut), `SiteEditor` (GPS via
  `@capacitor/geolocation`, recherche de ville, ciel en mots + Bortle), `HorizonChart` (profil
  tactile : prise du point le plus proche à 22 px, ajout, suppression ; tri au relâchement),
  import `.hrz/.csv/.xlsx`, copie d'un site, horizon plat. Confirmations en ligne (pas de
  `window.confirm`).
- openpyxl chargé à la demande (`onDemand` du manifeste) au premier import d'horizon.
- Vérifié sur le téléphone : GPS, recherche de ville avec réseau, horizon au doigt, import.

## Lot 4, livraison B — fait

- Préréglages partagés avec le PC : `frontend/src/utils/rigPresets.ts` (testé), utilisé par
  `RigsPage.tsx` (qui exporte `EMPTY_RIG`).
- `mobile/src/pages/settings/` : `RigsScreen` (liste, défaut), `RigEditor` (préréglages smartscope
  ou lunette + caméra, filtres en puces, champ calculé par `api.previewOptics`), `ConfigScreen`
  (export JSON écrit en cache par `@capacitor/filesystem` puis feuille `@capacitor/share` ; import
  avec aperçu `describeImportReport` et confirmation).
- Après un import, la barre haute bascule sur le site et le matériel par défaut
  (`loadData(true)` dans `App.tsx`), choix de l'utilisateur.
- L'import ajoute sans dédoublonner (comme sur PC) : un rig déjà créé à la main peut apparaître
  deux fois.

## Lot 5, livraison A — fait (v0.42.0, validée sur le téléphone)

- Plan validé par l'utilisateur : livraison A (liste, filtres, fiche, épinglage), puis B
  (miniatures par le transport du moteur + Photo HD au doigt). Liste **non virtualisée**
  (≈ 800 lignes sans image) ; virtualisation seulement si le défilement rame sur le téléphone.
- `mobile/src/pages/TargetsPage.tsx` (recherche différée de 400 ms, puces Visibles, Débutant,
  Mon ciel, Saison), `targets/filters.ts` (testé), `targets/FiltersSheet.tsx` (type, direction,
  mois, catalogue ; feuille de l'App `sheet === "filters"`, donc fermée par le retour Android),
  `targets/TargetScreen.tsx` (fiche plein écran, `AltitudeChart` PC sans infobulle tactile).
- État remonté dans `App.tsx` : filtres, fiche ouverte (`decideBack` → `close-target`),
  épinglées (en mémoire comme sur PC, pour le lot 6). La liste reste montée sous la fiche.
- Reste visible dans la fiche : les textes « Survol… » de `AltitudeChart` (souris) ; à traiter
  avec la variante tactile du lot 6.

## Lot 5, livraison B — fait (v0.43.0, validée sur le téléphone)

- `targets/apiImages.ts` (testé) : images de l'API lues par le transport du moteur (URL `blob:`),
  file de 4 requêtes (une demande sortie de l'écran avant son tour est abandonnée), cache de
  200 miniatures ; `targets/Thumb.tsx` (IntersectionObserver sur `.m-content`).
- `targets/PhotoViewer.tsx` + `targets/photoGestures.ts` (testé) : plein écran, photo libre ou
  relevés, pincer, glisser, double toucher, crédit et licence ; `decideBack` → `close-photo`.
- Fiche : miniature 96 px cliquable et bouton « Photo HD ».
- Téléphone : défilement fluide avec miniatures ; en mode avion, miniatures et photos HD déjà
  consultées restent disponibles (cache disque du moteur). Certaines images (M41, Pan-STARRS sur
  M42) sont dégradées à la source, comme sur PC.
- Non repris du PC : cadres des rigs sur la photo, liens externes, téléchargement.

## Lot 6, livraison A — fait (v0.44.0, validée sur le téléphone)

- `mobile/src/pages/TonightPage.tsx` : puces 1 à 4 cibles, calcul automatique à chaque
  changement (réponses périmées ignorées) + Recalculer ; épinglées en puces ; `NightSummaryBanner`
  du PC ; alternatives « Plan 1 · 2 · 3 » ; cartes des créneaux (heures, miniature, max, cap,
  Lune, score, alertes) qui ouvrent la fiche.
- `tonight/plan.ts` (testé) et `tonight/OptionsSheet.tsx` (feuille de l'App `"options"`) ;
  `shell/Chips.tsx` partagé avec la feuille des filtres.
- `App.tsx` : fiche affichée dans l'onglet d'où elle a été ouverte (`targetTab`), programme
  gardé monté sous la fiche ; `decideBack` ferme la fiche dans les deux onglets.
- Plan de 4 cibles : 1,4 s (Chromium), validé sur le téléphone, mode avion compris.
- Retour utilisateur : type de cible non cumulable (ni sur PC) → corrigé en v0.45.0 : puces
  cumulables sur le téléphone (options de « Ce soir », filtres de Cibles), `TypeMultiSelect`
  sur PC (Planifier, Catalogue), `toggleObjectType` partagé dans `utils/format.ts`.

## Lot 6, livraison B — fait (v0.46.0, validée sur le téléphone)

- `mobile/src/pages/chart/TouchAltitudeChart.tsx` : courbe d'altitude au doigt (toucher ou
  glisser, défilement vertical conservé), encart sous la courbe (heure, cible, cap, hauteur,
  obstacle et marge, Lune) ; utilisée dans « Ce soir » et la fiche (remplace l'`AltitudeChart` PC).
  Calculs purs testés dans `chart/altitude.ts` ; réutilise les fonctions exportées d'`AltitudeChart`.
- « Ce soir » : `NightTimeline` du PC (CSS `.m-timeline`, poignées 44 px) ; au relâchement,
  `api.evaluatePlan` donne le plan « Ajusté · score » (ignoré si un nouveau calcul est lancé).
- Limite connue : losange toujours « Méridien » (pas « Culmination » pour un télescope intelligent).

## Lot 7, livraison A — APK signé dans la Release (v0.47.0)

- Clé de signature **hors dépôt** : `~/.config/astroplan/android-release.jks` + `android-release.properties`
  (mots de passe ; alias `astroplan`, certificat SHA-256 `209fbc33…4e1e4a6c23`). **À sauvegarder** :
  sans elle, plus de mise à jour possible sans désinstallation.
- Secrets GitHub : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`.
- `mobile/android/app/build.gradle` : `versionName` lu dans `mobile/package.json`,
  `versionCode` = majeur×10000 + mineur×100 + correctif ; signature release par variables
  d'environnement (CI) ou fichier local. APK local : `./gradlew assembleRelease`.
- `release.yml` : job `android` (après création de la Release) → `astroplan-X.Y.Z.apk` attaché.
- Passage debug → signé : désinstallation obligatoire une fois (exporter la config avant).

## Lot 7, livraison B — mise à jour et journaux (v0.48.0)

- `shell/update.ts` (testé) : dernière Release GitHub (API publique, sans jeton) lue après le
  démarrage ; annoncée si plus récente **et** porteuse d'un `.apk` (la Release existe quelques
  minutes avant son APK). Hors ligne : rien. `UpdateBanner` (Télécharger · Plus tard, pour la
  session) ; lien aussi en bas de Réglages. Le lien ouvre le navigateur Android, qui télécharge.
- Réglages → Assistance → « Partager les journaux… » : `/api/system/logs/export` du moteur
  (même archive que `↓ Logs`, vérifiée dans Pyodide), confiée à la feuille de partage.
  `settings/shareFile.ts` partagé avec l'export de configuration.
- `installGlobalErrorHandlers()` du PC posé au démarrage : erreurs JS dans `frontend.jsonl`.
- APK d'essai : `~/Téléchargements/astroplan-0.47.0-essai-maj.apk` (code B en 0.47.0, pour voir
  la bannière proposer la Release v0.48.0 et l'installer par-dessus).

## Lot 7, livraison C — documentation (v0.48.0)

- B validée sur le téléphone (bannière → téléchargement → installation par-dessus, journaux).
- README : section « Application Android » (installation par APK, sources inconnues, mise à
  jour, journaux) + puce Confidentialité ; manuel : section 11 (suivantes renumérotées) +
  ligne « refuse d'installer la mise à jour » ; PDF régénéré (18 pages).
- Message d'annonce envoyé à Serge le 17/12/2026 (installation, import de la config du PC,
  retours terrain attendus).

## Version 2

Version 1 terminée. v2 commencée le 18/12/2026 sans attendre les retours terrain de Serge
(aucun reçu à cette date). Ordre choisi : **météo d'abord**, puis sessions, cadrage DSS2,
horizon 360°.

| Chantier v2 | État |
| :--- | :--- |
| Météo + 7 nuits hors ligne | Spec et plan écrits (`../specs/2026-12-18-android-v2-meteo-design.md`, `2026-12-18-android-v2-meteo-plan.md`) ; **M1 fait** (moteur : repli périmé, instantané du lieu `weather_site_*.json`, `fetched_at_utc`/`stale`), commit local (v0.50.0) ; **M2 fait** (v0.51.0, commit local) : `tonight/useWeather.ts` (chargé dans `App`, nuit + semaine), `WeatherBanner`, `WeatherSheet` (feuille `"weather"`), `tonight/weather.ts` testé ; **M3 fait** (v0.52.0, commit local) : option `clearWindowOnly` (`plan.ts`, `clearWindow` testé), calcul qui attend la météo, prop `highlight` de `NightTimeline` (trait vert, PC inchangé). validé sur le téléphone ; puis v0.53.0 : « Recalculer » supprimé, remplacé par le bouton bascule « ☁ Fenêtre dégagée » (retiré de la feuille Options). **M1 à M3 poussés le 18/12/2026.** M4 : README, manuel (section 11 « La météo sur le téléphone ») et PDF faits ; annonce à Serge rédigée le 18/12 (retour attendu : météo hors ligne sur le terrain). **Chantier météo clos.** |
| Sessions sauvegardées (+ « Rouvrir » sur le PC) | Cadré le 18/12 : spec `../specs/2026-12-18-android-v2-sessions-design.md`, plan `2026-12-18-android-v2-sessions-plan.md` (lots S1 à S4). **S1 à S3 faits** (feuille Sessions, Rouvrir figé + Recalculer/Fermer sur téléphone et PC, nombre de cibles repris de la session), **S4** : README, manuel, PDF ; APK validée sur le téléphone par JP ; **poussé en v0.54.0 le 18/12/2026**. Annonce à Serge rédigée. **Chantier clos.** |
| Cadrage et mosaïque DSS2 | **Clos (v0.55.0, 18/12)** : spec `../specs/2026-12-18-android-v2-cadrage-design.md`, plan `2026-12-18-android-v2-cadrage-plan.md` (lots C1 à C4 faits). Aperçu de cadrage depuis la fiche cible (`FramingViewer`, géométrie partagée `frontend/src/utils/framing.ts`), orientation Auto/Paysage/Portrait + curseur ASIAIR mémorisée, coordonnées repliables, préchargement des images du programme (`tonight/prefetch.ts`). Après test de JP : titres des sous-écrans ajustés à la largeur (`shell/FitTitle.tsx`). APK validée par JP. |
| Horizon depuis photo 360° → **viseur d'horizon** | **Clos (v0.56.0, 19/12)**. Cadré le 18/12 après 4 essais des capteurs sur le téléphone de JP (hauteur ~0,5° ; boussole fausse de ~20° ; gyroscope calé sur la Lune ~1° par tour) : **viseur à capteurs** (pas de photo), spec `../specs/2026-12-18-android-v2-viseur-horizon-design.md`, plan `2026-12-18-android-v2-viseur-horizon-plan.md` (lots V1 à V3). Écran d'essai « Essai des capteurs » non commité (`pages/settings/sensors.ts`, `SensorTestScreen.tsx`), repris puis retiré en V3. **Essai terrain du 19/12** (V1-V2 faits, non commités) : 2 tours complets refermés (repère ~0° : écart 3,1° ; ombre : 0,7°) ; les deux profils concordent à un décalage d'azimut de ~5,5° près (repère = 37 points, ombre = 40 points ; ombre corrigée de −2,6° → le repère « 0° » était en réalité vers 3°). Visée du haut de l'ombre refusée : le site « Vauréal » du téléphone avait les coordonnées par défaut d'un nouveau site (Lyon, 45,764/4,836) → Soleil attendu à 20,8° au lieu de 17,4° et azimut de calage faux de +2,6°. Correctifs faits le 19/12 (non commités, APK `~/Téléchargements/astroplan-0.55.0-viseur-7.apk` à essayer) : astres calculés depuis le GPS du téléphone (`sight/position.ts`, testé), position reprise dans la fiche si site sans coordonnées ou à plus de 5 km ; nouveau site sans coordonnées (enregistrement bloqué) ni horizon ; tolérance de visée 3° ; graphique d'horizon : défilement au repos (`pan-y`), appui long (400 ms) = mode modification détouré sans rien ajouter (retour JP : l'appui long créait un point), « Terminer » pour en sortir. **Provisoire, à retirer en V3** : bouton 📷 du viseur et « Partager les captures du viseur » de la fiche (`sight/debugCapture.ts`, classes `.m-sight-actions`/`.m-sight-capture`). Essai du 19/12 après-midi (viseur-5) : relevé à l'ombre calé depuis le GPS, concorde avec le repère du matin (décalage 1,5°, écart quadratique 2,8°) ; partage depuis le viseur = sortie de l'appli → viseur figé, d'où partage déplacé dans la fiche + relance caméra au retour (`visibilitychange`). Essai viseur-7 (19/12, 13 h 40) : appui long et partage des captures OK ; tour de 42 points non refermé (Soleil caché en fin de tour, ombre non revisable) alors que le pignon visé au départ (az 5,4°) était relu à 7,1° à la fin → **fermeture sur le point de départ du tracé** (`startGap`, répartition depuis l'angle parcouru au départ), sans astre ; image du viseur floue → caméra demandée en 1920 × 1080 (résolution affichée dans les captures provisoires). APK viseur-8 : HD nette, fermeture sur le départ validée (relevé au repère connu). Comparaison des 5 relevés avec la photo panoramique du PC (« jardin Vauréal ») : B, C, E à ±1,5° en azimut hors secteur sud, D non refermé +5,5° ; au sud (145-230°) la photo est 15-20° plus haute (arbres dénudés). **Lot V3 clos le 19/12** : bouton 📷 et partage des captures retirés ; nouveau site sans coordonnées ni horizon aussi sur le PC (`SitesPage`, carte sur la France tant qu'il n'y a pas de position) ; manuel (modes opératoires du viseur) et README à jour. **Chantier viseur clos.** |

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
