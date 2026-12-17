# Application Android AstroPlan — plan

Spec : `docs/superpowers/specs/2026-12-17-application-android-design.md`.
Chaque lot se termine par une vérification réelle (tests + essai sur téléphone + capture).

## Mesures de référence (PC, 17/12/2026)

`/api/catalog/tonight` : 0,18 à 0,45 s (846 cibles) ; `/api/planner/plan` : 0,30 s pour 2 cibles,
0,38 s pour 4 cibles. Pyodide 314 fournit astropy 7.2, numpy 2.4, pyerfa, pydantic 2.12,
Pillow ; pas openpyxl ni reportlab (roues pures Python, installables si besoin).

## Lot 0 — Essai de faisabilité (go/no-go), jetable

But : prouver que le backend tourne dans Pyodide sur le téléphone, avec des chiffres.

1. Construire la roue `astroplan` (`uv build`) et la charger dans **Pyodide sous Node**
   (`npm i pyodide`) : `create_app()` + pont ASGI minimal, appel de `/api/catalog/tonight` et
   `/api/planner/plan`. → vérifier : réponses identiques au PC (comparaison JSON).
2. Sous Node, tester `timezonefinder` (repli pur Python ?), SQLite avec et sans WAL, httpx +
   transport `pyfetch`.
3. Squelette Capacitor Android minimal (une page, un bouton « Calculer »), Pyodide et paquets
   **embarqués** (aucun CDN), en Web Worker.
4. Mesurer sur le téléphone de référence, en mode avion : démarrage à froid, `tonight`, plan de
   4 cibles, mémoire, taille de l'APK ; persistance SQLite après « forcer l'arrêt » ;
   téléchargement d'une miniature Wikimedia et d'une image hips2fits (CORS).

**Seuils go** : démarrage ≤ 10 s, `tonight` ≤ 5 s, plan de 4 cibles ≤ 5 s, APK ≤ 80 Mo,
persistance OK. **Si no-go** : revenir vers l'utilisateur avec les chiffres et les options
(élaguer Astropy, cache précalculé, portage TypeScript des chemins chauds).
Livrable : note de résultats dans `docs/superpowers/specs/` (aucun code d'essai conservé).

## Lot 1 — Échange de configuration (côté PC, utile tout de suite)

1. Tests pytest d'abord : export (format 1, sites + horizon, rigs, orientations, site par
   défaut), import (fusion par id, aperçu, aucune suppression, refus de format inconnu, fichier
   corrompu → 400), aller-retour sans perte.
2. Routes `GET /api/system/export-config`, `POST /api/system/import-config?dry_run=`.
3. UI PC : boutons dans *Sites* (export + import avec aperçu et confirmation).
4. Vérification : pytest, ruff, mypy, vitest, build ; aller-retour réel PC → fichier → PC
   vierge ; capture. README + manuel + PDF ; commit `feat:`.

## Lot 2 — Socle mobile

1. `client.ts` : transport injectable (`setTransport`) sans changement de comportement sur PC
   (tests vitest existants + test du transport).
2. `AppConfig` mobile : dossier de données `/data`, `journal_mode = DELETE`, transport httpx
   `pyfetch`, fuseau horaire selon le résultat du lot 0 ; tests pytest de la config.
3. `mobile/` : Vite + React 19 + TS + Capacitor (Android), alias `@shared` → `frontend/src`.
4. `mobile/src/engine/` : Worker Pyodide, chargement des paquets embarqués, pont ASGI
   (`request` → `{status, headers, body}`), `syncfs` après chaque requête d'écriture, écran
   de chargement avec progression.
5. Script `scripts/build_mobile_assets.py` : copie Pyodide + paquets utiles + roue astroplan
   dans `mobile/public/pyodide/`.
6. **Test croisé** (Node + Pyodide, en CI) : mêmes requêtes envoyées au backend PC et au
   backend Pyodide → réponses identiques (`tonight`, `plan`, `detail`).
7. CI : job `mobile` (vitest, build, APK de debug en artefact).
8. Vérification : APK installé sur le téléphone, mode avion, appel `/api/health` affiché.

## Lot 3 — Coquille de l'application

1. Barre haute site · rig · date (feuilles depuis le bas), 3 onglets en bas.
2. Thèmes : réutiliser `utils/theme.ts` (4 modes, Auto selon le Soleil) ; barre d'état et barre
   de navigation Android teintées (plugin `@capacitor/status-bar`), noires en Nuit rouge.
3. Gestion d'erreur réseau/moteur commune (bandeau), retour Android géré (fermer la feuille
   avant de quitter).
4. Vérification : vitest des sélecteurs ; captures des 4 thèmes sur le téléphone.

## Lot 4 — Réglages

1. Sites : liste, défaut, édition, « Ma position » (`@capacitor/geolocation`), recherche de
   ville (réseau), ciel en mots.
2. Horizon : tableau, aperçu du profil avec points déplaçables au doigt, import de fichier
   (`.hrz`, `.csv`, `.xlsx` via openpyxl chargé à la demande), copie depuis un autre site.
3. Matériel : préréglages, création/édition, filtres, champ calculé (`/api/rigs/optics-preview`).
4. Import/export de configuration (lot 1) avec la feuille de partage Android
   (`@capacitor/share`, `@capacitor/filesystem`).
5. Vérification : création d'un site par GPS et d'un rig S50 sur le téléphone ; import du
   fichier exporté du PC ; captures.

## Lot 5 — Cibles

1. Recherche + puces rapides + feuille « Plus de filtres » ; liste virtualisée.
2. Fiche plein écran : courbe de la nuit, saison (12 mois), ciel minimum, intégration, Lune,
   « Épingler pour ce soir ».
3. Miniatures (48 px, chargement paresseux, case neutre hors ligne) et Photo HD plein écran
   (pincer/zoomer, crédit et licence, cadres des rigs si le relevé l'autorise).
4. Vérification : M31, Melotte 15, NGC 3718 (cas connus) en ligne puis en mode avion ; mesure
   du temps d'affichage de la liste ; captures.

## Lot 6 — Ce soir

1. Sélecteur 1 à 4 cibles, feuille d'options, épinglées reprises du lot 5.
2. Cartes de créneaux, alternatives (puces / balayage).
3. Courbe d'altitude tactile : vérifier si `AltitudeChart` (événements pointer) se réutilise ;
   sinon variante mobile, avec infobulle au doigt.
4. Bandeau et frise lunaires (`NightSummaryBanner`, `NightTimeline` réutilisés si possible).
5. Ajustement des créneaux : poignées ≥ 44 px, `/api/planner/evaluate` au relâchement.
6. Vérification : plan de 4 cibles en mode avion comparé au PC (mêmes entrées) ; ajustement
   d'un créneau au doigt ; captures.

## Lot 7 — Publication

1. Clé de signature (keystore hors dépôt, secrets GitHub) ; `release.yml` construit l'APK signé
   et l'attache à la Release `vX.Y.Z`.
2. `scripts/bump_version.py` synchronise aussi `mobile/package.json` et `versionName`/`versionCode`
   Android.
3. README (section Android : installation d'un APK, sources inconnues, confidentialité),
   manuel + PDF.
4. Vérification de mise à jour au lancement (dernière Release GitHub → proposition de
   télécharger l'APK) et « Partager les journaux » (équivalent `↓ Logs`).
5. Message d'annonce pour Serge (skill message-user).

## Version 2 (après retours terrain)

Météo heure par heure + 7 nuits avec cache consultable hors ligne ; cadrage/mosaïque DSS2 ;
horizon depuis photo 360° adapté au tactile ; sessions sauvegardées.
