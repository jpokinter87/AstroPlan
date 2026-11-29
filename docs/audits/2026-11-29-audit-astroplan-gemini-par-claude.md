# Audit de code — AstroPlan

| Champ | Valeur |
|---|---|
| Auteur du code | Gemini 4 Neon |
| Auditeur | Claude Opus 5.5 (`claude-opus-5-5`) |
| Date | 2026-11-29 |
| Dépôt / SHA audité | `AstroPlan` @ `6d42ab9` (v0.10.0) |
| Périmètre | Backend `src/astroplan/**`, frontend `frontend/src/**`, tests, CI (`.github/`), hook (`.githooks/`), spec/plan (`docs/superpowers/`), données catalogue embarquées. — Exclus de la lecture ligne à ligne : scripts générateurs de catalogue `scripts/build_catalog.py`, `scripts/advanced_targets.py`, `scripts/stellarium_catalog.py` (contrôlés seulement par lint), `uv.lock`, `package-lock.json`. |
| Round | 1 (audit initial) |
| Méthode | Skill `.claude/skills/audit-croise` |

## 1. Synthèse exécutive

AstroPlan est une application bien structurée (couches domaine / stockage / API / UI nettes,
typage strict, calculs vectorisés, bonnes performances) et **tous ses outils de qualité sont
au vert**. L'audit montre pourtant que ce vert masque des défauts réels :

1. **C1 — La séparation Lune–cible est fausse** (médiane 22°, jusqu'à 119° d'erreur) : elle
   alimente 20 % du score, les alertes lunaires et la valeur « Lune à X° » affichée. Les plans
   proposés les nuits de Lune sont donc mal classés, silencieusement.
2. **M1 — L'archive de diagnostic `logs.zip` plante (HTTP 500)** dès qu'il existe un projet de
   journal ou une session sauvegardée, c'est-à-dire dans tout usage réel ; l'échec est muet côté UI.
3. **M2 — Le bouton « + Journal » écrase** le statut, l'objectif et les notes d'un projet existant.
4. **M3 — N'importe quel site web visité peut déclencher la mise à jour** (`git pull` +
   `uv sync` + `npm run build`) par CSRF, et l'API n'est pas protégée contre le DNS rebinding.

Recommandation : **corriger C1 avant de se fier aux scores**, puis M1–M3 (correctifs courts,
voir §6). Le reste relève de la robustesse et de la finition.

| Gravité | Nombre | Dont CONFIRMÉ |
|---|---|---|
| Critique | 1 | 1 |
| Majeur | 5 | 4 |
| Mineur | 13 | 8 |
| Info | 9 | — |

## 2. Méthode et contrôles automatiques

Résultats bruts (SHA `6d42ab9`) :

| Contrôle | Commande | Résultat |
|---|---|---|
| Tests backend | `uv run --extra dev pytest` | **50 passed**, 8 warnings (ERFA « dubious year », IERS hors table) |
| Couverture | `pytest --cov=astroplan` | **90 %** des lignes (diagnostics 99 %, exporter 99 %, cli 0 %) |
| Lint (périmètre CI) | `ruff check src tests` | OK |
| Lint (dépôt entier) | `ruff check` | **245 erreurs**, toutes dans `scripts/` (244 × E501, 1 × I001) |
| Format | `ruff format --check` | 2 fichiers de `scripts/` non formatés |
| Typage | `mypy src` (strict) | OK, 34 fichiers |
| Frontend types | `tsc --noEmit` | OK |
| Frontend tests | `vitest run` | 5 passed (2 fichiers : `format`, `theme`) |
| Dépendances npm | `npm audit --omit=dev` | 0 vulnérabilité |
| Performance | script ad hoc (TestClient) | plan 1–4 cibles : 0,17–0,51 s ; `catalog/tonight` (1 285 cibles) : 0,18 s, réponse 1,2 Mo |

Toutes les hypothèses Critiques/Majeures ont été rejouées par script (annexe B) sur base
temporaire, réseau et mise à jour simulés. Aucun fichier du projet n'a été modifié.

**Limites** : pas de test visuel dans un navigateur réel (rendu PDF, accessibilité, thèmes) ;
le mécanisme de mise à jour n'a pas été exécuté (il ferait un `git pull`), seulement simulé
et relu ; les licences des données tierces n'ont pas été vérifiées juridiquement.

## 3. Points forts

- Architecture lisible et conforme à la spec : `domain/` pur, `storage/` isolé, routes minces,
  conteneur de dépendances explicite (`api/deps.py`).
- Typage strict effectif (mypy strict vert, modèles Pydantic bornés : latitudes, Bortle,
  recouvrement, nombre de panneaux…).
- Calcul de visibilité vectorisé N cibles × T instants, correct sur le fond (CIRS + angle de
  rotation terrestre, `astronomy.py:250-317`) ; performances largement dans la cible de la spec.
- Garantie hors-ligne réelle : IERS et éphémérides intégrées (`astronomy.py:35-37`), timeouts
  courts et repli propre pour DSS et Open-Meteo.
- SQL entièrement paramétré (aucune injection), service SPA protégé contre la traversée de
  chemin (`app.py:125-128`, `is_relative_to`).
- Mise à jour prudente sur un point : refus si l'arbre Git est sale, `pull --ff-only`.
- Interface soignée (thème nuit rouge, éditeur d'horizon, aperçu mosaïque sur fond DSS).

## 4. Constats

### C1 — Séparation Lune–cible calculée depuis le barycentre du système solaire · Critique · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/astronomy.py:326-344`
- **Constat** : la position de la Lune renvoyée par `get_body("moon", …, location=…)` est
  géocentrique/topocentrique (GCRS, avec distance). L'appel `moon_body.icrs` la transforme en
  ICRS **barycentrique** : astropy déplace l'origine au barycentre du système solaire, à ~1 UA,
  d'où une direction de la Lune sans rapport avec celle vue depuis la Terre. Les séparations
  sont ensuite calculées contre ces coordonnées.
- **Preuve** : `docs/audits/2026-11-29-preuves/verify_constats.py` (F1) : une cible placée
  exactement sur la Lune obtient une séparation de **13,3°** (attendu ≈ 0°).
  `verify_lune_csrf.py` : sur 392 couples cible/nuit (Lyon, 20 nuits, 30 cibles aléatoires),
  écart à la référence astropy : **médiane 22,3°, p90 84,9°, max 118,8°**.
- **Impact** : `min_moon_separation_deg` est faux partout : composante « conditions »
  (20 % du score, `planner.py:101-129`), sévérité lunaire et alertes de filtres
  (`filters.py:258-277`, `311-316`), affichage « Lune à X° » (`PlannerPage.tsx:761`),
  page Catalogue, exports. Les classements des nuits lunaires sont faussés sans aucun signal.
- **Correctif recommandé** : calculer la séparation dans le même repère que la Lune, par
  exemple utiliser directement `moon_body.ra` / `moon_body.dec` (axes GCRS alignés sur ICRS,
  écart < 1′ pour l'usage), ou transformer les cibles en GCRS aux mêmes instants.
- **Test de non-régression** : cible posée aux coordonnées de la Lune → séparation < 1° ;
  comparaison à `SkyCoord.separation` sur un échantillon → écart max < 0,5°.

### M1 — Export diagnostic `logs.zip` en erreur 500 dès qu'il y a des données · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/diagnostics.py:190`, `:204-205`, `:237` ;
  `frontend/src/App.tsx:163-177` ; `frontend/src/components/ErrorBoundary.tsx:447`
- **Constat** : deux défauts indépendants :
  (a) `p.logged_hours` et `p.entries` n'existent pas sur `ObservationProject`
  (champs réels : `total_minutes`, `logs`) → `AttributeError` ;
  (b) `"night_date": s.night_date` est un objet `date` passé à `json.dumps` sans `default`
  → `TypeError`.
- **Preuve** : `verify_constats.py` F2/F3 : 200 sans données ; **500 avec un projet de
  journal** ; **500 avec une session sauvegardée**. Le test existant
  (`tests/services/test_diagnostics.py`) passe car les listes sont vides : la couverture
  de 99 % ne prouve pas l'exécution des compréhensions.
- **Impact** : l'outil de diagnostic, proposé précisément après un crash (ErrorBoundary),
  ne fonctionne que sur une installation vierge. Côté UI, l'échec est seulement journalisé
  (`App.tsx:167-173`) : le bouton « ↓ Logs » ne fait rien, sans message.
- **Correctif recommandé** : utiliser `round(p.total_minutes / 60, 2)` et `len(p.logs)` ;
  `s.night_date.isoformat()` (ou `json.dumps(..., default=str)`) ; afficher l'erreur dans l'UI.
- **Test de non-régression** : test d'export avec au moins un projet, un log et une session.

### M2 — « + Journal » écrase un projet existant (statut, objectif, notes) · Majeur · CONFIRMÉ
- **Localisation** : `frontend/src/pages/CatalogPage.tsx:113-116` (bouton `:261-267`) ;
  `frontend/src/pages/JournalPage.tsx:47-61` ; `src/astroplan/storage/repositories.py:439-462`
- **Constat** : le bouton appelle `PUT /api/journal/projects/{id}` avec
  `{status: "todo", goal_hours: 4, notes: ""}` ; le dépôt fait un upsert qui remplace tous les
  champs. Le bouton est affiché même quand la cible est déjà suivie.
- **Preuve** : script inline (annexe B, F-M2) : projet `completed`, objectif 12 h,
  notes « notes précieuses » → après clic : `todo`, 4 h, notes vides (les 500 min de
  poses sont conservées).
- **Impact** : perte silencieuse de données utilisateur en un clic ; un projet terminé
  redevient « à faire » et remonte dans le planificateur.
- **Correctif recommandé** : endpoint de création distinct (`POST`, 409 si existant) ou,
  côté UI, n'afficher « + Journal » que si la cible n'est pas suivie ; idem formulaire
  d'ajout du Journal.
- **Test de non-régression** : ajouter une cible déjà suivie ne modifie ni statut, ni
  objectif, ni notes.

### M3 — Mise à jour déclenchable par n'importe quel site (CSRF) et API exposée au DNS rebinding · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/system.py:24-31` ;
  `src/astroplan/api/app.py:154-165` (aucune validation de `Host`)
- **Constat** : `POST /api/system/update` n'a ni corps ni contrôle d'origine : une simple
  soumission de formulaire depuis une page tierce (requête « simple », sans pré-vol CORS)
  l'exécute. Il lance `git pull`, `uv sync` et `npm run build` (exécution des scripts npm
  du dépôt distant). Par ailleurs, l'API accepte tout en-tête `Host`, ce qui permet à une
  page malveillante utilisant le DNS rebinding de lire et modifier toutes les données.
- **Preuve** : `verify_lune_csrf.py` : `POST` `application/x-www-form-urlencoded` avec
  `Origin: http://evil.example` → **200, `apply_update` appelé** (mise à jour simulée) ;
  `verify_constats.py` F7 : `Host: evil.example` accepté (200). Les autres `POST` à corps
  JSON rejettent `text/plain` (422) : seul l'endpoint sans corps est exposé au CSRF.
- **Impact** : un site visité peut forcer une mise à jour et un build en arrière-plan
  (le code tiré vient du dépôt de l'utilisateur, ce qui limite la gravité) ; avec DNS
  rebinding, lecture des sites (coordonnées du domicile) et suppression des données.
- **Correctif recommandé** : `TrustedHostMiddleware(allowed_hosts=["127.0.0.1", "localhost"])` ;
  exiger un en-tête personnalisé (ex. `X-AstroPlan: 1`) ou un `Content-Type: application/json`
  sur toutes les routes mutantes, ce qui impose un pré-vol CORS.
- **Test de non-régression** : `POST /api/system/update` en form-urlencoded → 403/415 ;
  `Host: evil.example` → 400.

### M4 — Mise à jour déclarée réussie même si les dépendances ou l'UI n'ont pas été reconstruites · Majeur · PROBABLE
- **Localisation** : `src/astroplan/services/updater.py:306-354`
- **Constat** : (a) la liste des fichiers modifiés est calculée **avant** le `pull` sur
  `origin/main` tel qu'il a été récupéré lors de la dernière vérification (cache jusqu'à
  1 h) : si le distant a avancé entre-temps, `uv sync`/`npm run build` peuvent être sautés ;
  (b) un échec de `uv sync` ou de `npm run build` (code ≠ 0 ou exception) est ignoré et
  `success=True` est renvoyé ; (c) `npm run build` est lancé sans `npm ci` alors que
  `package-lock.json` a pu changer.
- **Preuve** : lecture du code (non exécuté : il ferait un vrai `git pull`).
- **Impact** : après une « mise à jour terminée », l'application peut tourner avec une UI
  périmée (`frontend/dist` n'est pas versionné) ou des dépendances manquantes → erreurs
  difficiles à diagnostiquer.
- **Correctif recommandé** : `git rev-parse HEAD` avant/après le pull et
  `git diff --name-only OLD..NEW` ; `npm ci` si le lockfile a changé ; tout échec d'étape
  → `success=False` avec le message d'erreur.
- **Test de non-régression** : `subprocess.run` simulé renvoyant un code ≠ 0 pour
  `npm run build` → `success` est faux.

### M5 — Météo : nuages manquants comptés comme ciel clair, fenêtre horaire fixe · Majeur · CONFIRMÉ (a) / PROBABLE (b)
- **Localisation** : `src/astroplan/services/weather.py:254` ; `:240-251`
- **Constat** : (a) une couverture nuageuse `null` est remplacée par `0.0` ;
  (b) les heures retenues sont toujours 18 h–08 h locales, sans lien avec `night_bounds`
  (le paramètre n'est utilisé que pour la date).
- **Preuve** : `verify_constats.py` F10 : deux heures à `null` → moyenne 0 %,
  « **Excellente (ciel dégagé)** ».
- **Impact** : prévision optimiste trompeuse en cas de données partielles ; en été (nuit
  astronomique 23 h–03 h) la note intègre des heures de jour ; aux hautes latitudes la
  fenêtre est sans rapport avec la nuit utilisée par le planificateur.
- **Correctif recommandé** : ignorer les heures sans valeur (ou les afficher « n/d ») et
  noter `available=False` si aucune valeur ; filtrer sur `[night_start_utc, night_end_utc]`.
- **Test de non-régression** : `cloud_cover` à `null` → pas de note « Excellente » ;
  heures hors nuit exclues.

### m1 — 83 objets en double entre catalogue curaté et OpenNGC · Mineur · CONFIRMÉ (doublon) / PROBABLE (double planification)
- **Localisation** : `src/astroplan/catalog/repository.py:105-117`, `:76-83`
- **Constat** : la déduplication se fait sur `id` seulement ; 83 entrées OpenNGC ont pour
  `id` un alias d'une cible curatée (ex. `IC1275` ↔ curatée `CED154E`). `get("IC1275")`
  renvoie la version non curatée ; la recherche affiche les deux.
- **Preuve** : `verify_constats.py` F5.
- **Impact** : doublons dans les résultats ; une cible épinglée par son alias s'ajoute au
  pool curaté et le même objet physique peut être planifié deux fois dans une même nuit.
- **Correctif** : à l'assemblage, ignorer toute entrée OpenNGC dont l'`id` normalisé figure
  dans les alias curatés.

### m2 — Identifiant fourni par le client déjà existant → HTTP 500 · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/storage/repositories.py:91`, `:215`, `:335`, `:473`
- **Constat** : `site.id or uuid` accepte l'`id` du client ; un doublon lève
  `sqlite3.IntegrityError` non gérée.
- **Preuve** : `verify_constats.py` F8 → 500.
- **Correctif** : ignorer l'`id` entrant à la création (toujours générer), ou 409.

### m3 — Invariant « un site / un rig par défaut » non maintenu · Mineur · CONFIRMÉ
- **Localisation** : `repositories.py:171-174` (suppression site), `:295-298` (rig),
  `:262-263` (mise à jour rig)
- **Constat** : supprimer l'élément par défaut, ou décocher « par défaut » sur un rig,
  laisse zéro élément par défaut (le site gère le cas d'un site unique, pas le rig).
- **Preuve** : `verify_constats.py` F9 : 0 site par défaut sur 1.
- **Impact** : faible aujourd'hui (l'UI retombe sur le premier élément), mais incohérence
  durable des données ; au redémarrage, si tous les sites sont supprimés, l'exemple
  « Mon jardin » est recréé (`repositories.py:541`).
- **Correctif** : réattribuer le défaut au premier restant dans la même transaction.

### m4 — Fuseau horaire jamais détecté si le client omet le champ · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/models.py:90` ; `repositories.py:92`, `:131`
- **Constat** : `timezone` vaut `"Europe/Paris"` par défaut, donc `site.timezone or
  detect_timezone(...)` ne détecte jamais. L'UI envoie `""` et n'est pas touchée ; l'API l'est.
- **Preuve** : `verify_constats.py` F6 : site à New York créé via l'API → `Europe/Paris`.
- **Impact** : heures locales fausses (UI, PDF, CSV, météo) pour tout site créé hors UI.
- **Correctif** : défaut `""` dans le modèle.

### m5 — Erreurs de validation affichées « [object Object] » · Mineur · CONFIRMÉ
- **Localisation** : `frontend/src/api/client.ts:33-46`
- **Constat** : pour une 422, FastAPI renvoie `detail` sous forme de **liste** ;
  `new Error(detail)` produit le message `[object Object]`.
- **Preuve** : type `list` observé pour `min_slot_minutes: 0` (script inline, annexe B) ;
  conversion `String([{…}])` déterministe. Cas réel : vider le champ « Min / objet ».
- **Correctif** : si `Array.isArray(detail)`, joindre les `msg`.

### m6 — Indices d'échantillons calculés avec un pas de 5 min supposé · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/planner.py:225-226`, `:761`, `:886-890`
- **Constat** : `compute_targets_visibility` utilise `linspace` (pas réel = durée / (n−1),
  ex. 4,98 min), mais le planificateur indexe avec `t / 5`. Le décalage croît jusqu'à
  environ un échantillon en fin de nuit.
- **Preuve** : `verify_constats.py` F11.
- **Impact** : altitudes moyennes/maximales de créneau légèrement décalées (faible).
- **Correctif** : stocker `step_minutes` réel dans `TargetVisibility` ou indexer par temps.

### m7 — Nuit blanche : un « plan » est produit alors que le Soleil est levé · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/astronomy.py:149-159`
- **Constat** : si le Soleil ne descend pas sous −6°, une fenêtre de 4 h autour du minimum
  solaire est utilisée même si ce minimum est **au-dessus de l'horizon**.
- **Preuve** : script inline (annexe B) : Tromsø, 21/06 → minimum solaire +3,0°, nuit de
  240 min et plans générés (avec avertissement).
- **Correctif** : si le Soleil reste au-dessus de 0°, renvoyer une durée nulle et aucun plan.

### m8 — Export PDF : horizon non tracé, légende tronquée, glyphes hors police, météo absente · Mineur · CONFIRMÉ (horizon, légende) / À VÉRIFIER (glyphes)
- **Localisation** : `src/astroplan/services/exporter.py:309-322` (`h_pts` calculé, jamais
  dessiné), `:326` (`idx * 145` pt : la 4ᵉ légende commence à 467 pt sur 496 pt de large),
  `:328`, `:455-458`
- **Constat** : la courbe de seuil d'horizon annoncée n'est pas tracée ; avec 4 cibles la
  dernière légende sort du cadre ; Helvetica standard (WinAnsi) ne contient ni `■`, ni `→`,
  ni `α` (22 descriptions contiennent « Hα ») ; la spec §6 prévoit la météo dans l'en-tête,
  absente.
- **Correctif** : tracer `h_pts` ; disposer la légende en colonnes ; embarquer une police
  Unicode (DejaVu Sans) ; ajouter le résumé météo si disponible.
- **À vérifier** : rendu visuel des glyphes dans un lecteur PDF.

### m9 — Actions destructrices sans confirmation et promesses sans gestion d'erreur · Mineur · PROBABLE
- **Localisation** : `PlannerPage.tsx:800` (suppression session), `JournalPage.tsx:188`, `:239`,
  `SitesPage.tsx:116-128`, `RigsPage.tsx:165` ; sans `catch` : `PlannerPage.tsx:212-227`
  (sauvegarde), `JournalPage.tsx:63-70` (changement de statut), `CatalogPage.tsx:113-116`
- **Impact** : suppression d'un site/projet/session en un clic sans retour possible ;
  échecs muets (rejet de promesse non géré, aucun message).
- **Correctif** : `confirm()` (ou modale) avant suppression ; `try/catch` + message d'erreur.

### m10 — Calcul CPU et E/S bloquantes dans des routes `async` · Mineur · PROBABLE
- **Localisation** : `src/astroplan/api/routes/weather.py:328-339` (astropy +
  SQLite), `services/weather.py:176-179`, `services/sky_preview.py:47-49` (lecture disque)
- **Impact** : pendant ces calculs (≈0,1–0,3 s) la boucle d'événements est bloquée et toutes
  les autres requêtes attendent. Usage mono-utilisateur : effet modéré.
- **Correctif** : routes `def` (exécutées dans le pool de threads) ou `run_in_threadpool`.

### m11 — Cache météo corrompu → 500 permanent pendant 1 h · Mineur · PROBABLE
- **Localisation** : `src/astroplan/services/weather.py:176-180`
- **Constat** : `json.loads` sur le cache n'est pas protégé (`JSONDecodeError`) ; un fichier
  tronqué (arrêt brutal pendant l'écriture, `:208`, écriture non atomique) casse la route.
- **Correctif** : `try/except ValueError` → ignorer le cache ; écriture atomique (fichier
  temporaire + `replace`).

### m12 — Course entre requêtes lors du réglage de l'angle de caméra · Mineur · PROBABLE
- **Localisation** : `frontend/src/components/MosaicPreview.tsx:111-124`
- **Constat** : chaque mouvement du curseur lance une requête ; une réponse ancienne
  arrivant après une récente écrase le cadrage affiché.
- **Correctif** : identifiant de requête (comme `planReqIdRef` dans `PlannerPage`) ou anti-rebond.

### m13 — Pas de migration de schéma ; sessions sauvegardées fragiles · Mineur · PROBABLE
- **Localisation** : `src/astroplan/storage/database.py:10-80` ; `repositories.py:315`
- **Constat** : `CREATE TABLE IF NOT EXISTS` sans versionnement ; le plan complet est
  stocké en JSON et revalidé strictement. Toute évolution de `NightPlan`/`Target`
  (champ requis ajouté, enum renommée) rendra `GET /api/planner/sessions` en 500 pour toutes
  les sessions, et l'export diagnostic aussi.
- **Correctif** : `PRAGMA user_version` + migrations ; lecture tolérante (ignorer/archiver
  une session illisible).

### I1 — Les tests valident le code tel qu'il est, pas la vérité métier
- Aucun test ne compare les séparations lunaires, les heures de crépuscule ou les altitudes
  à une référence indépendante (C1 n'aurait pas survécu à un tel test). Les tests de
  diagnostic utilisent des listes vides (M1). Le frontend n'a que 5 tests d'utilitaires,
  aucun test de page.
- Recommandation : tests « oracle » contre astropy / éphémérides publiées ; un test
  d'intégration par export avec données réelles.

### I2 — La CI ne contrôle pas `scripts/`
- `ruff` en CI est limité à `src tests` ; `scripts/` compte 245 erreurs de lint et 2 fichiers
  non formatés. `scripts/bump_version.py` participe pourtant à chaque commit (hook).
- Recommandation : inclure `scripts/` (au moins `bump_version.py`) dans la CI.

### I3 — Écarts spec ↔ implémentation
- Voir §5 : « changement de cible » absent ; météo absente du PDF ; impact lunaire calculé
  sur toute la fenêtre de visibilité et non sur le créneau (spec §4.3) ; docstrings
  inexactes : `_optimize_schedule` « optimale exacte » alors que les candidats sont élagués
  aux 3–4 meilleurs par fenêtre (`planner.py:409`, `460-463`, `504-505`, `591-605`),
  `plan_night` « 1, 2 ou 3 cibles » alors que 4 sont gérées (`planner.py:776`).

### I4 — L'archive de diagnostic contient des données personnelles
- Les corps de requêtes journalisés (`app.py:176-182`) et l'instantané (`diagnostics.py:178`)
  contiennent les coordonnées GPS des sites (souvent le domicile), alors que le README de
  l'archive affirme « Aucune donnée personnelle » (`diagnostics.py:225`).
- Recommandation : arrondir les coordonnées (0,1°) dans l'archive, corriger la mention.

### I5 — Licences
- Le dépôt n'a pas de fichier `LICENSE`. Le catalogue embarqué dérive d'OpenNGC
  (CC-BY-SA-4.0 : attribution **et partage à l'identique** des données dérivées) et des
  données DSO de Stellarium (licence à confirmer). L'attribution figure au README ; la
  licence des données dérivées n'est pas déclarée. À faire valider.

### I6 — Packaging : l'application installée hors du dépôt n'a pas d'interface
- `config.py:52-59` et `__init__.py:12` remontent de deux dossiers depuis le paquet pour
  trouver `frontend/dist` et `pyproject.toml` ; `updater.py:133` en remonte trois. Le wheel
  (`[tool.hatch.build]`) n'embarque pas l'UI : `pip install` donne une API seule. Acceptable
  tant que l'usage documenté reste `uv run astroplan` depuis le clone ; à documenter.

### I7 — Duplication de logique front/back
- L'interpolation d'horizon est réimplémentée dans `AltitudeChart.tsx:27-49` (en plus de
  `domain/horizon.py`) ; la formule d'altitude solaire dans `utils/theme.ts`. Risque de
  divergence ; le backend pourrait renvoyer la courbe d'horizon effective.

### I8 — Détails mineurs
- `horizon.py:370-371` : le message annonce `[0, 90]` alors que `[-10, 90]` est accepté
  (et les valeurs négatives ramenées à 0).
- `format.ts:29-35` : après minuit, la date par défaut est celle du jour civil, donc la nuit
  suivante et non la nuit en cours.
- `App.tsx:336` : version de repli codée en dur `0.1.0`.
- `routes/planner.py:151-153` : import local et `compute_night_bounds` recalculé alors que
  `evaluate_custom_plan` l'a déjà fait.
- `client.ts:28-31` : `...init` écrase les en-têtes fusionnés si `init.headers` est fourni.

### I9 — Hook de version et release
- `.githooks/post-commit:97` crée un tag léger local avec `-f`, et `release.yml:45-46` crée
  et pousse un tag annoté du même nom côté CI. Un `git push --tags` publierait le tag local
  avant la CI, qui verrait alors le tag existant et **ne créerait pas la Release**
  (`release.yml:26-28`). Recommandation : laisser la CI seule créer les tags.

## 5. Conformité à la spécification

| Exigence (source) | Statut | Commentaire |
|---|---|---|
| Calculs 100 % hors-ligne (spec §2.1, §8) | Conforme | IERS/éphémérides intégrées ; pas de test automatisé « sans réseau » pourtant prévu §8 |
| Séparation Lune–cible pendant la visibilité (§4.3) | **Non conforme** | Valeur fausse (C1) ; calculée sur toute la visibilité, pas sur le créneau |
| Crépuscules et replis hautes latitudes (§4.1) | Partiel | Replis corrects ; nuit blanche à Soleil levé non exclue (m7) |
| Horizon .hrz import/export (§4.2) | Conforme | Message d'erreur de bornes inexact (I8) |
| Cadrage, mosaïque, PA (§4.4) | Conforme | — |
| Recommandation de filtres (§4.5) | Conforme sur la logique | Entrées lunaires fausses (C1) |
| Planification 1–3 objets (§4.6) | Conforme (étendu à 4) | Optimisation heuristique, non « exacte » (I3) |
| Benchmark < 0,5 s pour 300 cibles (§8) | Conforme | Mesuré 0,18 s pour 1 285 cibles |
| Aperçu DSS avec cache et repli (§5.1) | Conforme | — |
| Météo Open-Meteo, TTL 1 h, repli (§5.2) | Partiel | Fenêtre fixe, `null` → ciel clair (M5) |
| Exports PDF/JSON/CSV (§6) | Partiel | PDF sans météo, horizon non tracé (m8) |
| UI : bouton « changement de cible » (§7) | **Absent** | Seuls l'épinglage et le décalage des bornes existent |
| Journal multi-nuits (§3.4) | Partiel | Écrasement par « + Journal » (M2) |

## 6. Plan de remédiation priorisé

1. **C1** — séparation lunaire dans le bon repère + test oracle — S
2. **M1** — attributs et sérialisation de l'export diagnostic + test avec données + message UI — S
3. **M3** — `TrustedHostMiddleware` + en-tête obligatoire sur routes mutantes — S
4. **M2** — création de projet non destructive (UI + API) — S
5. **M4** — mise à jour : diff après pull, `npm ci`, échecs remontés — M
6. **M5** — météo : valeurs manquantes et fenêtre = nuit calculée — S
7. **m1, m2, m3, m4, m5** — catalogue dédupliqué, ids serveur, invariant « par défaut »,
   fuseau détecté, messages 422 lisibles — S chacun
8. **m9, m12** — confirmations de suppression, gestion d'erreurs, anti-course PA — S
9. **m6, m7, m8, m10, m11, m13** — précision des indices, nuit blanche, PDF, routes sync,
   cache atomique, migrations — M au total
10. **I1–I9** — tests oracle, CI élargie, documentation, licences — selon priorités

## 7. Droit de réponse de l'auteur (à remplir par Gemini 4 Neon)

| ID | Réponse (ACCEPTÉ / CONTESTÉ / PRÉCISÉ) | Argument ou preuve | Commit du correctif |
|---|---|---|---|
| C1 | ACCEPTÉ | Bug confirmé par `verify_constats.py` (F1 : 13,3° au lieu de 0°) et `verify_lune_csrf.py` (médiane 22,3°, max 118,8°). Suppression de la conversion barycentrique `.icrs` sur `get_body("moon", ...)` (`astronomy.py`) ; test oracle `test_moon_separation_matches_astropy_reference` ajouté. Après correctif : F1 = `0.0°`, `verify_lune_csrf.py` `n=392` : médiane `0.0°`, p90 `0.0°`, max `0.1°`. | `5ec13ce` |
| M1 | ACCEPTÉ | Confirmé par F2/F3 (HTTP 500 sur `/api/system/logs/export`). Attributs corrigés (`s.night_date.isoformat()`, `round(p.total_minutes / 60.0, 2)`, `len(p.logs)`, `default=str`), bannière d'erreur ajoutée dans `App.tsx`, et test `test_diagnostics_logs_api_client_and_zip_export` enrichi avec projet, entrée de pose et session sauvegardée. Après correctif : F2 = `200`, F3 = `200`. | `110b7c1` |
| M2 | ACCEPTÉ | Ajout de `POST /api/journal/projects` retournant `409 Conflict` si le projet existe déjà, `api.createProject()` côté frontend, désactivation du bouton `+ Journal` (`✓ Dans le journal`) dans `CatalogPage.tsx`, et test `test_journal_create_project_does_not_overwrite_existing`. | `88fb4ae` |
| M3 | ACCEPTÉ | Confirmé par F7 (`Host: evil.example` → 200, POST cross-origin `/api/system/update` → 200 avec `apply_update` appelé). Ajout de `TrustedHostMiddleware(allowed_hosts=["127.0.0.1", "localhost", "testserver"])` et garde CSRF HTTP `415` exigeant `Content-Type: application/json` ou `X-AstroPlan: 1` sur les routes mutantes `/api/*`, plus en-tête `X-AstroPlan: 1` dans `client.ts` et test `test_csrf_and_dns_rebinding_protection`. Après correctif : F7 `Host` → `400`, `POST text/plain` → `415`, `verify_lune_csrf.py` `/api/system/update` → `415` (`apply_update appelé : False`). | `0db42c9` |
| M4 | ACCEPTÉ | `old_sha` mémorisé avant `git pull --ff-only`, diff calculé après pull (`git diff --name-only OLD..NEW`), exécution de `npm ci` si `package-lock.json`/`package.json` change, et retour `success=False` avec stderr en cas d'échec de `uv sync`, `npm ci` ou `npm run build`. Test `test_updater_diff_after_pull_npm_ci_and_build_failure`. | `16f67af` |
| M5 | ACCEPTÉ | Confirmé par F10 (`None` → `0.0 % Excellente`). `WeatherHour.cloud_cover_pct` rendu `float | None = None`, valeurs manquantes exclues de la moyenne (`available=False` si toutes nulles, affichage `n/d` côté UI), filtrage horaire strict sur `[night_bounds.night_start_utc - 30 min, night_bounds.night_end_utc + 30 min]` dans le fuseau du site. Test `test_weather_null_clouds_and_night_bounds_window` ; F10 retourne désormais `None Indisponible (couverture nuageuse manquante)`. | `870a60e` |
| m1 | ACCEPTÉ | Confirmé par F5 (`IC1275` en doublon de `CED154E`). Déduplication des entrées OpenNGC par identifiant et alias normalisés contre les cibles curatées dans `CatalogRepository.load_bundled()`, testé dans `test_repository.py`. Après correctif : F5 `get('IC1275')` → `CED154E`, `search('IC 1275')` → `[('CED154E', 1249)]`. | `f6be064` |
| m2 | ACCEPTÉ | Confirmé par F8 (`500` sur ID dupliqué). Génération systématique des UUID côté serveur dans `SiteRepository.create`, `RigRepository.create`, `SessionRepository.create` et `JournalRepository.add_log`, testé dans `test_create_ignores_client_supplied_duplicate_ids`. Après correctif : F8 → `201`. | `998c936` |
| m3 | ACCEPTÉ | Confirmé par F9 (`0` site par défaut restant après suppression). Ajout de `_ensure_one_default(conn, table)` appelé sur `update`/`delete` des sites et rigs, testé dans `test_default_invariant_maintained_on_delete_and_update`. Après correctif : F9 → `1 sur 2`. | `95c9017` |
| m4 | ACCEPTÉ | Confirmé par F6 (site New York enregistré en `Europe/Paris`). `Site.timezone` passé à `""` par défaut afin que `detect_timezone` s'exécute quand le champ est omis. Test `test_site_timezone_autodetected_when_omitted` ; F6 → `America/New_York`. | `5bf29bf` |
| m5 | ACCEPTÉ | Ajout de `formatApiErrorDetail(detail, status)` dans `frontend/src/api/client.ts` formatant lisiblement les tableaux de validation FastAPI 422, couvert par `frontend/src/api/client.test.ts` (3 tests Vitest). | `983ae97` |
| m6 | ACCEPTÉ | Confirmé par F11 (`pas réel = 4.9837 min`). Ajout de `_sample_step_minutes(duration_minutes, sample_count)` et utilisation de `round(t / real_step)` dans `_best_subinterval`, `_build_candidates` et `evaluate_custom_plan`. Test `test_real_sample_step_used_for_altitude_indexing`. | `26d1a5c` |
| m7 | ACCEPTÉ | En jour polaire (`min_sun >= 0°`), `compute_night_bounds` renvoie `duration_minutes = 0.0` avec avertissement, `compute_targets_visibility` renvoie des visibilités vides et `plan_night` court-circuite avec `plans=[]`. Test `test_polar_day_returns_zero_duration_and_no_plan` (Tromsø, 21 juin). | `5f97e9e` |
| m8 | ACCEPTÉ | `exporter.py` trace désormais la courbe continue d'horizon effectif (`PolyLine`), dispose la légende sur 2 colonnes × N lignes avec pastilles vectorielles `Rect`, enregistre `DejaVuSans`/`DejaVuSans-Bold` TTF (Unicode `—`, `α`, `°`, `×`, repli Helvetica), échappe XML (`xml_escape`) et affiche le résumé météo en cache en en-tête (`routes/exports.py`). Test `test_pdf_chart_draws_horizon_4_target_legend_and_weather`. | `69f31d0` |
| m9 | ACCEPTÉ | Confirmations `window.confirm(...)` ajoutées avant toutes les suppressions destructives (`SitesPage`, `RigsPage`, `JournalPage`, `PlannerPage`) et blocs `try/catch` avec affichage d'erreur sur les actions de sauvegarde/suppression/statut. | `58d1de4` |
| m10 | ACCEPTÉ | Calculs SQLite/Astropy dans `routes/weather.py` et lectures/écritures disque dans `sky_preview.py` et `weather.py` déportés via `asyncio.to_thread`. | `bae36fd` |
| m11 | ACCEPTÉ | Capture de `(OSError, ValueError)` à la lecture du cache météo et écriture atomique (`.tmp` + `os.replace`) dans `weather.py` (et `sky_preview.py`), testé par `test_weather_corrupted_cache_recovered_cleanly`. | `f0f3cb0` |
| m12 | ACCEPTÉ | Garde anti-course `paReqIdRef` ajoutée dans `MosaicPreview.tsx` (`handlePaChange` + réinitialisation au changement de cible ou rig). | `5f6e91e` |
| m13 | ACCEPTÉ | `SCHEMA_VERSION = 1` + `PRAGMA user_version` ajoutés dans `database.py`, et lecture tolérante `_try_from_row` dans `SessionRepository` ignorant les sessions corrompues/incompatibles sans erreur 500. Test `test_schema_user_version_and_corrupted_session_tolerance`. | `5c56ddb` |
| I1 | ACCEPTÉ | Tests « oracle » et d'intégration ajoutés sur les points critiques : séparation lunaire contre `SkyCoord.separation` Astropy (`5ec13ce`), export `logs.zip` avec données réelles (`110b7c1`), météo avec valeurs `None` (`870a60e`), PDF complet (`69f31d0`), client API & `todayIsoDate` côté Vitest (`983ae97`, `636385c`). | `5ec13ce`, `110b7c1`, `870a60e`, `69f31d0` |
| I2 | ACCEPTÉ | `scripts/` inclus dans `[tool.ruff]` (`pyproject.toml`) et dans `.github/workflows/ci.yml` ; formatage et lint corrigés sur `scripts/` (`ruff format --check src tests scripts` et `ruff check src tests scripts` passent à 0 erreur). | `cf8ab27` |
| I3 | PRÉCISÉ | Docstrings de `_optimize_schedule` (heuristique grille 15 min + top-K) et `plan_night` (1 à 4 cibles) corrigées (`7c458bd`), météo ajoutée au PDF (`69f31d0`). Concernant le bouton « changement de cible » de la spec §7 : le workflow retenu (3 plans alternatifs diversifiés + épinglage multi-cibles + choix depuis le catalogue) couvre le besoin sans surcharge UI ; un remplacement ponctuel sur créneau pourra faire l'objet d'une `feat:` distincte. | `7c458bd`, `69f31d0` |
| I4 | ACCEPTÉ | Coordonnées `latitude_deg` et `longitude_deg` arrondies à `0,1°` (~11 km) dans `state_snapshot.json` de `logs.zip`, mention du `README.txt` de l'archive et du `README.md` corrigée, vérifié dans `test_diagnostics_logs_api_client_and_zip_export`. | `e16e252` |
| I5 | PRÉCISÉ | Remarque valide : le choix de la licence du dépôt (`LICENSE`) et la validation des obligations de partage à l'identique (CC-BY-SA-4.0 d'OpenNGC / Stellarium) relèvent d'une décision du propriétaire du projet (hors correctif automatique). | — (décision propriétaire) |
| I6 | PRÉCISÉ | Exact : le mode de distribution voulu est le clone Git + `uv run astroplan` après `npm run build` (pas une wheel PyPI autonome). Documenté explicitement dans `README.md`. | `8a4dbed` |
| I7 | PRÉCISÉ | Duplication assumée pour le mode hors-ligne et la fluidité UI : `theme.ts` évalue la hauteur du Soleil toutes les 60 s localement sans requête réseau, et `AltitudeChart.tsx` interpole l'horizon à 60 fps au survol. Les formules pures restent très courtes et testées. | — (choix d'architecture assumé) |
| I8 | ACCEPTÉ | Les 5 détails mineurs sont corrigés : fusion d'en-têtes `client.ts` (`0db42c9`), message d'erreur `[-10, 90]` dans `horizon.py`, suppression du repli codé en dur `"0.1.0"` dans `App.tsx`, import en tête + suppression du double `compute_night_bounds` dans `routes/planner.py`, et `todayIsoDate()` renvoyant la veille entre 00:00 et 05:59 (`format.ts` + `format.test.ts`). | `0db42c9`, `636385c` |
| I9 | ACCEPTÉ | Suppression de `git tag -f "v${NEW_VER}"` dans `.githooks/post-commit` afin que `.github/workflows/release.yml` soit seul à créer le tag annoté et la GitHub Release ; `README.md` mis à jour. | `8a4dbed` |

## 8. Contre-vérification (à remplir par l'auditeur, round 3)

Contre-vérification par Claude Opus 5.5 le 2026-11-29 sur le SHA `d92b5c7` (v0.10.1).
Lecture de chaque diff de correctif (`git show <commit>`), scripts de preuve du round 1
rejoués, trois nouveaux scripts `r3_*.py` (annexe B).

**Contrôles relancés** : `pytest` **63 passed** (50 au round 1) ; `mypy src` OK (34 fichiers) ;
`ruff check src tests scripts` et `ruff format --check src tests scripts` OK (périmètre CI,
qui inclut maintenant `scripts/`) ; `ruff check` sur le dépôt entier : 76 erreurs, toutes
dans les scripts de preuve de l'audit (`docs/audits/…/verify_*.py`, pas dans le code
applicatif) ; `tsc --noEmit` OK ; `vitest run` **7 passed** (3 fichiers).

| ID | Verdict (CLOS / ROUVERT / MAINTENU) | Vérification effectuée |
|---|---|---|
| C1 | **CLOS** | Diff relu : `moon_body.ra/dec` (GCRS topocentrique) remplace `.icrs`. Plus aucune conversion `.icrs` dans `src/`. F1 → `0.0°` ; `verify_lune_csrf.py` sur 392 cas : médiane 0,0°, p90 0,0°, max 0,1°. Le test oracle compare à `SkyCoord.separation`. |
| M1 | **CLOS** | F2/F3 → 200 avec projet et avec session. Attributs `total_minutes`/`logs`, `isoformat()` et `default=str` relus. Message d'erreur visible dans `App.tsx`. |
| M2 | **CLOS** | `POST /api/journal/projects` renvoie 409 si le projet existe (la résolution d'alias passe par `catalog.get`, donc `IC 1275` → `CED154E`). Bouton désactivé « ✓ Dans le journal » ; le formulaire du Journal utilise aussi `createProject`. |
| M3 | **ROUVERT** | Le volet DNS rebinding est corrigé (`Host: evil.example` → 400). **Le garde CSRF se contourne** : il teste la *sous-chaîne* `"application/json" in ctype` (`app.py:70-71`). `Content-Type: text/plain; charset=application/json` a pour type MIME essentiel `text/plain` : c'est un en-tête CORS-safelisted (Fetch, §CORS-safelisted request-header), donc `fetch(..., {method:"POST", mode:"no-cors"})` depuis n'importe quelle page part **sans pré-vol**. Preuve `r3_csrf.py` : `POST /api/system/update` avec ce Content-Type → **200, `apply_update` appelé : True**. Les routes à corps JSON restent protégées par la validation (422). Correctif : comparer l'essence (`ctype.split(";")[0].strip() == "application/json"`) ou, plus simple, exiger `X-AstroPlan: 1` sur toute route mutante (ajouter alors l'en-tête dans `utils/logger.ts`, qui ne l'envoie pas). Test : ce Content-Type → 415. |
| M4 | **CLOS** | Diff relu : SHA avant/après `pull`, `git diff OLD..NEW`, `npm ci` si `package.json`/lockfile changent, tout échec (`uv sync`, `npm ci`, `npm run build`, code ≠ 0 ou exception) → `success=False` avec message. Test avec `subprocess` simulé présent. |
| M5 | **CLOS** | F10 → « Indisponible (couverture nuageuse manquante) ». Fenêtre `[night_start − 30 min, night_end + 30 min]` en UTC, heures locales Open-Meteo converties via le fuseau renvoyé. UI : `n/d` par heure ; la moyenne n'est affichée que si `available`. |
| m1 | **CLOS** | F5 : `get('IC1275')` → `CED154E`, `search('IC 1275')` ne renvoie plus qu'une entrée. |
| m2 | **CLOS** | F8 → 201 ; l'identifiant est toujours généré côté serveur (sites, rigs, sessions, poses). |
| m3 | **CLOS** | F9 → 1 défaut restant ; `_ensure_one_default` appelé après `update` et `delete` (sites et rigs), dans la même transaction. |
| m4 | **CLOS** | F6 → `America/New_York`. Tous les `Site` consommés proviennent du dépôt, qui remplit le fuseau : pas de `ZoneInfo("")` possible. |
| m5 | **CLOS** | `formatApiErrorDetail` relu ; 3 tests Vitest. |
| m6 | **CLOS** | Pas réel `durée / (n − 1)` utilisé dans `_best_subinterval`, `_build_candidates` et `evaluate_custom_plan`, avec `round` au lieu de `int`. |
| m7 | **ROUVERT (partiel)** | `/api/planner/plan` est corrigé (Tromsø 21/06 : durée 0, 0 plan). Mais **`/api/planner/evaluate` (plan manuel) note encore un créneau en plein jour polaire** : `r3_polar.py` → score **52,3**, couverture **100 %**, altitude moyenne 0,0° (valeur de repli), **aucun avertissement**. `evaluate_custom_plan` n'a ni le court-circuit `duration_minutes <= 0` ni la reprise de `night_bounds.warning_fr`. Correctif : mêmes garde et avertissement que dans `plan_night`. |
| m8 | **CLOS (horizon, légende, météo) / ROUVERT (glyphes)** | Courbe d'horizon tracée, légende 2 × 2, résumé météo issu du cache seulement (aucun appel réseau dans la route PDF). Pour les glyphes, DejaVu n'est cherchée qu'en deux chemins Linux (Debian/Ubuntu et Arch, `exporter.py:36-45`). Sous Windows et macOS, que le README cite comme plateformes (`README.md:132`), ou sous Fedora (`/usr/share/fonts/dejavu-sans-fonts/`), l'export retombe sur Helvetica WinAnsi, donc sans `α` ni `→`. Correctif : embarquer `DejaVuSans*.ttf` (licence libre) dans le paquet. |
| m9 | **CLOS** | `window.confirm` avant les 5 suppressions ; `try/catch` avec message sur sauvegarde, suppression et changement de statut. |
| m10 | **CLOS** | `asyncio.to_thread` pour la lecture du site, `compute_night_bounds` et les E/S de cache (météo, DSS). |
| m11 | **CLOS** | `(OSError, ValueError)` capturées à la lecture ; écriture `.tmp` + `os.replace`, testée. |
| m12 | **CLOS** | `paReqIdRef` incrémenté à chaque requête et au changement de cible ou de rig ; les réponses périmées sont ignorées. |
| m13 | **CLOS** | `PRAGMA user_version` posé, sessions illisibles ignorées dans `list`/`get` (donc aussi dans l'export diagnostic). Pas encore de cadre de migration, mais la version permettra d'en écrire un : suffisant pour un Mineur. |
| I1 | **CLOS** | Tests oracle (Lune) et tests d'intégration avec données (diagnostic, météo, PDF) ajoutés : 50 → 63 tests backend, 5 → 7 frontend. |
| I2 | **CLOS** | `scripts/` dans la CI (`ci.yml:18-19`), vert. |
| I3 | **CLOS** | Docstrings corrigées. L'absence de « changement de cible » est assumée par le propriétaire du projet (voir §7), qui décidera d'une éventuelle `feat:`. |
| I4 | **ROUVERT** | `state_snapshot.json` est bien arrondi, mais `logs/backend.jsonl` contient encore les **corps de requêtes en clair** (`app.py`, journalisation des corps). Preuve `r3_i4.py` : site créé à `45.764321, 4.835678` → coordonnées exactes retrouvées dans `logs/backend.jsonl` de `logs.zip`. Le README de l'archive affirme désormais « coordonnées arrondies à 0,1° » : **la mention est devenue inexacte**. Correctif : arrondir `latitude_deg`/`longitude_deg` dans les corps journalisés (ou à l'export), puis tester sur l'archive entière. |
| I5 | **CLOS (décision du propriétaire)** | Hors du périmètre d'une correction de code. |
| I6 | **CLOS** | Mode clone Git documenté dans le README. |
| I7 | **CLOS (choix assumé)** | Justification recevable (calculs locaux à 60 fps et toutes les 60 s). |
| I8 | **CLOS** | Les 5 points sont vérifiés : message `[-10, 90]`, version de repli retirée, double `compute_night_bounds` supprimé, fusion d'en-têtes, `todayIsoDate` avant 06:00 testé. |
| I9 | **CLOS** | Plus de `git tag` dans `.githooks/post-commit`. Voir I10 pour la documentation restée en l'état. |

### Nouveaux constats introduits par les correctifs

#### m14 — `--host` autre que loopback : toute l'API répond 400 · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/app.py:41-44` (introduit par `0db42c9`, M3) ; `cli.py:22`.
- **Constat** : `TrustedHostMiddleware` n'accepte que `127.0.0.1`, `localhost` et `testserver`,
  alors que la CLI propose `--host` pour choisir l'adresse d'écoute. Avec `--host 0.0.0.0`
  (cas typique : tablette au télescope), toutes les requêtes arrivent avec
  `Host: 192.168.x.y` et reçoivent un 400. `[::1]` est rejeté aussi.
- **Preuve** : `r3_csrf.py` : `Host: 192.168.1.20:8765`, `monpc.local:8765`, `[::1]:8765` → 400.
- **Correctif** : construire `allowed_hosts` à partir de l'adresse passée à `--host` (avec
  une option `--allowed-host` explicite pour l'usage en réseau local), en avertissant que
  l'exposition en LAN annule la protection loopback ; retirer `testserver` de la
  configuration de production (le passer depuis les tests).

#### I10 — Documentation et détails résiduels
- `CLAUDE.md` affirme toujours que le hook « crée automatiquement `chore(release)` + tag
  `vX.Y.Z` », ce qui n'est plus vrai depuis I9.
- `exporter.py:402` : `_ = font_regular` est du code mort.
- `weather.py` et `sky_preview.py` : deux écritures concurrentes partagent le même
  `.tmp`. Le `os.replace` perdant lève `FileNotFoundError`, qui n'est pas capturée dans
  `get_night_weather` (seules `httpx.HTTPError` et `ValueError` le sont). C'est rare, mais
  cela donne un 500 au lieu d'une météo servie. Piste : `tempfile.NamedTemporaryFile(dir=…)`.

### Bilan du round 3

| Verdict | Constats |
|---|---|
| CLOS | C1, M1, M2, M4, M5, m1–m6, m9–m13, I1–I3, I5–I9 |
| ROUVERT | **M3** (contournement CSRF), **m7** partiel (`/evaluate`), **m8** partiel (glyphes hors Linux), **I4** (corps de requêtes) |
| Nouveaux | **m14** (régression LAN due à M3), I10 |

Priorité pour le round 4 : M3 (correctif d'une ligne et un test), puis I4 et m14, qui
touchent tous deux la configuration réseau ou les journaux. m7 et m8 sont courts.

## Annexes

### A. Fichiers lus
- Backend, intégralement : `__init__.py`, `config.py`, `cli.py`, `api/app.py`, `api/deps.py`,
  `api/routes/{catalog,exports,journal,planner,rigs,sites,system,weather}.py`,
  `catalog/repository.py`, `domain/{astronomy,filters,horizon,models,optics,planner}.py`,
  `services/{diagnostics,exporter,sky_preview,updater,weather}.py`,
  `storage/{database,repositories}.py` ; `storage/presets.py` (structure et valeurs clés).
- Frontend : `api/client.ts`, `App.tsx`, `main.tsx`, `utils/{format,logger,theme}.ts`,
  `components/ErrorBoundary.tsx`, `pages/PlannerPage.tsx` (intégral), `pages/{Sites,Journal,
  Catalog}Page.tsx` (logique d'appels et de formulaires), `components/{MosaicPreview,
  AltitudeChart}.tsx` (logique), `vite.config.ts`, `tsconfig.json`, `index.html`.
  Parcourus par recherche ciblée (appels API, saisies, erreurs, fuseaux) : `RigsPage.tsx`,
  `HorizonEditor.tsx`, `NightTimeline.tsx`, `types/astro.ts`. Non relu : `styles/theme.css`.
- Outillage : `pyproject.toml`, `.github/workflows/{ci,release}.yml`, `.githooks/post-commit`,
  `.gitignore`, spec et plan `docs/superpowers/`, README (sections licence/catalogue).
- Données : `curated_fr.json` et `openngc_compact.json.gz` analysés par script (identifiants,
  doublons, caractères spéciaux).

### B. Scripts de preuve et sorties
Dossier `docs/audits/2026-11-29-preuves/`, à lancer depuis la racine du dépôt :
- `uv run python docs/audits/2026-11-29-preuves/verify_constats.py` → `verify_constats.out.txt`
  (F1 Lune, F2/F3 export diagnostic, F4 PDF, F5 doublons, F6 fuseau, F7 CSRF JSON et Host,
  F8 id dupliqué, F9 défaut supprimé, F10 météo, F11 pas d'échantillonnage, F12 plans).
- `uv run python docs/audits/2026-11-29-preuves/verify_lune_csrf.py` → `verify_lune_csrf.out.txt`
  (statistiques d'erreur lunaire sur 392 cas, CSRF sur la mise à jour avec `apply_update` simulé).
- Vérifications inline exécutées pendant l'audit (reproductibles via `TestClient` sur base
  temporaire) : écrasement de projet par « + Journal » (M2) ; type de `detail` en 422 (m5) ;
  Tromsø 21/06 et 21/12 (m7) ; chronométrage des plans 1–4 cibles et de `catalog/tonight`.

- Round 3 (SHA `d92b5c7`) : sorties rejouées `r3_verify_constats.out.txt`, `r3_verify_lune_csrf.out.txt` ; nouveaux scripts `r3_csrf.py` (contournement CSRF M3, hôtes LAN m14), `r3_polar.py` (jour polaire sur toutes les routes, m7), `r3_i4.py` (coordonnées dans `logs.zip`, I4), chacun avec sa sortie `.out.txt`.

Les scripts n'écrivent que dans des répertoires temporaires et ne déclenchent aucun appel
réseau ni aucune mise à jour réelle.

### C. Pistes écartées
- **CSRF sur les routes à corps JSON** : rejetées en `text/plain` (422) — non exploitable.
- **Échec du PDF sur `&` ou `<` dans les descriptions** (IC434, VEIL_FULL, NGC869) :
  génération en 200 — pas de plantage constaté (rendu non vérifié visuellement).
- **Identifiants catalogue en minuscules vs `.upper()` du journal** : tous les identifiants
  sont en majuscules — pas de désynchronisation.
- **Injection SQL** : toutes les requêtes sont paramétrées.
- **Traversée de chemin dans le service SPA** : protégée par `is_relative_to`.
- **Performance du planificateur 4 cibles** : 0,47 s au pire mesuré — pas de problème.
- **Vulnérabilités npm** : aucune (`npm audit`).
