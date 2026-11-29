# Audit de code — AstroPlan (lots L1 à L7 & v0.10.2–v0.20.6)

| Champ | Valeur |
|---|---|
| Auteur du code | Claude Opus 5.5 |
| Auditeur | Gemini (Antigravity) |
| Date | 2026-11-29 |
| Dépôt / SHA audité | `/home/jp/PythonProject/AstroPlan` @ `a8008c3` (`d92b5c7..a8008c3`, v0.10.2 → v0.20.6 + docs) |
| Périmètre | Tout le code applicatif, tests, outillage, CI et documentation ajoutés ou modifiés depuis `d92b5c7` (lots L1–L7 « Est-ce que je sors ce soir ? », correctifs round 3, presets, lanceur macOS, manuel PDF) — Exclus : fichiers non modifiés antérieurs à `d92b5c7` (déjà audités au premier audit croisé), binaires de polices `.ttf` et `docs/manuel-utilisation.pdf`. |
| Round | 1 (audit initial) |

## 1. Synthèse exécutive

Les sept lots fonctionnels (météo détaillée, fenêtre dégagée, synthèse lunaire, 7 prochaines nuits, exigences par cible, saison favorable, aide à la création de site) et les durcissements de sécurité (CSRF MIME strict, `--host` LAN, police PDF embarquée) forment un ensemble architecturalement très propre, cohérent avec la spécification et bien couvert en tests unitaires (129 tests `pytest`, 27 tests `vitest`, 0 erreur `ruff`/`mypy`/`tsc`, 0 vulnérabilité `npm`).

Aucun défaut **Critique** silencieux n'a été relevé dans les calculs astronomiques de base. En revanche, **4 défauts Majeurs (tous confirmés)** affectent directement des parcours principaux ajoutés par ces lots :
1. **M1** : la validation HTML5 (`step="0.0001"` / `step="10"`) de `SitesPage` bloque l'enregistrement d'un site dès qu'il est rempli via « Rechercher une ville » ou « Ma position » (GPS).
2. **M2** : la protection de confidentialité des logs (`I4`) est silencieusement contournée pour tout site disposant d'un horizon réaliste (> 4 Ko), qui laisse fuiter les coordonnées GPS exactes en clair dans `backend.jsonl` et `logs.zip`.
3. **M3** : cocher « Planifier sur la fenêtre dégagée » puis cliquer une autre nuit dans « Les 7 prochaines nuits » envoie la fenêtre périmée de la nuit précédente et bloque le plan sur « aucun plan possible ».
4. **M4** : la fenêtre dégagée perd jusqu'à 29 min en début de nuit (`-30 min` au lieu de `-60 min`) et se coupe en deux la nuit du changement d'heure d'automne (doublon horaire `fold=0`).

Recommandation : corriger **M1 à M4** en priorité avant diffusion aux testeurs ; les 8 constats mineurs (`m1`–`m8`) fiabilisent les cas limites (jour polaire, saison des cibles circumpolaires, nuit lunaire à 0 min sans Lune, géocodage robuste, CLI `--host`).

| Gravité | Nombre | Dont CONFIRMÉ |
|---|---|---|
| Critique | 0 | 0 |
| Majeur | 4 | 4 |
| Mineur | 8 | 6 |
| Info | 4 | — |

## 2. Méthode et contrôles automatiques

- **Outils exécutés sur `a8008c3`** :
  - `uv run --extra dev ruff format --check src tests scripts` : **OK** (`63 files already formatted`, RC=0).
  - `uv run --extra dev ruff check src tests scripts` : **OK** (`All checks passed!`, RC=0).
  - `uv run --extra dev mypy src` : **OK** (`Success: no issues found in 39 source files`, RC=0).
  - `uv run --extra dev mypy scripts` : **ÉCHEC** (RC=2 — `scripts/advanced_targets.py: Source file found twice`, cf. **I2**).
  - `uv run --extra dev pytest -q` : **OK** (`129 passed, 22 warnings in 18.79s`, RC=0). Couverture non mesurée (`pytest-cov` non installé dans l'environnement).
  - `cd frontend && npm test` : **OK** (`4 passed (4), 27 passed (27)`, RC=0).
  - `cd frontend && npm run build` : **OK** (`tsc -b && vite build`, 54 modules, RC=0).
  - `cd frontend && npm audit --omit=dev` : **OK** (`found 0 vulnerabilities`, RC=0).
- **Lecture** : 100 % des fichiers applicatifs, scripts, CI et documentation modifiés ou ajoutés dans `d92b5c7..a8008c3` ont été lus dans l'ordre des dépendances (cf. Annexe A).
- **Preuves** : deux scripts autonomes (`verify_backend_constats.py` et `verify_sites_step_mismatch.html` exécuté dans Chromium headless) en Annexe B.
- **Limites de l'audit** :
  - Aucun appel réseau réel vers Open-Meteo ou OpenStreetMap n'a été lancé (tous les tests sont hors ligne avec `respx`).
  - L'UI React complète n'a pas été pilotée de bout en bout par Playwright (bibliothèque Python `playwright` absente du venv) ; la validation HTML5 `M1` a toutefois été exécutée directement dans le binaire Chromium installé, et `M3` a été prouvé par lecture exacte des effets React couplée à l'exécution réelle de la route API `/api/planner/plan`.

## 3. Points forts

- **Architecture domaine propre et fidèle à la spec** : calculs métier purs isolés dans `domain/night_summary.py`, `domain/requirements.py`, `domain/season.py` ; routes FastAPI minces et `asyncio.to_thread` respecté sur `/api/weather/week`.
- **Performance de `compute_season`** : vectorisation CIRS/ERA efficace (~1 s à froid sur les 1 285 cibles curées, très en deçà de l'objectif de 3 s ; cache mémoire instantané ensuite).
- **Durcissements issus du round 3 solides** : garde CSRF sur le type MIME essentiel exact (`_is_json_content_type`), police `DejaVuSans` embarquée dans le package avec sa licence (`LICENSE-DejaVu.txt`), détection proactive du décalage version UI / serveur (`isFrontendAheadOfServer` + écran « Redémarrage nécessaire »).
- **Chargement paresseux de Leaflet & respect de la vision nocturne** : la carte OSM n'est importée qu'au clic (`Promise.all([import("leaflet"), ...])`) et hérite automatiquement du filtre `#night-red` global en thème Nuit.
- **Qualité de la documentation** : `README.md` (confidentialité réseau claire) et `docs/manuel-utilisation.md` accessibles aux débutants.

## 4. Constats

### M1 — Validation HTML5 (`stepMismatch`) bloquant l'enregistrement d'un site après « Rechercher une ville » ou « Ma position » · Majeur · CONFIRMÉ
- **Localisation** : `frontend/src/pages/SitesPage.tsx:158-216`, `frontend/src/pages/SitesPage.tsx:299-326`
- **Constat** : Le formulaire `<form onSubmit={...}>` de la page Sites impose `step="0.0001"` sur `latitude_deg` et `longitude_deg`, et `step="10"` sur `elevation_m`. Or « Rechercher une ville » (`handlePickCity`) écrit directement les valeurs Open-Meteo à **5 décimales** (ex. `45.74846`, `4.84671`) et une altitude au mètre (`173`), et « Ma position » (`handleLocate`) écrit `Math.round(altitude)` (ex. `142`). Dès que ces valeurs ne tombent pas sur la grille `step` à partir de `min` ou de la valeur initiale (`200`), la validation native HTML5 refuse la soumission du formulaire.
- **Preuve / scénario** : Exécution de `docs/audits/2026-11-29-preuves-claude/verify_sites_step_mismatch.html` dans Chromium headless (attributs exacts de `SitesPage.tsx:299-326`, mise à jour dynamique par les coordonnées de Lyon issues de `tests/api/test_geocode.py:21-29`) :
  - `formValid: false`
  - `lat` (`45.74846`, `step="0.0001"`) → `stepMismatch: true` (*« Les deux valeurs valides les plus proches sont "45,7484" et "45,7485" »*)
  - `lon` (`4.84671`, `step="0.0001"`) → `stepMismatch: true`
  - `elev` (`defaultValue="200"`, `value="173"`, `step="10"`) → `stepMismatch: true` (*« Les deux valeurs valides les plus proches sont "170" et "180" »*)
- **Impact** : L'utilisateur qui crée ou modifie son site via les deux assistants principaux du lot L7 (« Rechercher une ville » ou « Ma position » avec altitude GPS) ne peut plus cliquer sur **Enregistrer** sans retaper manuellement ses coordonnées et son altitude.
- **Correctif recommandé** : Utiliser `step="any"` sur `latitude_deg`, `longitude_deg` et `elevation_m` dans `SitesPage.tsx` (comme déjà fait dans `RigsPage.tsx:324,334`). Optionnellement arrondir `elevation_m` à l'entier dans `handlePickCity`.
- **Test de non-régression** : Test Playwright (ou jsdom/Vitest) qui sélectionne Lyon (`45.74846`, `4.84671`, `173`) puis clique sur **Enregistrer** et vérifie que `form.checkValidity() === true` et que `POST /api/sites` est bien envoyé.

### M2 — Fuite des coordonnées GPS exactes dans `backend.jsonl` et `logs.zip` dès qu'un site a un horizon > 4 Ko ou des coordonnées en chaîne JSON · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/diagnostics.py:49-61`, `diagnostics.py:172-176`, `diagnostics.py:291-297`
- **Constat** : `log_http_request` tronque `request_body` à `MAX_BODY_CHARS = 4000` *avant* de passer le payload à `redact_personal_data`. Dès qu'un `POST /api/sites` ou `PUT /api/sites/{id}` inclut un profil d'horizon `.hrz` courant (~90 à 360 points, soit 4,5 à 15 Ko de JSON), `request_body[:4000]` est du JSON tronqué invalide : `json.loads` échoue (`ValueError`), et le repli `_redact_text` ne masque que les URLs `/api/sites/geocode?q=...`. Les champs `latitude_deg` et `longitude_deg` (situés en tête du JSON) sont alors enregistrés et exportés **en clair** dans `logs/backend.jsonl` de `logs.zip`. De même, si les coordonnées sont envoyées en chaîne JSON (`"45.123456"`, accepté par Pydantic), `isinstance(value, int | float)` échoue et la valeur reste en clair.
- **Preuve / scénario** : `uv run python docs/audits/2026-11-29-preuves-claude/verify_backend_constats.py` (section M2) :
  - Site avec horizon de 120 points (`5647 car. > 4000`), `latitude_deg: 48.856614`, `longitude_deg: 2.352222` → `48.856614 présent en clair dans logs.zip : True`, `2.352222 présent en clair dans logs.zip : True`.
  - Site avec `"latitude_deg": "45.123456"` → `45.123456 (chaîne JSON) en clair dans logs.zip : True`.
- **Impact** : Contournement silencieux de la garantie de confidentialité promise dans `README.md`, `docs/manuel-utilisation.md` et `README.txt` de l'archive (*« Dans tous les fichiers, logs compris, les coordonnées GPS sont arrondies à 0,1° »*), dans le cas d'usage le plus typique d'AstroPlan (un site avec horizon `.hrz`).
- **Correctif recommandé** : (1) Dans `log_http_request`, filtrer le JSON complet de `request_body` *avant* de tronquer à `MAX_BODY_CHARS` ; (2) dans `_redact_text`, ajouter une regex de sécurité remplaçant `"(latitude_deg|longitude_deg|latitude|longitude)"\s*:\s*"?-?\d+(?:\.\d+)?"?` par la valeur arrondie à 1 décimale (couvrant aussi les anciennes lignes tronquées déjà sur disque) ; (3) dans `redact_personal_data`, convertir/arrondir aussi les chaînes numériques sous `COORDINATE_KEYS`.
- **Test de non-régression** : Étendre `test_logs_archive_contains_no_exact_location` (`tests/services/test_diagnostics.py`) avec un `POST /api/sites` portant 120 points d'horizon (> 4 000 car.) et un `POST` avec coordonnées en chaîne JSON, et vérifier l'absence des coordonnées exactes sur disque et dans `logs.zip`.

### M3 — « Planifier sur la fenêtre dégagée » : changer de nuit envoie la fenêtre périmée de la nuit précédente et bloque le planning · Majeur · CONFIRMÉ
- **Localisation** : `frontend/src/pages/PlannerPage.tsx:120-185`
- **Constat** : Lorsque la case « Planifier sur la fenêtre dégagée » (`useClearWindow`) est cochée et que l'utilisateur clique une autre nuit dans « Les 7 prochaines nuits » (ou change la date), `useEffect([activeSiteId, activeRigId, nightDate, twilightMode])` lance immédiatement `runPlan()` avec l'état `weather` **non réinitialisé** de la nuit précédente. `clearWindow` contient donc les bornes UTC de la veille, qui sont envoyées avec la nouvelle `night_date`. Leur intersection avec la nouvelle nuit est vide : le backend renvoie `plans = []` et un avertissement *« La fenêtre dégagée ne laisse que 0 min de nuit : aucun plan possible »*. Lorsque la météo de la nouvelle nuit arrive quelques centaines de millisecondes plus tard, `weather` ne figure pas dans les dépendances de l'effet : le planning reste définitivement bloqué à vide jusqu'à un clic manuel sur « Planifier la soirée ».
- **Preuve / scénario** : Lecture de `PlannerPage.tsx:120-185` (aucun `setWeather(null)` sur changement de `nightDate`, `runPlan` utilise `clearWindow` de la clôture courante) + appel API correspondant dans `verify_backend_constats.py` (section M3) :
  - `POST /api/planner/plan` avec `night_date="2026-12-25"` et `window_start_utc="2026-12-24T22:00:00Z"`, `window_end_utc="2026-12-25T02:00:00Z"` → `plans=0, warnings=['La fenêtre dégagée ne laisse que 0 min de nuit (minimum 90 min par cible) : aucun plan possible.']`.
- **Impact** : L'enchaînement naturel entre les lots L1 et L3 (cocher « Planifier sur la fenêtre dégagée » puis comparer les nuits de la semaine en cliquant dessus) affiche systématiquement « aucun plan possible » même pour la meilleure nuit de la semaine.
- **Correctif recommandé** : Associer `weather` à sa clé `(siteId, nightDate, twilightMode)` (ou le réinitialiser à `null` dès que ces paramètres changent), ne jamais passer `window_start_utc/end_utc` si la météo ne correspond pas à la nuit courante, et relancer `runPlan()` automatiquement quand `useClearWindow` est coché et que la météo de la nouvelle nuit arrive (ou décocher `useClearWindow` au changement de date/site).
- **Test de non-régression** : Test UI / composant vérifiant que lors d'un changement de `nightDate` avec `useClearWindow = true`, `api.generatePlan` n'est jamais appelé avec les bornes `window_*` de la nuit précédente.

### M4 — Fenêtre dégagée (`parse_hourly` / `find_clear_window`) : jusqu'à 29 min perdues en début de nuit et coupure en deux au changement d'heure d'automne · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/weather.py:60-92`, `weather.py:277-293`, `frontend/src/components/WeatherGrid.tsx:52,64`
- **Constat** :
  1. `find_clear_window` traite chaque heure `h` comme l'intervalle `[h, h + 1 h[` (conforme à la spec §4.1). Pourtant, `parse_hourly:277` filtre les tranches par `dt_utc >= night_start_utc - 30 min`. Si la nuit commence entre `:31` et `:59` (ex. `18:31`), la tranche `18:00` (`[18:00, 19:00[`) est écartée alors qu'elle recouvre jusqu'à 29 min de nuit utile. Une éclaircie continue de 64 min (`18:31 → 19:35`) est ramenée à 35 min et rejetée (`None`).
  2. La nuit du passage à l'heure d'hiver (ex. 24→25 octobre 2026 en `Europe/Paris`), Open-Meteo renvoie deux fois `"2026-10-25T02:00"` (CEST puis CET). `dt.replace(tzinfo=tz_info)` conserve `fold=0` pour les deux occurrences, produisant deux entrées à `00:00 UTC` et aucune à `01:00 UTC`. Dans `find_clear_window:86`, le test `t == run_end` échoue sur le doublon puis sur le trou d'1 h, scindant en deux une nuit 100 % dégagée (et provoquant deux clés React identiques `key={h.time_local}` dans `WeatherGrid.tsx:52,64`).
- **Preuve / scénario** : `verify_backend_constats.py` (section M4) :
  - `M4a` : nuit claire `18:31 → 19:35` (64 min, `18h=0 %`, `19h=0 %`) → `hours=['2026-11-29T19:00', '2026-11-29T20:00']`, `clear_window=(None, None)` au lieu de `(18:31, 19:35)`.
  - `M4b` : nuit DST `24/10/2026` (100 % claire, `610.5 min`) → fenêtre trouvée `390.2 min` (`18:29 → 01:00 UTC`), soit **220 min perdues**.
- **Impact** : Fenêtre dégagée amputée de 1 à 29 min une nuit sur deux (et absente sur une éclaircie d'1 h en début de nuit), et tronquée de plus de 3 h 30 lors du passage à l'heure d'hiver.
- **Correctif recommandé** : Dans `parse_hourly`, filtrer par recouvrement réel de `[dt_utc, dt_utc + 1 h[` avec `[night_start_utc, night_end_utc]` (`dt_utc + 1 h > night_start_utc` et `dt_utc < night_end_utc`), et gérer les heures locales répétées (`seen_local` → `fold=1` sur la seconde occurrence). Dans `WeatherGrid.tsx`, utiliser `key={h.time_utc ?? h.time_local}`.
- **Test de non-régression** : Deux tests dans `tests/services/test_services.py` reproduisant `M4a` (`18:31 → 19:35` clair → fenêtre de 64 min) et `M4b` (nuit DST d'octobre 100 % claire → une seule fenêtre couvrant toute la nuit).

---

### m1 — `POST /api/planner/plan` renvoie HTTP 500 sur `window_start_utc` / `window_end_utc` naïf, et `coverage_pct` rapporte 100 % sur la fenêtre réduite · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:45-46`, `src/astroplan/domain/planner.py:782-792, 870`
- **Constat** : `ApiPlanRequest` accepte un `datetime` sans fuseau horaire (ex. `"2026-12-24T22:00:00"`), qui lève `TypeError: can't compare offset-naive and offset-aware datetimes` dans `_restrict_to_window` → HTTP 500. De plus, lorsqu'une fenêtre dégagée de 2 h est posée sur une nuit de 11 h 43, la réponse renvoie `night_bounds` sur la nuit entière (`702.7 min`) mais `coverage_pct: 100.0` (calculé sur les 120 min de la fenêtre), et si un seul des deux champs `window_start_utc` / `window_end_utc` est fourni, il est silencieusement ignoré.
- **Preuve / scénario** : `verify_backend_constats.py` (section m1) : `window naïf -> HTTP 500` ; fenêtre 2 h sur nuit de `702.7 min` → `slot=120.0 min, coverage_pct=100.0%` (ratio sur la nuit affichée : `17.1 %`).
- **Impact** : Crash 500 pour tout client API envoyant une date ISO sans `Z`, et pourcentage de couverture affiché à côté de la frise de nuit entière pouvant prêter à confusion (100 % pour 2 h sur 11 h 43).
- **Correctif recommandé** : Utiliser `AwareDatetime` (Pydantic) ou normaliser en UTC dans `PlanRequest` / `_restrict_to_window`, rejeter en 422 si une seule borne est fournie, et calculer `coverage_pct` par rapport à `display_bounds.duration_minutes` (ou préciser explicitement « Couverture de la fenêtre »).
- **Test de non-régression** : Test `TestClient` envoyant un `window_start_utc` naïf (attendu : 422 ou normalisation UTC sans 500).

### m2 — `compute_season` surestime la durée visible (+1 pas ≈ +20 min) et biaise `best_month` vers l'hiver pour les cibles hautes / circumpolaires · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/season.py:68-71, 90-100`
- **Constat** :
  1. `offsets = np.linspace(0.0, duration, n_steps)` comporte `n_steps` échantillons pour `n_steps - 1` intervalles de taille `step`. `visible.sum(axis=1) * step` ajoute donc **+1 pas complet (~20 min)** à chaque cible visible, ce qui produit des durées **supérieures à la durée totale de la nuit** (`197.8 min` pour une nuit de `178.0 min` en juin à 45,8° N sur **570/1 285 cibles**) et un biais médian de `+14.6 min` (max `+32.7 min`) par rapport à `compute_targets_visibility(step=1)`.
  2. `best_month` trie par `(minutes, max_alt)` : les nuits d'hiver étant 2 à 3 fois plus longues que celles d'été, les cibles circumpolaires ou à haute déclinaison estivales se voient attribuer **décembre** comme mois idéal alors qu'elles y culminent beaucoup plus bas : ex. **NGC 6543 (Nébuleuse de l'Œil de Chat, AD 17h58, Déc +66,6°)** obtient `best_month = 12` (`alt_max = 42.7°`) au lieu de juillet (`69.1°`). Sur les 1 285 cibles curées, **244** ont décembre comme meilleur mois contre **60** en juin.
- **Preuve / scénario** : `verify_backend_constats.py` (section m2) : résultats mesurés ci-dessus sur les 1 285 cibles curées pour Lyon (`45.764° N`).
- **Impact** : Des cibles proches du seuil `120 min` peuvent être classées favorables à tort (~100 min réelles), et l'indication « Meilleure période : décembre » sur des nébuleuses estivales hautes (NGC 6543, etc.) contredit la pratique astrophotographique.
- **Correctif recommandé** : Compter les segments entre échantillons (`((visible[:, :-1] & visible[:, 1:]).sum(axis=1) + 0.5 * (visible[:, :-1] ^ visible[:, 1:]).sum(axis=1)) * step`) pour borner la durée à `duration` et annuler le biais, et classer `best_month` par altitude moyenne/maximale nocturne (ou fraction de nuit visible × altitude) plutôt que la durée brute de la nuit d'hiver.
- **Test de non-régression** : Vérifier dans `tests/domain/test_season.py` que `minutes <= duration` pour toutes les cibles et que `NGC 6543` a son `best_month` en été (juin–août), pas en décembre.

### m3 — Météo et « 7 prochaines nuits » en jour polaire : un jour sans nuit (`0 min`) reçoit « Excellente » et peut être élu « Meilleure nuit » · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/weather.py:277-278`, `src/astroplan/services/week_ahead.py:53-63, 73-82`
- **Constat** : Quand `night_bounds.duration_minutes == 0.0` (jour polaire), `parse_hourly` applique quand même la marge `±30 min` autour de `night_start_utc == night_end_utc`, trouve 1 tranche horaire et renvoie `available=True, rating_fr="Excellente (ciel dégagé)"`. Lors d'une transition vers le jour polaire (ex. Tromsø du 19 au 25 mai), `_best_night` choisit ainsi un jour de Soleil de minuit (`0 min` de nuit, `0 %` nuages) comme `best_night_date` devant une vraie nuit (`240 min`, `5 %` nuages).
- **Preuve / scénario** : `verify_backend_constats.py` (section m3) : Tromsø `19–25/05/2026` → `best_night_date=2026-05-22 (dark=0.0 min, rating='Excellente (ciel dégagé)')`.
- **Impact** : Recommandation absurde aux hautes latitudes en été (propose une date sans nuit comme « Meilleure nuit »).
- **Correctif recommandé** : Dans `parse_hourly`, retourner `available=False` si `night_bounds.duration_minutes <= 0.0` ; dans `_best_night`, filtrer d'abord sur `n.night_bounds.duration_minutes > 0` (et renvoyer `None` si aucune des 7 nuits n'a de nuit).
- **Test de non-régression** : Test dans `tests/services/test_week_ahead.py` sur Tromsø 19–25 mai vérifiant que `best_night_date` a `duration_minutes > 0`.

### m4 — Synthèse lunaire (`night_summary`) : titre contradictoire quand la Lune (~50 %) est levée toute la nuit, et type `MIX` absent des recommandations · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/night_summary.py:152-158, 180-185`
- **Constat** :
  1. Si l'illumination est entre `15 %` et `60 %` et que la Lune reste levée **100 % de la nuit** (`moon_free_dark_minutes == 0`), la catégorie tombe dans `PARTIAL` et affiche *« Lune partielle : objets faibles pendant les heures sans Lune, bande étroite sinon »* alors qu'il y a **0 min sans Lune**.
  2. `favored_types` et `discouraged_types` utilisent `CLUSTER_TYPES`, `NARROWBAND_TYPES` et `BROADBAND_FAINT_TYPES`, mais aucun des trois ensembles ne contient `ObjectType.MIX` (M42 Grande Nébuleuse d'Orion, M20 Trifide…), qui n'apparaît donc jamais, même par Nouvelle Lune.
- **Preuve / scénario** : `verify_backend_constats.py` (section m4) :
  - Paris `2026-07-06` (`illum=58.5 %`, `moon_free=0.0 min`) et `2026-07-07` (`illum=47.7 %`, `moon_free=0.0 min`) → `category=PARTIAL`, titre promettant des « heures sans Lune ».
  - Nouvelle Lune `2026-12-09` → `MIX dans favored=False, discouraged=False`.
- **Impact** : Conseil incohérent sur certaines nuits d'été autour du quartier lunaire, et oubli des nébuleuses mixtes dans le bandeau.
- **Correctif recommandé** : Si `moon_free_dark_minutes <= 0` et `severity >= 0.4`, classer en `MOONLIT` (ou adapter le texte quand `moon_free == 0`), et inclure `ObjectType.MIX` dans `favored_types` (nuancé en bande étroite si `severity >= 0.4`).
- **Test de non-régression** : Deux tests dans `tests/domain/test_night_summary.py` (Lune à 55 % levée 100 % de la nuit ; présence de `ObjectType.MIX` en nuit noire).

### m5 — Filtre « Saison » du Catalogue masque silencieusement toutes les cibles OpenNGC non curées (3 887 objets) · Mineur · PROBABLE
- **Localisation** : `src/astroplan/api/routes/catalog.py:205`, `frontend/src/pages/CatalogPage.tsx:86-93, 130-143`
- **Constat** : `GET /api/catalog/season` ne renvoie que les 1 285 cibles curées. Côté UI, `CatalogPage.tsx:91` filtre avec `seasons?.[i.target.id]?.good_months.includes(seasonMonth) ?? false`. Dès qu'un filtre de saison est actif, toute cible OpenNGC (lorsque « Sélection astrophotographie » est décochée ou via une recherche texte) est évaluée à `false` et disparaît sans avertissement. De plus, pendant le chargement initial de `getSeason` (~1 s), `seasons` vaut `null` et la liste chute temporairement à 0 cible.
- **Preuve / scénario** : Lecture directe de `catalog.py:205` (`c.catalog.list_curated()`) et `CatalogPage.tsx:91` (`?? false`).
- **Impact** : Recherche d'un objet OpenNGC donnant « Aucune cible ne correspond à ces filtres » tant que le menu Saison n'est pas remis sur « Toutes saisons ».
- **Correctif recommandé** : Ne pas exclure les cibles absentes de `seasons` quand `seasons === null` (afficher un indicateur de chargement) et, pour les cibles OpenNGC hors-curaté, soit les laisser passer avec une mention « saison non calculée », soit étendre/calculer à la demande.
- **Test de non-régression** : Test unitaire Vitest sur le prédicat de filtrage saison (`seasons === null` ou cible absente de `seasons`).

### m6 — Géocodage (`GeocodingService.search`) : HTTP 500 sur réponse JSON inattendue d'Open-Meteo · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/geocoding.py:35-53`
- **Constat** : `payload.get("results")` lève `AttributeError` si Open-Meteo renvoie autre chose qu'un objet JSON (ex. une liste), et `float(raw["latitude"])` / `float(raw["longitude"])` sont hors du `try/except`, provoquant une erreur HTTP 500 non gérée au lieu d'ignorer l'entrée ou de renvoyer 503.
- **Preuve / scénario** : `verify_backend_constats.py` (section m6) : réponse JSON liste → `HTTP 500` ; `latitude: "bad"` → `HTTP 500`.
- **Impact** : Robustesse réduite face à une anomalie ou page d'erreur JSON d'un service tiers.
- **Correctif recommandé** : Vérifier `isinstance(payload, dict)` et `isinstance(raw, dict)`, et convertir latitude/longitude/altitude dans un `try/except (TypeError, ValueError)`.
- **Test de non-régression** : Ajouter ces deux cas simulés dans `tests/api/test_geocode.py`.

### m7 — `SiteMap.tsx` : clic au-delà de ±90° de latitude non borné et position initiale potentiellement périmée au chargement de Leaflet · Mineur · PROBABLE
- **Localisation** : `frontend/src/components/SiteMap.tsx:23, 32-46, 58-64`
- **Constat** : `wrapLongitude` normalise la longitude dans `[-180, 180)`, mais `e.latlng.lat` n'est pas borné à `[-90, 90]` : en vue dézoomée, un clic au-delà des pôles peut remplir une latitude invalide qui échouera ensuite en HTTP 422. Par ailleurs, `initial` est capturé au premier rendu : si l'utilisateur choisit une ville pendant le chargement asynchrone de Leaflet (`Promise.all`), le marqueur se place sur les anciennes coordonnées.
- **Preuve / scénario** : Lecture directe de `SiteMap.tsx:23, 32-46`.
- **Impact** : Cas limite de clic hors carte ou course au premier montage.
- **Correctif recommandé** : Borner la latitude à `Math.max(-90, Math.min(90, e.latlng.lat))` (ou `maxBounds` sur Leaflet) et lire les dernières coordonnées via une `ref` mise à jour à chaque rendu.
- **Test de non-régression** : Extraire et tester `clampLatitude` / `wrapLongitude` dans `format.test.ts`.

### m8 — CLI `--host` : suffixe `.local.local` sur macOS, URL invalide ouverte pour `0.0.0.0` / `::`, et `::1` absent en IPv6 · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/cli.py:32-47, 84-90`
- **Constat** :
  1. `f"{name}.local"` produit `"MacBook-Pro.local.local"` lorsque `socket.gethostname()` se termine déjà par `.local` (comportement par défaut sous macOS).
  2. `url = f"http://{args.host}:{args.port}"` ouvre `http://0.0.0.0:8765` (inaccessible dans les navigateurs Windows) ou `http://:::8765` (URL invalide pour `--host ::`), alors que le navigateur local devrait ouvrir `http://127.0.0.1:<port>` pour un hôte joker.
  3. En `--host ::`, `::1` n'est pas inclus dans `allowed_hosts`.
- **Preuve / scénario** : `verify_backend_constats.py` (section m8) : `hostname="MacBook-Pro.local"` → `['127.0.0.1', 'localhost', '192.168.1.10', 'MacBook-Pro.local', 'MacBook-Pro.local.local']`.
- **Impact** : Ouverture automatique du navigateur cassée sous Windows avec `--host 0.0.0.0` et sous tous les OS avec `--host ::`.
- **Correctif recommandé** : N'ajouter `.local` que si `not name.endswith(".local")` ; pour l'ouverture navigateur, remplacer `args.host in WILDCARD_HOSTS` par `"127.0.0.1"` (et encadrer les IPv6 entre `[...]`) ; ajouter `"::1"` si `listen_host == "::"`.
- **Test de non-régression** : Tests dans `tests/test_cli.py` pour `hostname="MacBook-Pro.local"`, `--host ::` et la construction de l'URL navigateur.

---

### I1 — `get_range_payload` renvoie `None` dès `J+9` au lieu de borner à `J+15`
- **Localisation** : `src/astroplan/services/weather.py:194-206`
- **Constat** : Pour `days = 8`, la garde `delta_days + days - 1 > 15` rejette entièrement l'appel dès `start = J+9` (`verify_backend_constats.py` : `payload=None`), alors que les nuits J+9 à J+14 sont disponibles chez Open-Meteo. Sans impact actuel dans `WeekAheadList` (toujours ancré sur `today`), mais utile si `/api/weather/week` est interrogé à une date future.

### I2 — `mypy scripts` échoue et `scripts/manuel_pdf.py` manque de gardes sur le Markdown
- **Localisation** : `scripts/advanced_targets.py`, `scripts/manuel_pdf.py:181-184, 215`
- **Constat** : `uv run --extra dev mypy scripts` échoue (RC=2, double nom de module `advanced_targets` vs `scripts.advanced_targets` — résoluble avec `--explicit-package-bases`). Dans `scripts/manuel_pdf.py`, la boucle `while not lines[i].strip().startswith("```")` (ligne 215) manque d'une garde `i < len(lines)` en cas de bloc de code non fermé, et `col_widths` divise par `sum(weights)` (échoue sur tableau à 1 colonne).

### I3 — `scripts/creer_raccourci_macos.sh` : heredoc non quoté pour `REPO_DIR` et port fixe
- **Localisation** : `scripts/creer_raccourci_macos.sh:16-36`
- **Constat** : `REPO_DIR` est interpolé dans un heredoc non quoté (`<<EOF`), ce qui exposerait le script généré à une mauvaise expansion si le chemin contenait `$`, `` ` `` ou `"`. Préférer `printf '%q' "${REPO_DIR}"` et supporter un port personnalisé éventuel.

### I4 — Calibrage des exigences galaxies (`requirements.py`) : M31 classée « Campagne (Bortle ≤ 4) »
- **Localisation** : `src/astroplan/domain/requirements.py:24-28`
- **Constat** : Malgré le recalibrage `23.0 / 24.0 mag/arcsec²`, **M31** (`mag 3.44`, `sb 23.63`) reste classée `RURAL` (`Bortle ≤ 4`) alors que **M51** (`mag 8.36`, `sb 22.9`) est `SUBURBAN` (`Bortle ≤ 7`). Un débutant en périurbain (Bortle 5–7) qui coche « Adaptées à mon ciel » voit disparaître la galaxie d'Andromède. Le mécanisme de surcharge `min_sky` dans le catalogue curé existe déjà et gagnerait à être renseigné pour quelques grands classiques (M31, M33…).

## 5. Conformité à la spécification

Référence : `docs/superpowers/specs/2026-11-29-pistes-tonightplan-design.md`.

| Exigence (source) | Statut | Commentaire |
|---|---|---|
| L1 : météo détaillée + `find_clear_window` (§4.1) | **Partiel** | Grille et variables conformes ; tranche initiale coupée entre `:31` et `:59` et rupture au DST d'automne (**M4**) |
| L1 : option planificateur décochée par défaut (§2, §4.1) | **Partiel** | Décochée par défaut, mais changement de nuit avec case cochée cassé par fenêtre périmée (**M3**) ; `window_*` naïf → 500 (**m1**) |
| L2 : synthèse lunaire `summarize_night` + bandeau (§4.2) | **Partiel** | Frise, verdicts et hors-ligne conformes ; titre contradictoire à 0 min sans Lune et type `MIX` absent (**m4**) |
| L3 : 7 prochaines nuits en 1 appel + hors-ligne (§4.3) | **Partiel** | 1 appel Open-Meteo + cache + hors-ligne conformes ; jour polaire peut être élu « Meilleure nuit » (**m3**) |
| L4 : exigences par cible + « Adaptées à mon ciel » + Journal (§4.5) | Conforme | Modèle, heuristique, surcharge catalogue et pré-remplissage Journal en place (calibrage M31 noté **I4**) |
| L5 : saison favorable < 3 s + cache mémoire + UI (§4.4) | **Partiel** | Performance (~1 s) et cache conformes ; surestimation +20 min et biais hiver sur `best_month` (**m2**), cibles OpenNGC masquées (**m5**) |
| L6 : badge Lune, Débutant, Direction, points cardinaux (§4.7) | Conforme | Implémenté et testé |
| L7 : GPS, recherche ville, carte OSM à la demande, ciel en mots (§4.6) | **Non conforme** | Enregistrement du site bloqué par HTML5 `stepMismatch` après recherche de ville ou GPS (**M1**) ; géocodage 500 sur JSON invalide (**m6**) ; clic carte ±90° non borné (**m7**) |
| Confidentialité des logs I4 (README & audit 1) | **Non conforme** | Coordonnées GPS exactes fuitées dès que le site a un horizon > 4 Ko ou des coordonnées en chaîne (**M2**) |

## 6. Plan de remédiation priorisé

1. **M1** — passer `step="any"` sur `latitude_deg`, `longitude_deg`, `elevation_m` dans `SitesPage.tsx` + test de soumission — effort **S**
2. **M2** — filtrer `request_body` avant troncature + regex de repli + chaînes numériques dans `diagnostics.py` — effort **S**
3. **M3** — associer `weather` à la clé de nuit dans `PlannerPage.tsx` et ne jamais envoyer une `clearWindow` périmée — effort **S**
4. **M4** — recouvrement exact `[h, h+1h[` + gestion `fold=1` (DST) dans `weather.py` + clé React `time_utc` — effort **S**
5. **m1** — `AwareDatetime` / normalisation UTC + validation des bornes dans `planner.py` — effort **S**
6. **m2** — intégration par intervalles dans `season.py` et critère `best_month` corrigé du biais hivernal — effort **S**
7. **m3, m4** — garde jour polaire dans `weather.py`/`week_ahead.py` ; titre sans Lune & `ObjectType.MIX` dans `night_summary.py` — effort **S**
8. **m5, m6, m7, m8** — filtre saison OpenNGC, robustesse JSON géocodage, clamp latitude `SiteMap`, URL/hostname CLI — effort **S** chacun
9. **I1–I4** — bornage `get_range_payload`, `mypy scripts` + `manuel_pdf.py`, `printf %q` macOS, surcharges `min_sky` (M31…) — selon priorités

## 7. Droit de réponse de l'auteur (à remplir par Claude Opus 5.5)

Round 2, 2026-11-29, Claude Opus 5.5, sur `13bf842` → `a53e245`. Chaque constat a d'abord été rejoué
(script de Gemini relancé, lecture du code, et **UI réelle compilée pilotée par Playwright/Chromium**
pour M1 et M3) avant d'être accepté. Preuves de la réponse : `docs/audits/2026-11-29-preuves-reponse-claude/`.

| ID | Réponse (ACCEPTÉ / CONTESTÉ / PRÉCISÉ) | Argument ou preuve | Commit du correctif |
|---|---|---|---|
| M1 | **PRÉCISÉ** (accepté, périmètre corrigé et élargi) | Reproduit dans l'UI réelle pour « Rechercher une ville » (lat/lon à 5 décimales). **Non reproduit** pour « Ma position » ni pour l'altitude : la page HTML de la preuve fige `defaultValue="200"`, alors que React synchronise l'attribut `value` d'un champ contrôlé, si bien que la base du `step` suit la valeur. **Nouveau cas du même défaut** : un `.hrz` à décimales (`12.5`, `359.5`) bloquait lui aussi l'enregistrement (`step={1}`, `max={359}`). Correctif : `step="any"` sur coordonnées, altitude et points d'horizon. Preuve avant/après : `m1_sites_ui.py` / `.out.txt` (4 scénarios). | `fc7eb4a` |
| M2 | **ACCEPTÉ** | Reproduit. Filtrage du corps avant troncature, repli regex sur un JSON illisible (y compris les lignes anciennes déjà sur disque), arrondi des coordonnées en chaîne. Test `test_logs_redact_coordinates_in_long_bodies_and_numeric_strings` (échoue avant, passe après). Script de Gemini : 4 × `False`. | `7ef58d2` |
| M3 | **ACCEPTÉ** | Reproduit dans l'UI réelle (`m3_planner_ui.py` : fenêtre du 02/12 envoyée pour la nuit du 03/12, écran « aucun plan possible »). La météo est désormais rattachée à sa clé (site, nuit, crépuscule) ; avec la case cochée, le recalcul automatique attend la météo de la nouvelle nuit. Après correctif : fenêtre du 03/12, plan affiché. | `7e697f6` |
| M4 | **PRÉCISÉ** (M4a accepté ; M4b : mécanisme contesté, défaut réel voisin corrigé) | **M4a** reproduit et corrigé (heure gardée si `[h, h+1 h[` recoupe la nuit ; test `test_parse_hourly_keeps_hour_overlapping_night_start`). **M4b** : l'API réelle **ne renvoie pas** de `02:00` dupliqué. Elle étiquette toute la série avec un décalage **fixe** `utc_offset_seconds` (requête réelle : 48 h sur le 24-25/10, `GMT+1`, cf. `m4b_open_meteo_reel.out.txt`). Le payload de la preuve de Gemini (doublon, sans `utc_offset_seconds`) ne correspond donc pas à l'API. Le défaut réel est autre : relire les heures avec `ZoneInfo` décale d'1 h les nuits situées de l'autre côté d'un changement d'heure (prévisions à 16 jours) et crée un trou la nuit du changement. Correctif : conversion par `utc_offset_seconds` (test `test_parse_hourly_uses_open_meteo_fixed_utc_offset`). Grille : heure affichée et clé React tirées de `time_utc`. La sortie M4b du script de Gemini reste à 390 min : c'est attendu, son payload passe par le repli sans `utc_offset_seconds`. | `8478313` |
| m1 | **ACCEPTÉ** | 500 → 422 (`AwareDatetime`) ; les deux bornes sont exigées ensemble (422 sinon). `coverage_pct` reste calculé sur la fenêtre planifiable (c'est la sémantique voulue), mais le badge affiche désormais « Couverture de la fenêtre dégagée ». Test `test_plan_api_rejects_naive_or_half_clear_window`. | `d84ed90` |
| m2 | **PRÉCISÉ** (1 accepté ; 2 conforme à la spec, **arbitrage demandé**) | **1.** Accepté : intégration par intervalles. Script de Gemini : 0/1 285 cibles au-delà de la nuit, biais médian +0,0 min (contre +14,6). **2.** `best_month` = maximum de minutes visibles, exactement la règle de la spec §4.4. Pour NGC 6543, décembre offre réellement plus de temps de pose (nuit entière à 22–43°) que juillet (≈ 3 h à 69°). C'est un choix de critère, pas un bug : changer la règle (altitude, ou minutes au-dessus d'un seuil plus haut) modifie la spec, donc la décision revient à l'arbitre humain. | `7353ca9` (point 1) |
| m3 | **ACCEPTÉ** | `parse_hourly` renvoie « indisponible » quand la nuit noire dure 0 min ; `_best_night` écarte ces jours. Script de Gemini : meilleure nuit = 21/05 (240 min). Test `test_week_ahead_never_elects_a_night_without_darkness`. | `6dade02` |
| m4 | **ACCEPTÉ** (catégorie inchangée) | La catégorie `PARTIAL` suit les seuils de la spec §4.2 : seul le titre trompait. Titre dédié « Lune partielle levée toute la nuit… » ; `MIX` ajouté aux types conseillés quand la sévérité < 0,4. Deux tests dans `test_night_summary.py`. | `c7ca0c3` |
| m5 | **ACCEPTÉ** | Le prédicat `matchesSeason` laisse passer les cibles sans saison calculée (OpenNGC hors curé) et toute la liste pendant le chargement ; test Vitest. | `10d46f5` |
| m6 | **ACCEPTÉ** | Réponse non-objet → 503 ; entrée invalide ignorée (y compris l'altitude non numérique, qui levait elle aussi une `ValidationError`). Test `test_geocode_unexpected_payload_never_500`. | `5736f71` |
| m7 | **ACCEPTÉ** | `normalizeMapClick` (latitude bornée, longitude repliée, arrondi), testé ; la carte s'ouvre sur les coordonnées courantes (`ref` mise à jour à chaque rendu). | `56c885a` |
| m8 | **ACCEPTÉ** (précision sur `::1`) | Plus de `.local.local` ; `browser_url` ouvre `127.0.0.1` pour un hôte joker et met l'IPv6 entre crochets. Précision : Starlette compare l'hôte IPv6 **avec ses crochets** : la valeur ajoutée est donc `[::1]` (et non `::1`, qui n'aurait jamais correspondu), vérifiée par une requête `Host: [::1]:8765` → 200. 3 tests dans `test_cli.py`. | `e7ef67d` |
| I1 | **PRÉCISÉ** (pas de correctif) | Exact, mais le seul appelant (`/api/weather/week`) part toujours d'aujourd'hui. Borner silencieusement renverrait une semaine tronquée sans le dire : à reprendre seulement si un appelant à date future apparaît. | — |
| I2 | **PRÉCISÉ** | Garde `i < len(lines)` ajoutée (bloc de code non fermé). **Contesté** pour `col_widths` à 1 colonne : le générateur sur `weights` vide n'évalue jamais la division (exécuté : `[36.0]`). `mypy scripts` n'entre pas dans le périmètre du projet (la CI lance `mypy src`). Avec `--explicit-package-bases`, les erreurs restantes viennent des stubs `fpdf` et de `build_catalog.py`, antérieur à `d92b5c7`. | `040789b` |
| I3 | **ACCEPTÉ** (port : PRÉCISÉ) | Chemin échappé avec `printf %q`, vérifié avec un dossier dont le nom contient un espace, `$`, des guillemets et des backticks (le lanceur généré passe `bash -n` et `cd` aboutit). Le port fixe 8765 est volontaire : c'est celui de `uv run astroplan` lancé par le raccourci. | `02ed26c` |
| I4 | **ACCEPTÉ** | Surcharge `min_sky: SUBURBAN` pour M31 dans `CURATED_OVERRIDES` et `curated_fr.json` ; `build_catalog.py` propage désormais `min_sky`. Test `test_andromeda_is_reachable_from_suburban_sky`. | `a53e245` |

**Arbitrage humain (m2, point 2), 2026-11-29** : l'utilisateur retient le **critère d'altitude** pour le
mois idéal. Spec §4.4 amendée ; correctif planifié dans
`docs/superpowers/plans/2026-11-29-saison-mois-ideal-altitude-plan.md` (pas encore implémenté).

**Contrôles sur `a53e245`** : `ruff format --check` OK (63 fichiers), `ruff check` OK, `mypy src` OK (39 fichiers),
`pytest` **142 passed** (129 + 13 tests de non-régression), `vitest` **30 passed** (27 + 3), `npm run build` OK,
`npm audit --omit=dev` 0 vulnérabilité. Script de Gemini rejoué : `verify_backend_constats.apres.out.txt`.

## 8. Contre-vérification (à remplir par l'auditeur, round 3)

Round 3, 2026-11-29, Gemini (Antigravity), sur `543ed72` (v0.20.7 + arbitrage `m2`). Chaque correctif a été relu ligne à ligne, les scripts de preuve rejoués (`verify_backend_constats.py`, `r3_verify_m8_m4b.py`) et toute la suite d'outils relancée (`ruff format --check` 63 fichiers OK, `ruff check` OK, `mypy src` 39 fichiers OK, `pytest` **142 passed**, `vitest` **30 passed**, `npm run build` OK — aucune régression).

| ID | Verdict (CLOS / ROUVERT / MAINTENU) | Vérification effectuée |
|---|---|---|
| M1 | **CLOS** | Correctif `fc7eb4a` relu (`step="any"` sur lat/lon/altitude/horizon + `max={359.999}`) et preuve Playwright `m1_sites_ui.out.txt` vérifiée (4/4 scénarios `POST /api/sites envoyé : True`, 0 champ invalide). La précision sur le comportement contrôlé de React (altitude/GPS) est fondée ; le cas bonus `.hrz` décimal repéré par l'auteur est couvert. |
| M2 | **CLOS** | Correctif `7ef58d2` relu (filtrage avant troncature, repli `_COORDINATE_TEXT_RE`, `_as_coordinate` pour les chaînes numériques). `verify_backend_constats.py` rejoué sur `543ed72` : `4 × False` (aucune fuite sur horizon 120 pts > 4 Ko ni sur coordonnées en chaîne). |
| M3 | **CLOS** | Correctif `7e697f6` relu (`weatherState` indexé par `(site, date, twilight)`, `planGateOpen = !useClearWindow || weatherReady`, repli propre en cas d'erreur réseau) et preuve Playwright `m3_planner_ui.out.txt` vérifiée (fenêtre du 03/12 envoyée, plan affiché). |
| M4 | **CLOS** | Correctif `8478313` relu. **M4a** vérifié par `verify_backend_constats.py` (`18:31 → 19:35` → `clear_window=(18:31, 19:35)`). **M4b** : la contestation sur le format réel d'Open-Meteo (`m4b_open_meteo_reel.out.txt`, décalage fixe `utc_offset_seconds`, aucun doublon `02:00`) est fondée (mécanisme initial retiré) ; le défaut réel voisin (`utc_offset_seconds` + clé React `time_utc`) est vérifié par `r3_verify_m8_m4b.py` (`610.5 min / 610.5 min`). |
| m1 | **CLOS** | Correctif `d84ed90` relu (`AwareDatetime`, validateur des deux bornes ensemble, badge « Couverture de la fenêtre dégagée »). `verify_backend_constats.py` rejoué : `window` naïf → `HTTP 422`. |
| m2 | **CLOS** | **Point 1 CLOS** (`7353ca9`) : `0/1285` cibles au-delà de la nuit (`max = 178.0 min`), biais médian `+0.0 min`. **Point 2 CLOS** (`8f6563a`, suite à l'arbitrage humain) : `best_month` maximise l'altitude maximale dans la nuit noire (tolérance `ALTITUDE_TIE_TOLERANCE_DEG = 1.0°` pour lisser le pas de 20 min au transit), départagée par les minutes visibles. Vérifié sur `8f6563a` : `NGC6543 -> best_month=8 (68.3°)`, `M42 -> 12 (38.9°)`, `M31 -> 11 (85.6°)`, `143 passed`. |
| m3 | **CLOS** | Correctif `6dade02` relu (`parse_hourly` renvoie `available=False` si `duration_minutes <= 0`, `_best_night` filtre sur `duration_minutes > 0`). `verify_backend_constats.py` rejoué : Tromsø 19–25/05 → `best_night_date=2026-05-21 (dark=240.0 min)`. |
| m4 | **CLOS** | Correctif `c7ca0c3` relu ; `verify_backend_constats.py` rejoué : titre dédié « Lune partielle levée toute la nuit… » les 6 et 7/07/2026, et `MIX dans favored=True` par Nouvelle Lune. |
| m5 | **CLOS** | Correctif `10d46f5` relu (`matchesSeason` dans `format.ts` et `CatalogPage.tsx`) : cibles OpenNGC sans saison et liste pendant le chargement préservées, couvert par Vitest. |
| m6 | **CLOS** | Correctif `5736f71` relu ; `verify_backend_constats.py` rejoué : JSON liste → `HTTP 503`, latitude texte → `HTTP 200` (entrée invalide ignorée). *(Note : vérifier aussi `isinstance(payload.get("results"), list)` pour couvrir `{"results": 123}`.)* |
| m7 | **CLOS** | Correctif `56c885a` relu (`normalizeMapClick` + ref `latest` dans `SiteMap.tsx`), couvert par Vitest. |
| m8 | **ROUVERT** | Partiel (`e7ef67d`) : `.local.local`, `browser_url` et `--host ::` sont corrigés. **Mais** la branche `elif listen_host not in hosts: hosts.append(listen_host)` n'encadre pas une IPv6 explicite entre crochets : avec `--host ::1`, `browser_url` ouvre `http://[::1]:8765`, qui est rejeté en **`HTTP 400`** par `TrustedHostMiddleware` (prouvé dans `r3_verify_m8_m4b.py` : `allowed_hosts=['127.0.0.1', 'localhost', '::1']`, `Host [::1]:8765 -> HTTP 400`). Même remarque pour `--allowed-host` IPv6 sans crochets. |
| I1 | **CLOS** | Précision acceptée : pas de correctif nécessaire tant qu'aucun appelant à date future n'existe. |
| I2 | **CLOS** | Garde `i < len(lines)` vérifiée (`040789b`). **Retrait explicite** de la remarque sur `col_widths` à 1 colonne : contestation fondée (le générateur sur `weights` vide n'évalue pas `sum(weights)`). |
| I3 | **CLOS** | Correctif `02ed26c` (`printf '%q'`) vérifié sur un dossier contenant espace, `$`, `"` et backticks (`bash -n` OK). |
| I4 | **CLOS** | Correctif `a53e245` relu (`build_catalog.py` + `curated_fr.json`) ; `verify_backend_constats.py` rejoué : `M31 -> SUBURBAN (Bortle <= 7)`. |

## Annexes

### A. Fichiers lus

- **Spécification & plan** : `docs/superpowers/specs/2026-11-29-pistes-tonightplan-design.md`, `docs/superpowers/plans/2026-11-29-pistes-tonightplan-plan.md`, `README.md`, `CLAUDE.md`, `docs/manuel-utilisation.md`, `docs/audits/audit-state.json`.
- **Backend — CLI & Domaine** : `src/astroplan/cli.py`, `src/astroplan/domain/models.py` (diff), `src/astroplan/domain/astronomy.py`, `src/astroplan/domain/filters.py`, `src/astroplan/domain/night_summary.py`, `src/astroplan/domain/requirements.py`, `src/astroplan/domain/season.py`, `src/astroplan/domain/planner.py` (diff), `src/astroplan/storage/presets.py` (diff).
- **Backend — Services & API** : `src/astroplan/services/weather.py`, `src/astroplan/services/week_ahead.py`, `src/astroplan/services/geocoding.py`, `src/astroplan/services/diagnostics.py`, `src/astroplan/services/exporter.py` (diff), `src/astroplan/api/app.py`, `src/astroplan/api/deps.py`, `src/astroplan/api/routes/catalog.py`, `src/astroplan/api/routes/planner.py`, `src/astroplan/api/routes/sites.py`, `src/astroplan/api/routes/weather.py`.
- **Frontend** : `frontend/package.json` (diff), `frontend/vite.config.ts` (diff), `frontend/src/types/astro.ts` (diff), `frontend/src/api/client.ts` (diff), `frontend/src/utils/format.ts`, `frontend/src/utils/weather.ts`, `frontend/src/components/NightSummaryBanner.tsx`, `frontend/src/components/WeatherGrid.tsx`, `frontend/src/components/WeekAheadList.tsx`, `frontend/src/components/SiteMap.tsx`, `frontend/src/components/NumberInput.tsx`, `frontend/src/components/AltitudeChart.tsx` (diff), `frontend/src/App.tsx`, `frontend/src/pages/PlannerPage.tsx`, `frontend/src/pages/CatalogPage.tsx`, `frontend/src/pages/SitesPage.tsx`, `frontend/src/pages/JournalPage.tsx`, `frontend/src/pages/RigsPage.tsx` (diff), `frontend/src/styles/theme.css` (diff).
- **Tests & outillage** : `tests/domain/test_night_summary.py`, `tests/domain/test_requirements.py`, `tests/domain/test_season.py`, `tests/services/test_week_ahead.py`, `tests/services/test_diagnostics.py` (diff), `tests/api/test_geocode.py`, `tests/api/test_api.py` (diff), `tests/test_cli.py`, `scripts/creer_raccourci_macos.sh`, `scripts/manuel_pdf.py`, `.github/workflows/release.yml`.

### B. Scripts de preuve et sorties

- `docs/audits/2026-11-29-preuves-claude/verify_backend_constats.py` — sortie enregistrée dans `docs/audits/2026-11-29-preuves-claude/verify_backend_constats.out.txt` (prouve **M2**, **M3** côté API, **M4**, **m1**, **m2**, **m3**, **m4**, **m6**, **m8**, **I1**, **I4**).
- `docs/audits/2026-11-29-preuves-claude/verify_sites_step_mismatch.html` — sortie Chromium headless enregistrée dans `docs/audits/2026-11-29-preuves-claude/verify_sites_step_mismatch.out.txt` (prouve **M1**).

### C. Pistes écartées

- **Clé de cache `season_cache` sans `timezone`** (`routes/catalog.py:192-201`) : vérifié dans `domain/astronomy.py:89-91` ; `compute_night_bounds` ancre le midi solaire sur `longitude_deg / 15.0` et ne dépend pas de `site.timezone`. Pas de bug.
- **Validation `step="0.01"` sur `RigsPage.tsx`** : vérifié par script sur tous les préréglages (`TELESCOPE_PRESETS`, `CAMERA_PRESETS`, `SMART_TELESCOPE_PRESETS`) ; aucune valeur n'a plus de 2 décimales.
- **Tuiles Leaflet blanches en thème Nuit** : vérifié dans `frontend/src/styles/theme.css:108` ; `filter: url(#night-red)` est posé sur `html[data-theme="night"]`, couvrant toute la page dont Leaflet.
- **Altitude négative (ex. Mer Morte `-400 m`) retournée par le géocodage** : vérifié sur le modèle `Site` (`elevation_m=-400.0` accepté sans erreur).
- **Méthode `DELETE` absente de la garde CSRF explicite (`app.py:88`)** : en navigateur, `DELETE` n'est pas une requête CORS « simple » et impose un pré-vol `OPTIONS` ; protégé par `CORSMiddleware`.
- **Garde CSRF `_is_json_content_type`** : l'extraction `split(";", 1)[0].strip().lower() == "application/json"` bloque bien `text/plain; charset=application/json`.
