# Audit de code — AstroPlan (v0.58.0)

| Champ | Valeur |
|---|---|
| Auteur du code | Claude Code (Anthropic) |
| Auditeur | Gemini (Antigravity) |
| Date | 2026-12-19 |
| Dépôt / SHA audité | `/home/jp/PythonProject/AstroPlan` @ `81b70ea` (`81b70eacd8ccab4b6f44081f3929f8dd16e590e4`, `v0.58.0`) |
| Périmètre | Backend Python (`src/astroplan/`), frontend web (`frontend/src/`), application mobile Android/Pyodide (`mobile/src/`, `mobile/android/`), CI/CD, scripts de build et empaquetage — Exclus : fichiers de données brutes de catalogues (`*.json.gz`), polices binaires, `docs/superpowers/` et audits antérieurs |
| Round | 1 (audit initial) |

## 1. Synthèse exécutive

AstroPlan v0.58.0 est une application riche, bien structurée et globalement fiable : les 451 tests automatisés (235 Python, 109 frontend, 107 mobile) passent tous, et la vérification indépendante contre Astropy confirme une précision remarquable du moteur d'éphémérides (erreur maximale de 18,6″ sur 1 776 points sans réfraction côté backend ; ≤ 0,011° pour le Soleil et la Polaire, ≤ 0,36° pour la Lune côté client).

L'audit met toutefois en évidence **1 défaut critique** et **6 défauts majeurs** qui affectent directement la justesse terrain ou la robustesse :
1. **C1 (Critique)** — Inversion Est/Ouest du signe de `dx` dans `_gnomonic_offset_to_radec` (`src/astroplan/domain/optics.py:93-94`) : les coordonnées AD/Déc J2000 des panneaux de mosaïque (`P1..Pn`) exportées (écran, CSV, JSON, PDF) sont en miroir par rapport à la carte du ciel affichée (jusqu'à 109,7′ d'erreur sur M31/S50, et inversion Nord↔Sud de 85,8′ sur NGC7000 à PA=90°).
2. **M1 (Majeur)** — En mode 4 cibles, `_optimize_schedule` ne conserve que les 3 meilleures cibles par tranche (`k = 3 < 4`) : lorsque 3 mêmes cibles dominent la nuit, la planification à 4 cibles échoue (`0 plan`) même avec 698 candidats valides du catalogue réel.
3. **M2 & M3 (Majeurs)** — En 1 panneau, le choix automatique de rotation aligne le grand axe de la cible sur le **petit** côté du capteur (`key = (total, -fill)`), et l'API accepte `Infinity`/`NaN` sur `Rig` et `import-config`, corrompant durablement SQLite (HTTP 500 persistants sur la planification).

**Recommandation** : **corriger C1 avant tout usage de mosaïques sur le terrain**, puis traiter M1–M6 avant la prochaine release majeure.

| Gravité | Nombre | Dont CONFIRMÉ |
|---|---|---|
| Critique | 1 | 1 |
| Majeur | 6 | 6 |
| Mineur | 11 | 9 |
| Info | 4 | — |

## 2. Méthode et contrôles automatiques

### Contrôles automatiques exécutés sur `81b70ea`
| Outil / commande | Périmètre | Résultat |
|---|---|---|
| `uv run --extra dev ruff format --check src tests scripts` | 78 fichiers Python | **PASS** (RC=0) |
| `uv run --extra dev ruff check src tests scripts` | 78 fichiers Python | **PASS** (RC=0) |
| `uv run --extra dev mypy src` | 42 fichiers (`src/`) | **PASS** (RC=0) |
| `uv run --extra dev mypy --explicit-package-bases src tests scripts` | 78 fichiers (`src/`, `tests/`, `scripts/`) | **FAIL** : 33 erreurs dans 12 fichiers (cf. `I2`) |
| `uv run --extra dev pytest -q` | Suite backend | **PASS** : `235 passed, 22 warnings in 38.16s` |
| `cd frontend && npm test && npm run build` | Suite web + build Vite | **PASS** : `17 test files, 109 passed`, build OK |
| `cd mobile && npm test && npx tsc --noEmit` | Suite mobile + TypeScript | **PASS** : `16 test files, 107 passed`, `tsc` OK |

- **Fichiers lus** : lecture intégrale des 42 fichiers Python de `src/astroplan/`, de l'ensemble de `frontend/src/` et `mobile/src/`, de la configuration Android (`mobile/android/`), des workflows CI/CD et scripts (cf. annexe A).
- **Scripts de preuve** : 5 scripts reproductibles et autonomes placés dans `docs/audits/2026-12-19-preuves/` et exécutés depuis la racine du dépôt (cf. annexe B).
- **Limites de l'audit** :
  - Aucune exécution sur appareil Android physique (capteurs réels `AbsoluteOrientationSensor`/`DeviceOrientationEvent`, WebView Capacitor, IDBFS sur redémarrage OS) ; l'analyse mobile repose sur la lecture complète du code, les tests unitaires et la vérification mathématique indépendante des fonctions pures.
  - Aucun appel réseau externe (CDS `hips2fits`, Open-Meteo, Nominatim, GitHub Releases) ; les comportements d'erreur réseau ont été reproduits par bouchonnage contrôlé (`SkyPreviewService`).
  - L'audit `npm audit` n'a pas été exécuté faute d'interrogation réseau de registre.

## 3. Points forts

- **Précision astronomique vérifiée indépendamment** : la comparaison sur 1 776 couples `(cible, instant)` répartis sur les 4 saisons contre `astropy.coordinates.AltAz` sans réfraction donne une erreur médiane de `0,0025°` (`9,0″`) et maximale de `0,0052°` (`18,6″`) pour l'altitude et l'azimut (essentiellement l'arrondi `0,01°` de l'API). Côté client (`frontend/src/utils/skyPosition.ts`), la vérification sur 365 jours et 3 latitudes (45,75°N, 59,9°N, 33,9°S) confirme une précision ≤ `0,011°` pour le Soleil et la Polaire et ≤ `0,364°` pour la Lune, largement dans la tolérance de 3° du viseur d'horizon.
- **Géométrie du viseur d'horizon mobile (`pointing.ts`, `sweep.ts`)** : les conversions Euler W3C (`Z-X'-Y''`) et quaternion vers l'axe de visée caméra arrière (`-Z`), ainsi que la correction de dérive de fermeture (`azDeg - shift`), sont mathématiquement exactes et bien couvertes par des tests unitaires.
- **Hygiène sécurité locale** : serveur lié à `127.0.0.1`, `TrustedHostMiddleware` contre le DNS rebinding, garde CSRF vérifiant le type MIME exact `application/json` ou l'en-tête `X-AstroPlan: 1`, échappement XML (`xml_escape`) sur tous les paragraphes ReportLab, et rédaction des coordonnées GPS dans les journaux de diagnostic (`diagnostics.py`).
- **Architecture partagée PC / Android (Pyodide)** : réutilisation directe de l'application ASGI FastAPI dans un Web Worker Pyodide (`mobile.py` + `worker.ts`) avec transport abstrait côté TypeScript, évitant toute divergence de logique métier entre PC et mobile.
- **Bonne discipline tests / CI** : 451 tests unitaires et d'intégration couvrant le domaine, les routes API, les utilitaires frontend et les gestes/capteurs mobiles ; CI complète sur Linux + build APK Android dans le workflow de release.

## 4. Constats

### C1 — Inversion Est/Ouest des coordonnées J2000 des panneaux de mosaïque (`_gnomonic_offset_to_radec`) · Critique · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/optics.py:86-103` (appelé par `_build_mosaic_panels` aux lignes `129-146`).
- **Constat** : Dans `_gnomonic_offset_to_radec`, les composantes `(xi, eta)` du plan tangent (Est `+RA`, Nord `+Dec`) appliquent un signe inversé à `dx_deg` :
  ```python
  xi = math.radians(dy_deg * math.sin(pa) + dx_deg * math.cos(pa))
  eta = math.radians(dy_deg * math.cos(pa) - dx_deg * math.sin(pa))
  ```
  Or, sur la sphère céleste vue depuis la Terre (Nord en haut, Est à gauche, PA mesuré de Nord vers Est), la direction « droite du capteur » (`dx > 0`, `+90°` horaire comme indiqué par la docstring ligne 89) pointe vers l'**Ouest** (`PA - 90°`), soit `(-cos(pa), +sin(pa))` dans le repère `(Est, Nord)`. L'aperçu visuel (`frontend/src/components/MosaicPreview.tsx:362`, `mobile/src/pages/targets/FramingViewer.tsx:149`, `frontend/src/utils/framing.ts:58-66`) applique bien la rotation `-PA` correcte (Nord en haut, Est à gauche), créant une contradiction directe entre l'aperçu ciel et le tableau J2000.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/01_mosaic_optics.py`
  Sortie observée :
  ```text
  === C1 (a) : _gnomonic_offset_to_radec vs Astropy directional_offset_by ===
    PA=  0.0° dx=+1° : attendu=( 82.8156°,  -5.3892°) obtenu=( 84.8243°,  -5.3892°) -> erreur=1.9999°
    PA= 35.0° dx=+1° : attendu=( 82.9980°,  -4.8159°) obtenu=( 84.6435°,  -5.9629°) -> erreur=1.9999°
    PA= 90.0° dx=+1° : attendu=( 83.8200°,  -4.3900°) obtenu=( 83.8200°,  -6.3899°) -> erreur=1.9999°
    PA=125.0° dx=+1° : attendu=( 84.3954°,  -4.5706°) obtenu=( 83.2431°,  -6.2088°) -> erreur=1.9999°

  === C1 (b) : Panneaux J2000 backend vs aperçu visuel (MosaicPreview / FramingViewer) ===
    M42     sur s50  (2x2, PA=  0.0°) : erreur max=0.61° (36.6′) | P1 aperçu=(84.125°, -4.847°) vs tableau=(83.513°, -4.847°)
    NGC7000 sur n200 (2x2, PA= 90.0°) : erreur max=1.43° (85.8′) | P1 aperçu=(315.484°, +43.812°) vs tableau=(315.500°, +45.242°)
    M31     sur s50  (3x4, PA=  0.0°) : erreur max=1.83° (109.7′) | P1 aperçu=(11.922°, +42.348°) vs tableau=(9.448°, +42.347°)
    IC1805  sur n200 (3x2, PA=  0.0°) : erreur max=1.43° (85.8′) | P1 aperçu=(39.717°, +62.404°) vs tableau=(36.629°, +62.404°)
  ```
- **Impact** : Toutes les mosaïques comportant au moins 2 colonnes ont leurs panneaux `P1..Pn` inversés en miroir (Est↔Ouest à PA=0°, Nord↔Sud à PA=90°) dans le tableau d'écran et les exports CSV/JSON/PDF par rapport au cadrage visuel affiché. Un astronome qui saisit les coordonnées d'un panneau précis (ex. « P1 = cœur de la nébuleuse » vu sur la carte) dans N.I.N.A., ASIAIR ou Seestar pointe à côté de la zone attendue (jusqu'à > 1,8° d'écart). Le test existant `tests/domain/test_optics.py:97-116` ne vérifiait que la symétrie du barycentre (`mean_dec`), laissant passer l'inversion.
- **Correctif recommandé** : Inverser le signe du terme `dx_deg` dans `src/astroplan/domain/optics.py:93-94` :
  ```python
  xi = math.radians(dy_deg * math.sin(pa) - dx_deg * math.cos(pa))
  eta = math.radians(dy_deg * math.cos(pa) + dx_deg * math.sin(pa))
  ```
- **Test de non-régression** : Ajouter dans `tests/domain/test_optics.py` un test comparant `_gnomonic_offset_to_radec` à `SkyCoord.directional_offset_by` pour `dx=+1°, dy=0°` (direction `PA - 90°`) et `dx=0°, dy=+1°` (direction `PA`) aux angles PA `0°, 35°, 90°, 125°` (tolérance `< 0,001°`), et vérifiant qu'à `PA=0°`, le panneau `P1` (haut-gauche) a une AD supérieure (`Est`) à `P2` (haut-droite).

---

### M1 — Mode 4 cibles échoue (`0 plan`) par principe des tiroirs (`k = 3 < 4` dans `_optimize_schedule`) · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/planner.py:576-585`.
- **Constat** : Pour `target_count == 4`, `_optimize_schedule` sélectionne sur chaque tranche de la nuit les `k = 3` meilleures cibles non épinglées via `_top_on_window(..., k=3)` avant d'assembler les paires de gauche et de droite en excluant les doublons (`len(used) == 4`). Par le principe des tiroirs, dès que les 3 mêmes cibles dominent toutes les tranches de la nuit (ex. 3 projets `IN_PROGRESS` ou 3 cibles très bien notées visibles toute la nuit), l'union des candidats retenus ne contient que 3 identifiants distincts et aucun plan de 4 cibles ne peut être construit, malgré des centaines de candidats valides.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/02_planner_4targets_pigeonhole.py`
  Sortie observée :
  ```text
  === Cas minimal : 6 cibles valides visibles toute la nuit ===
    target_count=1 -> plans=3, candidates=6, warnings=[]
    target_count=2 -> plans=3, candidates=6, warnings=[]
    target_count=3 -> plans=3, candidates=6, warnings=[]
    target_count=4 -> plans=0, candidates=6, warnings=["Aucun plan ne satisfait tous les critères pour cette nuit (vérifier la durée minimale par objet, l'horizon ou les cibles épinglées)."]

  === Cas réel : catalogue curaté complet (1 285 cibles) + 3 projets IN_PROGRESS ===
    2026-07-15 target_count=3 -> plans=3, candidates=698, warnings=[]
    2026-07-15 target_count=4 -> plans=0, candidates=698, warnings=["Aucun plan ne satisfait tous les critères pour cette nuit (vérifier la durée minimale par objet, l'horizon ou les cibles épinglées)."]
  ```
- **Impact** : Un utilisateur demandant un plan de 4 cibles (par exemple sur une nuit d'été avec 3 cibles « en cours » dans son journal) reçoit un message d'erreur « Aucun plan ne satisfait tous les critères » alors que 698 cibles sont compatibles et que le mode 3 cibles génère 3 plans.
- **Correctif recommandé** : Porter `k` à au moins `4` (ex. `k = max(4, target_count + 1)`, voire `k = 5` pour préserver la diversité des alternatives) dans `_top_on_window` pour la branche `target_count == 4` (et vérifier de même que `_keep_top_pairs(..., limit=...)` conserve des paires suffisamment diversifiées en identifiants).
- **Test de non-régression** : Ajouter dans `tests/domain/test_planner.py` un test avec 6 cibles circumpolaires identiques (3 mieux classées + 3 secondaires) et `target_count=4` vérifiant que `len(res.plans) >= 1` et que chaque plan contient 4 cibles distinctes.

---

### M2 — Orientation automatique du capteur inversée en 1 panneau : aligne le grand axe sur le petit côté · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/optics.py:187-191`.
- **Constat** : Entre les deux orientations candidates (`target_pa % 180` et `(target_pa + 90) % 180`), la clé de sélection est `key = (total, -fill)` où `fill = max(span_w / eff_w, span_h / eff_h)`. Quand les deux orientations tiennent en 1 panneau (`total == 1`), maximiser `fill` choisit systématiquement l'orientation qui **comprime** le grand axe de l'objet dans le **petit côté** du capteur (taux de remplissage plus élevé = marge plus faible), à l'inverse de la pratique astrophotographique qui aligne le grand axe de la cible sur la largeur du capteur.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/01_mosaic_optics.py`
  Sortie observée :
  ```text
  === M2 : Orientation auto inversée en 1 panneau ===
    Capteur paysage : 101.0′ (largeur) × 67.5′ (hauteur)
    Cible 45′×8′ (PA=0°) : auto -> PA=0°, fill=0.767, status=OPTIMAL | PA=90° (optimal) -> fill=0.513, status=OPTIMAL
    Cible 55′×15′ (PA=0°) : auto -> PA=0°, fill=0.938, status=OPTIMAL | PA=90° (optimal) -> fill=0.626, status=OPTIMAL
  ```
- **Impact** : Sur tout capteur rectangulaire rotatif (ex. APS-C 3:2), l'orientation caméra recommandée automatiquement (et transmise aux aperçus, plans et exports) pour les galaxies/nébuleuses allongées tenant en 1 panneau est tournée de 90° par rapport au cadrage naturel, réduisant les marges autour des extensions faibles (et combiné avec `m1`, masque le fait que le cadrage devient serré).
- **Correctif recommandé** : Minimiser `fill` à nombre de panneaux égal (`key = (total, fill)`), ce qui aligne naturellement le grand axe de la cible sur le plus grand côté du capteur (en 1 panneau comme en mosaïque à nombre de panneaux égal).
- **Test de non-régression** : Ajouter dans `tests/domain/test_optics.py` un test avec un capteur paysage (`fov_w > fov_h`) et une galaxie `45′ × 8′` à `PA=0°` vérifiant que `analyze_framing` choisit `camera_pa_deg == 90.0` (grand axe sur le grand côté, `fill_ratio < 0.6`).

---

### M3 — Valeurs JSON non finies (`Infinity` / `NaN`) acceptées dans `Rig` et `import-config`, corrompant durablement SQLite (HTTP 500) · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/models.py:110-116` (`Rig`), `src/astroplan/services/config_exchange.py:28` (`Orientation.camera_pa_deg`) et `config_exchange.py:121-182` (`import_config` sans transaction).
- **Constat** : Les champs flottants de `Rig` (`focal_length_mm`, `aperture_mm`, `sensor_width_mm`, `sensor_height_mm`, `pixel_size_um`) ont `Field(gt=0.0)` **sans `allow_inf_nan=False`**, et `Orientation.camera_pa_deg` est typé `float` nu (ni bornes `[0, 180)`, ni `allow_inf_nan=False`). En JSON Python standard, `1e309` est parsé en `float('inf')` (qui satisfait `> 0.0` !) et `NaN` en `float('nan')`. Par ailleurs, `import_config` effectue une série d'écritures SQLite indépendantes sans transaction unique.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === M3 : Infinity / NaN -> corruption SQLite & HTTP 500 ===
    POST /api/rigs (focal=1e309) -> HTTP 201 (focal sérialisé=None) ; plan avec ce rig -> HTTP 500
    import-config (camera_pa_deg=NaN)   -> HTTP 500
    import-config (camera_pa_deg=1e309) -> HTTP 200 ; GET orientation -> HTTP 500 ; POST /api/planner/plan -> HTTP 500
  ```
- **Impact** : Une entrée JSON malformée (ou un fichier d'échange altéré) persiste un `Inf` dans SQLite qui casse durablement `GET /api/rigs/{id}/orientations/{target}` et `POST /api/planner/plan` en `HTTP 500`, ou interrompt un import à mi-parcours en laissant la base partiellement modifiée.
- **Correctif recommandé** :
  1. Ajouter `allow_inf_nan=False` sur les champs flottants des modèles d'entrée (`Rig`, `Site`, `HorizonPoint`, `ObservationLog`, `ObservationProject`, `Orientation`), et borner `Orientation.camera_pa_deg = Field(ge=0.0, lt=180.0, allow_inf_nan=False)`.
  2. Exécuter les écritures de `import_config` dans une transaction SQLite atomique (rollback en cas d'erreur).
- **Test de non-régression** : Ajouter dans `tests/api/test_api.py` des tests vérifiant que `POST /api/rigs` avec `focal_length_mm: 1e309` et `POST /api/system/import-config` avec `camera_pa_deg: 1e309` ou `NaN` renvoient `422`/`400` sans modifier la base.

---

### M4 — HTTP 500 sur dates ISO sans fuseau horaire (`datetime` naïf) sur `/api/planner/evaluate` et `/api/exports/pdf` · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/planner.py:74-75` (`CustomSlotSpec`), `src/astroplan/domain/models.py:250-251` (`PlannedSlot`).
- **Constat** : Contrairement à `ApiPlanRequest.window_start_utc` (`src/astroplan/api/routes/planner.py:130`, qui utilise `AwareDatetime`), les champs `start_utc` et `end_utc` de `CustomSlotSpec` et `PlannedSlot` sont typés `datetime` sans exigence de fuseau horaire. Lorsqu'un appelant externe (intégration DriftApp ou client API) envoie une date ISO sans `Z` ni offset, la validation Pydantic passe et le domaine échoue ensuite avec `TypeError: can't compare offset-naive and offset-aware datetimes` (`HTTP 500`).
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === M4 : datetimes naïfs (HTTP 500 au lieu de 422) ===
    POST /api/planner/evaluate (datetime naïf) -> HTTP 500
    POST /api/exports/pdf (datetime naïf)      -> HTTP 500
  ```
- **Impact** : Crash serveur non géré (`HTTP 500`) au lieu d'une erreur de validation exploitable (`HTTP 422`) sur deux endpoints publics utilisés par l'édition manuelle et l'export.
- **Correctif recommandé** : Remplacer `datetime` par `AwareDatetime` (de `pydantic`) sur `CustomSlotSpec.start_utc`/`end_utc` et `PlannedSlot.start_utc`/`end_utc` (ou normaliser explicitement si UTC implicite souhaité, en cohérence avec `ApiPlanRequest`).
- **Test de non-régression** : Ajouter dans `tests/api/test_api.py` deux tests envoyant un `start_utc` naïf à `POST /api/planner/evaluate` et `POST /api/exports/pdf` et exigeant `status_code == 422`.

---

### M5 — Tri `/api/catalog/tonight` erroné pour les 286 cibles curatées de rang ≥ 1000 (`curated_rank or 999`) · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/catalog.py:179-186`.
- **Constat** : La clé de tri utilise `-(it.target.curated_rank or 999)` avec `reverse=True`, supposant que les rangs curatés sont tous `< 999`. Or le catalogue curaté contient désormais **1 285 cibles** (rangs `1` à `1285`), dont **286** ont `curated_rank >= 1000`. Lorsque `curated_only=false`, toutes les cibles OpenNGC non curatées (`curated_rank is None` → `-999`) passent strictement devant ces 286 cibles curatées (`-1000` à `-1285`).
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === M5 : tri /api/catalog/tonight (curated_rank >= 1000) ===
    Cibles curatées rang >= 1000 : 286 / 1285 (max=1285)
    Visibles=1165 ; 315 non-curatées à partir de l'index 638 ; 211 curatées (rang>=1000) reléguées à partir de (954, 'ARP141', 1000)
  ```
- **Impact** : Dès que l'utilisateur désactive le filtre « Sélection curatée » (pour explorer l'ensemble OpenNGC), 315 cibles non curatées s'intercalent avant les 211 cibles curatées visibles de rang ≥ 1000 ; avec la pagination par défaut (`limit`), ces cibles curatées disparaissent même complètement de la liste.
- **Correctif recommandé** : Remplacer `-(it.target.curated_rank or 999)` par un couple explicite `(it.target.curated_rank is not None, -(it.target.curated_rank or 0))` (ou `-(it.target.curated_rank if it.target.curated_rank is not None else 10**9)`).
- **Test de non-régression** : Ajouter dans `tests/api/test_api.py` un test appelant `/api/catalog/tonight?curated_only=false` vérifiant qu'aucune cible visible avec `curated_rank is None` n'apparaît avant une cible visible avec `curated_rank is not None` (y compris `>= 1000`).

---

### M6 — Perte de focus à chaque chiffre saisi dans le tableau numérique d'horizon (PC et mobile) · Majeur · CONFIRMÉ
- **Localisation** : `frontend/src/pages/SitesPage.tsx:673-684`, `mobile/src/pages/settings/SiteEditor.tsx:395-407`, en interaction avec `frontend/src/components/NumberInput.tsx:29-34`.
- **Constat** : Les lignes du tableau d'édition des points d'horizon utilisent l'azimut courant dans la clé React (`key={`${idx}-${pt.azimuth_deg}`}` sur PC, `key={`${i}-${p.azimuth_deg}`}` sur mobile). Or `NumberInput` appelle `onChange(parsed)` à chaque frappe numérique valide (`onChange` ligne 33). Ainsi, dès que l'utilisateur modifie un chiffre de l'azimut (ex. taper `180` : premier chiffre `1`), `pt.azimuth_deg` passe à `1`, la `key` React du `<tr>` change, et React démonte puis remonte entièrement la ligne et son `<input>`.
- **Preuve / scénario** :
  1. Ouvrir l'édition d'un site → déplier le tableau numérique des points d'horizon (`SitesPage.tsx:674` ou `SiteEditor.tsx:396`).
  2. Cliquer dans le champ Azimut d'un point à `90°`, effacer et taper `1` (première touche de `180`).
  3. `NumberInput.tsx:33` appelle `onChange(1)` → `updatePoint(idx, "azimuth_deg", 1)` met à jour `pt.azimuth_deg = 1` → `key` passe de `"1-90"` à `"1-1"` → React démonte l'`<input>` actif et en monte un nouveau sans focus (et ferme le clavier virtuel sur Android).
- **Impact** : La saisie manuelle d'un azimut à plusieurs chiffres dans le tableau numérique est inutilisable sans re-cliquer dans le champ après chaque chiffre (sur mobile, le clavier virtuel se referme à chaque touche).
- **Correctif recommandé** : Utiliser une clé stable par ligne (un identifiant local généré à l'édition ou l'index `key={idx}` puisque le tableau n'est réordonné qu'à l'enregistrement / tri explicite — ne jamais mettre la valeur éditée dans `key`).
- **Test de non-régression** : Ajouter un test React (Vitest) vérifiant qu'après avoir saisi `"1"` puis `"8"` puis `"0"` dans le champ Azimut d'une ligne d'horizon, le même élément DOM `<input>` reste monté (`document.activeElement === input`) et contient `180`.

---

### m1 — `raw_fill_single` ignore l'orientation réelle du capteur (faux `OPTIMAL` sur télescopes à orientation fixe) · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/domain/optics.py:197, 218`.
- **Constat** : `raw_fill_single` calcule `max(major_deg / max(fov_w, fov_h), minor_deg / min(fov_w, fov_h))`, supposant que le grand axe de la cible est toujours aligné sur le grand côté du capteur. Sur un rig à orientation fixe (ex. Seestar S50 `43,0′ × 76,6′` en portrait PA=0°), une cible orientée Est-Ouest (`PA=90°`) n'est pas projetée sur les axes réels du capteur.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/01_mosaic_optics.py`
  Sortie observée :
  ```text
  === m1 : raw_fill_single ignore l'orientation réelle sur télescope fixe ===
    S50 (43.0′×76.6′, PA fixe 0°), cible 37′×10′ à PA=90° : occupation réelle largeur=86.0%, fill_ratio=0.989 -> status=OPTIMAL (attendu : TIGHT)
  ```
- **Impact** : Des cibles qui frôlent les bords du capteur (> 85 % sans marge) sur smartscope ou avec un angle manuel imposé sont affichées `OPTIMAL` au lieu de `TIGHT`.
- **Correctif recommandé** : Calculer `raw_fill_single` à partir des projections réelles `raw_span_w / fov_w` et `raw_span_h / fov_h` à `chosen_pa` (soit `fill_ratio / framing_margin` lorsque `total_panels == 1`).
- **Test de non-régression** : Vérifier sur Seestar S50 (`allow_camera_rotation=False`) qu'une cible `37′ × 10′` à `PA=90°` reçoit `FramingStatus.TIGHT`.

---

### m2 — `SkyPreviewService` lève une exception non interceptée (`HTTP 500`) sur image PNG corrompue de CDS `hips2fits` · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/sky_preview.py:67, 129-144`.
- **Constat** : Si CDS `hips2fits` répond `200 OK` avec un `Content-Type: image/png` mais un corps tronqué ou invalide, `_png_to_jpeg_on_black` appelle `Image.open(...)` qui lève `PIL.UnidentifiedImageError` (sous-classe d'`OSError`), non capturée par `except httpx.HTTPError:`.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === m2 : SkyPreviewService sur PNG corrompu ===
    Exception non interceptée : UnidentifiedImageError: cannot identify image file <_io.BytesIO object at ...>
  ```
- **Impact** : La route `/api/catalog/sky-preview` retourne un `HTTP 500` brut au lieu d'un `204` ou `502` géré proprement par l'interface.
- **Correctif recommandé** : Intercepter `(UnidentifiedImageError, OSError)` autour de `_png_to_jpeg_on_black` et traiter la réponse comme un échec distant (retour `None` / fallback `502` ou `204`).
- **Test de non-régression** : Tester `SkyPreviewService.fetch_cutout` avec une réponse HTTP 200 `image/png` contenant `b"not a valid png"` et vérifier l'absence d'exception non gérée.

---

### m3 — Échelle verticale d'horizon faussée sur les panoramas smartphone 360° larges (rapport > 9:1) · Mineur · CONFIRMÉ
- **Localisation** : `frontend/src/components/PanoramaHorizonModal.tsx:66-68, 395`.
- **Constat** : Le canvas de travail borne sa hauteur à `workH = Math.max(80, Math.min(540, Math.round((workW * source.naturalHeight) / sw)))` (avec `workW <= 720`). Pour tout panorama 360° dont le rapport largeur/hauteur dépasse `9:1` (courant sur smartphone, ex. `12000×1000`), `workH` est étiré artificiellement à `80` px. Or la ligne 395 calcule `cylinderFocalFracFor360(pano.workWidth, pano.workHeight)` à partir de ces dimensions déformées au lieu des dimensions naturelles `(naturalWidth, naturalHeight)`.
- **Preuve / scénario** :
  Commande : `node docs/audits/2026-12-19-preuves/05_frontend_panorama_and_format.mjs`
  Sortie observée :
  ```text
  === m3 : PanoramaHorizonModal clamp workH >= 80 ===
    Panorama 360° standard (8000x1600, ratio 5:1):
      workW=720, workH=144 (non clampé=144) | focalFrac réel=0.796 vs modal=0.796 | alt(Δy=0.35) réelle=23.74° vs calculée=23.74° (erreur=+0.00°)
    Panorama smartphone large (12000x1000, ratio 12:1):
      workW=720, workH=80 (non clampé=60) | focalFrac réel=1.910 vs modal=1.432 | alt(Δy=0.35) réelle=10.38° vs calculée=13.73° (erreur=+3.35°)
    Panorama smartphone ultra-large (15000x1000, ratio 15:1):
      workW=720, workH=80 (non clampé=48) | focalFrac réel=2.387 vs modal=1.432 | alt(Δy=0.35) réelle=8.34° vs calculée=13.73° (erreur=+5.39°)
  ```
- **Impact** : Surestimation systématique des hauteurs d'obstacles (+32 % à +65 %) sur les panoramas smartphone 360° étroits, conduisant à amputer inutilement les fenêtres de visibilité.
- **Correctif recommandé** : Stocker `naturalWidth` et `naturalHeight` dans l'état `pano` et appeler `cylinderFocalFracFor360(pano.naturalWidth, pano.naturalHeight)` à la ligne 395.
- **Test de non-régression** : Vérifier dans les tests frontend que la focale cylindrique auto d'un panorama `12000×1000` vaut `12000 / (2π × 1000) ≈ 1,910` indépendamment de la taille du canvas de travail.

---

### m4 — `POST /api/planner/evaluate` ignore les orientations capteur (`camera_pa_deg`) enregistrées en base · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:240-248`.
- **Constat** : Contrairement à `generate_plan` (ligne 189, qui charge `camera_pa_by_target=c.rigs.list_camera_pa(rig.id)`), `evaluate_plan` construit `PlanRequest` sans `camera_pa_by_target`. Si un client réévalue un plan en omettant `camera_pa_deg` sur un slot, l'angle mémorisé en base pour ce couple `(rig, cible)` est ignoré.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === m4 : /api/planner/evaluate ignore camera_pa_deg persisté ===
    Orientation en DB = 42.0° ; evaluate_plan (champ omis) retourne : 0.0°
  ```
- **Impact** : Incohérence entre le cadrage/mosaïque calculé par `/api/planner/plan` et celui réévalué par `/api/planner/evaluate` lorsqu'un angle capteur a été sauvegardé mais non répété dans la requête.
- **Correctif recommandé** : Passer `camera_pa_by_target=c.rigs.list_camera_pa(rig.id)` dans `PlanRequest(...)` à `api/routes/planner.py:240-248`.
- **Test de non-régression** : Sauvegarder une orientation `42.0°` via `PUT /api/rigs/{rig_id}/orientations/M42`, appeler `POST /api/planner/evaluate` sans `camera_pa_deg` et vérifier que le cadrage renvoyé utilise `42.0°`.

---

### m5 — Injection de paramètre dans l'en-tête `Content-Disposition` via `site.id` non contraint à l'import · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/config_exchange.py:42-55` et `src/astroplan/api/routes/sites.py:115-119`.
- **Constat** : `ConfigBundle` accepte n'importe quelle chaîne non vide comme `site.id` (y compris guillemets `"` ou séparateurs). Lors de l'export `.hrz`, `export_hrz_endpoint` interpole directement `site.id` dans `Content-Disposition: attachment; filename="horizon_{site.id}.hrz"`.
- **Preuve / scénario** :
  Commande : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`
  Sortie observée :
  ```text
  === m5 : Content-Disposition via site.id importé ===
    import-config -> HTTP 200 ; export-hrz -> HTTP 200
    Content-Disposition = attachment; filename="horizon_evil"; filename="pwned.exe.hrz"
  ```
- **Impact** : Un fichier de configuration importé depuis un tiers peut injecter des paramètres arbitraires dans l'en-tête `Content-Disposition` lors du téléchargement de l'horizon.
- **Correctif recommandé** : Restreindre le format de `site.id` / `rig.id` dans `ConfigBundle` (ex. `^[A-Za-z0-9_-]{1,64}$`) **et** assainir `filename` dans `sites.py:115` (`re.sub(r"[^A-Za-z0-9_-]", "_", site.id)`).
- **Test de non-régression** : Vérifier que l'import d'un `site.id` contenant `"` ou `/` est rejeté (`400`) et que `export-hrz` ne laisse jamais passer de guillemet dans `Content-Disposition`.

---

### m6 — Arrondi `60s` / `60.0"` dans le formatage des coordonnées AD/Déc (Python et TypeScript) · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/services/exporter.py:54-69` (`format_ra_hms`, `format_dec_dms`) et `frontend/src/utils/format.ts:85-91` (`formatRaHms`).
- **Constat** : Les secondes sont arrondies indépendamment après calcul de la partie entière des heures/degrés et minutes, sans report de retenue lorsque l'arrondi atteint `60` (`60.0s` / `60s` / `60.0"`).
- **Preuve / scénario** :
  Commandes : `uv run --extra dev python docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py` et `node docs/audits/2026-12-19-preuves/05_frontend_panorama_and_format.mjs`
  Sortie observée :
  ```text
  format_ra_hms(14.9999)  = '00h 59m 60.0s'
  format_ra_hms(359.9999) = '23h 59m 60.0s'
  format_dec_dms(10.99999) = '+10° 59\' 60.0"'
  formatRaHms(14.9999) = "00h 59m 60s"
  formatRaHms(359.9999) = "23h 59m 60s"
  ```
- **Impact** : Coordonnées sexagésimales invalides (refusées par certains logiciels GoTo/N.I.N.A. si copiées depuis les tableaux ou exports PDF/CSV) pour les coordonnées proches d'une minute entière.
- **Correctif recommandé** : Arrondir d'abord le nombre total de dixièmes de seconde (Python) ou de secondes entières (TS), puis décomposer par division euclidienne avec modulo `24h` sur l'AD.
- **Test de non-régression** : Tester `14.9999°` → `"01h 00m 00.0s"` / `"01h 00m 00s"`, `359.9999°` → `"00h 00m 00.0s"` / `"00h 00m 00s"`, et `10.99999°` → `"+11° 00' 00.0\""`.

---

### m7 — Saut de point lors du glisser-déposer dans l'éditeur graphique d'horizon PC (`HorizonEditor.tsx`) · Mineur · CONFIRMÉ
- **Localisation** : `frontend/src/components/HorizonEditor.tsx:52, 103-118`.
- **Constat** : `sorted` est recalculé à chaque rendu (`useMemo(() => sortHorizon(points), [points])`). Pendant le glisser-déposer (`handlePointerMove`), `onChange(next)` met à jour `points` immédiatement : dès que le point déplacé franchit l'azimut d'un point voisin, `sorted` est réordonné et `dragIdx` se retrouve à cibler le point voisin au lieu du point en cours de déplacement. Le problème a d'ailleurs été explicitement corrigé dans la version mobile (`mobile/src/pages/settings/HorizonChart.tsx:35-37`), mais est resté présent côté PC.
- **Preuve / scénario** : Lecture directe des lignes `52` et `103-111` : `dragIdx` est un index dans `sorted`, non recalculé après réordonnancement de `sorted`.
- **Impact** : Déplacement saccadé et modification involontaire d'un point voisin dès qu'on croise deux obstacles sur le graphique d'horizon PC.
- **Correctif recommandé** : Aligner `HorizonEditor.tsx` sur `mobile/src/pages/settings/HorizonChart.tsx` en ne triant pas le tableau pendant le drag (ou en suivant le nouvel index après tri).
- **Test de non-régression** : Test Vitest simulant le déplacement d'un point d'azimut `100°` au-delà d'un point à `120°` (jusqu'à `140°`) et vérifiant que le point à `120°` reste inchangé.

---

### m8 — Fuite de `PyProxy` à chaque requête API dans le worker Pyodide mobile et `syncTimer` non annulé · Mineur · CONFIRMÉ
- **Localisation** : `mobile/src/engine/worker.ts:54-69`.
- **Constat** : À chaque appel `handle()`, trois `PyProxy` sont créés sans jamais être libérés par `.destroy()` : `fn = py.globals.get("handle_js_request")`, `py.globals.get("_app")` et `py.toPy(req.headers)` (seul `result.destroy()` est appelé ligne 62). De plus, quand `writes === true` (ligne 63), `syncTimer` n'est pas annulé (`clearTimeout`), de sorte qu'une synchronisation différée planifiée par une lecture précédente peut se déclencher en concurrence avec `syncToDisk(py)`.
- **Preuve / scénario** : Lecture directe de `mobile/src/engine/worker.ts:54-69` ; Pyodide retient en mémoire côté CPython toute référence `PyProxy` non détruite (le GC JS ne les libère pas de façon déterministe sur WebView Android).
- **Impact** : Consommation mémoire croissante dans le Web Worker Pyodide au fil d'une session mobile longue (particulièrement lors du défilement de vignettes ou de filtres) et risque de contention IDBFS lors de sauvegardes rapprochées.
- **Correctif recommandé** : Mettre en cache `fn` et `_app` une seule fois au démarrage (après `bootPython`), détruire `headersProxy = py.toPy(req.headers)` dans un bloc `finally`, et annuler `syncTimer` dans la branche `if (writes)` (en sérialisant également `syncToDisk` si une synchro est déjà en cours).
- **Test de non-régression** : Ajouter dans `mobile/src/engine/` un test unitaire avec mock `PyodideAPI` vérifiant que chaque proxy temporaire créé par `handle()` a bien `.destroy()` appelé (y compris en cas d'erreur) et que `writes === true` annule un `syncTimer` en attente.

---

### m9 — Incohérences UI mobile : mode de crépuscule ignoré sur Cibles et libellé « méridien » sur smartscopes · Mineur · CONFIRMÉ
- **Localisation** : `mobile/src/pages/TargetsPage.tsx:41-49`, `mobile/src/pages/targets/TargetScreen.tsx:46-47, 129, 152-157`, `mobile/src/pages/TonightPage.tsx:347-353`.
- **Constat** :
  1. `TargetsPage` (`api.catalogTonight`) et `TargetScreen` (`api.getTargetDetail`) ne transmettent pas le `twilightMode` configuré par l'utilisateur (ils retombent toujours sur `astronomical`), créant des durées de visibilité et courbes différentes de l'onglet Soirée lorsque l'utilisateur choisit le crépuscule nautique ou civil.
  2. `TonightPage` et `TargetScreen` ne passent pas `isSmartTelescope` à `TouchAltitudeChart` (et `TargetScreen:129` affiche « méridien » en dur), alors que le composant supporte explicitement le libellé « culmination » pour les smartscopes alt-azimutaux (sans retournement au méridien).
- **Preuve / scénario** : Lecture directe des appels aux lignes citées ci-dessus.
- **Impact** : Informations divergentes entre onglets sur mobile (crépuscule nautique en été) et terminologie équatoriale (« méridien ») affichée pour un Seestar / Dwarf / Vespera.
- **Correctif recommandé** : Propager `twilightMode` (depuis l'état partagé/préférences) vers `TargetsPage` et `TargetScreen`, et transmettre `isSmartTelescope={rig.category === "smart_telescope"}` à `TouchAltitudeChart` (et conditionner le libellé ligne 129).
- **Test de non-régression** : Test unitaire vérifiant que `TouchAltitudeChart` et `TargetScreen` affichent « culmination » pour un rig `smart_telescope` et que `TargetsPage` relaie `twilightMode`.

---

### m10 — Écriture concurrente vers un fichier `.tmp` fixe dans les caches disque · Mineur · PROBABLE
- **Localisation** : `src/astroplan/services/weather.py:270`, `src/astroplan/services/sky_preview.py:79`, `src/astroplan/services/target_image.py:191`.
- **Constat** : Les trois services utilisent `tmp = path.with_suffix(".tmp")` puis `os.replace(tmp, path)` depuis `asyncio.to_thread`. Si deux requêtes concurrentes subissent un cache-miss simultané sur la même clé (ex. double onglet ou double rendu de la même cible), le premier `os.replace` supprime le `.tmp` que le second s'apprête à renommer, levant `FileNotFoundError` (ou entrelace deux écritures dans le même `.tmp`).
- **Preuve / scénario** : Analyse de concurrence sur les trois méthodes `_write_cache_raw` / `_write_atomic` exécutées sans verrou par clé via `asyncio.to_thread`.
- **Impact** : Erreurs intermittentes (`HTTP 500` ou image corrompue en cache) lors d'accès concurrents sur une ressource non encore mise en cache.
- **Correctif recommandé** : Créer le fichier temporaire avec un nom unique dans le même répertoire (`tempfile.NamedTemporaryFile(dir=path.parent, delete=False)`) avant `os.replace`, et nettoyer en cas d'échec.
- **Test de non-régression** : Test concurrent lançant 10 appels parallèles sur `_write_atomic` pour le même `path` et vérifiant l'absence de `FileNotFoundError` et l'intégrité du fichier final.

---

### m11 — Mise à jour automatique (`UpdaterService`) sans verrou ni retour arrière si `uv sync` / `npm run build` échoue · Mineur · PROBABLE
- **Localisation** : `src/astroplan/services/updater.py:225-353`.
- **Constat** : Deux appels concurrents à `POST /api/system/update` ne sont pas sérialisés (risque de deux `git pull` / `npm run build` simultanés). Par ailleurs, si `git pull --ff-only` réussit mais que `uv sync`, `npm ci` ou `npm run build` échoue ensuite (ex. coupure réseau ou timeout), le dépôt reste sur le nouveau commit HEAD : `pyproject.toml` porte déjà la nouvelle version, si bien que `check_for_update()` déclare ensuite l'installation « à jour » et le bouton **MAJ** ne permet plus de relancer la compilation manquante.
- **Preuve / scénario** : Lecture du flux `apply_update()` lignes `260-353` : aucun verrou (`threading.Lock` / `asyncio.Lock`), ni `git reset --hard <old_head>` (ou marqueur d'état incomplet) en cas d'échec post-pull.
- **Impact** : Une mise à jour interrompue peut laisser l'interface web (`frontend/dist`) ou l'environnement Python désynchronisé du backend, sans moyen simple de réessayer depuis l'UI.
- **Correctif recommandé** : Sérialiser `apply_update` avec un verrou (retourner `409 Conflict` si déjà en cours) et mémoriser l'ancien SHA avant `git pull` pour revenir dessus (`git reset --hard <old_sha>`) en cas d'échec d'une étape ultérieure (ou exposer un état de reprise).
- **Test de non-régression** : Test unitaire simulant un `git pull` réussi suivi d'un échec `npm run build`, vérifiant que le dépôt est restauré sur l'ancien SHA (ou qu'un réessai reste proposé).

---

### I1 — Conformité licences open-source : absence de fichier `LICENSE` malgré le bundling OpenNGC (`CC-BY-SA-4.0`) · Info · CONFIRMÉ
- **Localisation** : racine du dépôt, `pyproject.toml`.
- **Constat** : Le dépôt ne contient aucun fichier `LICENSE` à la racine ni champ `license` dans `pyproject.toml` (seul `src/astroplan/assets/fonts/LICENSE-DejaVu.txt` est présent), alors qu'il redistribue des données issues d'OpenNGC (sous licence **CC-BY-SA-4.0**, comportant une obligation d'attribution et de partage à l'identique sur les données dérivées) et du catalogue Stellarium.
- **Correctif recommandé** : Ajouter un fichier `LICENSE` (et le champ `license` dans `pyproject.toml`) ainsi qu'un fichier `THIRD_PARTY_LICENSES.md` listant explicitement les licences et attributions requises (OpenNGC CC-BY-SA-4.0, Stellarium, DejaVu, etc.).

---

### I2 — Couverture `mypy` limitée à `src/` en CI : 33 erreurs dans `tests/` et `scripts/` · Info · CONFIRMÉ
- **Localisation** : `.github/workflows/ci.yml:20`, `scripts/build_android_icons.py:37,44,48,57,59`, `tests/`.
- **Constat** : La CI lance uniquement `uv run --extra dev mypy src` (qui passe sur 42 fichiers). L'exécution de `uv run --extra dev mypy --explicit-package-bases src tests scripts` révèle 33 erreurs dans 12 fichiers, notamment `Image.LANCZOS` (attribut non typé / obsolète au profit de `Image.Resampling.LANCZOS`) dans `scripts/build_android_icons.py`.
- **Correctif recommandé** : Remplacer `Image.LANCZOS` par `Image.Resampling.LANCZOS` dans `scripts/build_android_icons.py` et envisager d'étendre `mypy` à `scripts/` (voire `tests/`).

---

### I3 — Promesses sans `.catch()` sur plusieurs appels API frontend · Info · CONFIRMÉ
- **Localisation** : `frontend/src/pages/CatalogPage.tsx:115-135`, `frontend/src/pages/JournalPage.tsx:46-53`, `frontend/src/pages/SitesPage.tsx:612`.
- **Constat** : Ces appels asynchrones (`api.catalogTonight`, `api.listProjects`, `api.exportHrz`) n'ont pas de gestionnaire d'erreur `.catch()` / `try-catch`, produisant des `UnhandledPromiseRejection` silencieux en console si le backend local est redémarré ou renvoie une erreur.
- **Correctif recommandé** : Capturer les erreurs et afficher un message dans l'état d'erreur de la page (comme déjà fait ailleurs dans `PlannerPage.tsx`).

---

### I4 — Réinitialisation incomplète de l'état de visée en cas de changement de source capteur dans `HorizonSight.tsx` · Info · PROBABLE
- **Localisation** : `mobile/src/pages/settings/sight/HorizonSight.tsx:168-175`.
- **Constat** : Lorsque `source` bascule (dégradation de capteur), l'effet remet `offset` à `null` et `step` à `"calibrate"`, mais ne réinitialise pas `stroke.current`, `aimSamples.current`, `aiming` ni `tracing` si l'utilisateur était en train de tracer ou de viser un astre au moment du basculement.
- **Correctif recommandé** : Remettre à zéro `stroke.current = null`, `aimSamples.current = null`, `setAiming(null)` et `setTracing(false)` dans cet effet.

## 5. Conformité à la spécification

| Exigence (source) | Statut | Commentaire |
|---|---|---|
| Planification 1 à 4 cibles avec fenêtres hors-horizon et alternatives (`README.md`, `CLAUDE.md`) | **Partiel** | Fonctionnel pour 1 à 3 cibles ; le mode 4 cibles peut échouer à tort par effet de tiroirs (`M1`). |
| Calcul d'optique, rotation auto et coordonnées J2000 des panneaux de mosaïque (`README.md`, `optics.py`) | **Non conforme** | Inversion Est/Ouest sur les panneaux J2000 (`C1`), choix de rotation auto inversé en 1 panneau (`M2`) et `raw_fill_single` ignorant l'orientation fixe (`m1`). |
| Catalogue curaté FR + OpenNGC + recherche étendue (`README.md`, `catalog/repository.py`) | **Partiel** | Recherche et filtres cohérents, mais tri `/api/catalog/tonight` cassé pour les 286 cibles curatées de rang ≥ 1000 (`M5`). |
| Édition d'horizon (graphique, tableau, panorama 360°, viseur mobile) (`README.md`) | **Partiel** | Viseur mobile précis ; perte de focus dans le tableau numérique (`M6`), échelle verticale faussée sur panoramas > 9:1 (`m3`), saut au drag sur PC (`m7`). |
| Échange de configuration PC ⇄ Android et persistance SQLite (`README.md`, `config_exchange.py`) | **Partiel** | Fonctionnel sur données saines ; `Infinity`/`NaN` corrompent la base sans rollback (`M3`) et `site.id` non contraint (`m5`). |
| Export PDF / JSON / CSV et intégration API externe (`README.md`, `api/routes/`) | **Partiel** | Exports complets et bien protégés contre l'injection XML ; HTTP 500 sur dates naïves (`M4`) et arrondi `60s` (`m6`). |
| Application Android hors-ligne (Pyodide + Capacitor) (`README.md`, `mobile/`) | **Conforme avec réserves** | Architecture solide et fluide ; fuite `PyProxy` (`m8`) et petites incohérences UI (`m9`, `I4`). |
| Qualité / CI (`CLAUDE.md`, `.github/workflows/ci.yml`) | **Conforme** | `ruff`, `mypy src`, `pytest`, Vitest web/mobile, builds OK (`I2` sur `tests/` et `scripts/`). |

## 6. Plan de remédiation priorisé

1. **C1** — Corriger les signes de `dx_deg` dans `_gnomonic_offset_to_radec` (`optics.py:93-94`) + test vs Astropy — **S**
2. **M1** — Augmenter `k` dans `_top_on_window` pour le mode 4 cibles (`planner.py:576-585`) + test non-régression — **S**
3. **M2 + m1** — Corriger `key = (total, fill)` et calculer `raw_fill_single` à l'orientation choisie (`optics.py:189, 197`) — **S**
4. **M3 + m5** — Ajouter `allow_inf_nan=False` sur les modèles d'entrée, borner `Orientation.camera_pa_deg`, valider `site.id`/`rig.id` et rendre `import_config` transactionnel — **M**
5. **M4** — Utiliser `AwareDatetime` dans `CustomSlotSpec` et `PlannedSlot` — **S**
6. **M5** — Corriger la clé de tri `curated_rank` dans `/api/catalog/tonight` (`catalog.py:182`) — **S**
7. **M6** — Remplacer `key={`${idx}-${pt.azimuth_deg}`}` par une clé stable dans `SitesPage.tsx:674` et `SiteEditor.tsx:396` — **S**
8. **m2** — Capturer `(UnidentifiedImageError, OSError)` dans `SkyPreviewService` — **S**
9. **m3** — Utiliser `(naturalWidth, naturalHeight)` pour `cylinderFocalFracFor360` dans `PanoramaHorizonModal.tsx:395` — **S**
10. **m4** — Charger `camera_pa_by_target` dans `evaluate_plan` (`api/routes/planner.py:240`) — **S**
11. **m6** — Corriger l'arrondi `60s`/`60.0"` dans `exporter.py:54-69` et `format.ts:85-91` — **S**
12. **m7 + m8 + m9** — Aligner `HorizonEditor.tsx` sur mobile, détruire les `PyProxy` / annuler `syncTimer` dans `worker.ts`, propager `twilightMode` et `isSmartTelescope` sur mobile — **M**
13. **m10 + m11** — Utiliser des fichiers temporaires uniques dans les caches disque ; verrou + rollback sur `UpdaterService` — **M**
14. **I1–I4** — Ajouter `LICENSE` / `THIRD_PARTY_LICENSES.md`, corriger `Image.Resampling.LANCZOS`, ajouter les `.catch()` manquants et nettoyer l'état dans `HorizonSight.tsx` — **S**

## 7. Droit de réponse de l'auteur (à remplir par l'IA A)

| ID | Réponse (ACCEPTÉ / CONTESTÉ / PRÉCISÉ) | Argument ou preuve | Commit du correctif |
|---|---|---|---|
| C1 | ACCEPTÉ | Droite du capteur = PA − 90° dans `optics._gnomonic_offset_to_radec`. Test : décalage comparé à `astropy` (`position_angle`) et P1 bien à l'Est de P2. Script 01 rejoué : erreur 0,0001° (C1 a) et 0,00° (C1 b). | `cee4f92` |
| M1 | ACCEPTÉ + PRÉCISÉ | Deux causes et non une : k = 3 par fenêtre **et** `_keep_top_pairs(limit=6)` (6 paires peuvent n'impliquer que 3 cibles ; k = 4 seul ne suffit pas, vérifié). Correctif : k = 4 + sélection récursive (profondeur 2, ≤ 7 paires) qui garde la meilleure paire compatible pour toute exclusion de 2 cibles. Script 02 : cas minimal à 4 cibles → 3 plans. Le « cas réel » du rapport (Lyon, 15/07, 4 × 60 min) est infaisable : nuit astronomique de 229 min < 4 × 60 + 3 × 5 = 255 min (`docs/audits/2026-12-19-reponse/m1_nuit.py`). Gravité : sur 108 nuits balayées (`m1_scan.py`), aucun résultat changé par le correctif → en pratique plutôt Mineur. Voir aussi la remarque R1. | `5bd004b` |
| M2 | ACCEPTÉ | Clé `(total, fill)` : l'orientation automatique retient la plus grande marge. Script 01 : auto → PA 90°, identique à l'optimum. | `f9f7ccc` |
| M3 | ACCEPTÉ | `allow_inf_nan=False` (Rig : 5 champs, ObservationLog : 2), `Orientation.camera_pa_deg` fini et borné à [0, 180[ ; `Database.transaction()` et `import_config` transactionnel. Rejeu `docs/audits/2026-12-19-reponse/m3_rejeu.py` : 422 / 400 / 400 puis 200 / 200. Le script 03 s'arrête désormais à M3 (`KeyError: 'rig'`) parce que `POST /api/rigs` répond 422 : c'est la preuve du correctif ; le script n'a pas été modifié. | `a1937ae` |
| M4 | ACCEPTÉ | `AwareDatetime` sur `CustomSlotSpec` et `PlannedSlot` (les deux interfaces envoient `toISOString()`, donc en `Z`). Script 03 : 422 sur `/api/planner/evaluate` et `/api/exports/pdf`. | `9edb485` |
| M5 | ACCEPTÉ | Clé de tri `(curated is not None, -(rank or 0))`. Script 03 : avant, non curatées dès l'index 638 et curatées de rang ≥ 1000 dès 954 ; après, curatées dès 639 et non curatées dès 850. | `77d5e2f` |
| M6 | ACCEPTÉ | `key={idx}` dans `SitesPage.tsx` et `SiteEditor.tsx` (mobile). Tests jsdom : le focus reste dans le champ pendant la frappe. Ajout de jsdom et Testing Library en devDependencies (frontend et mobile). | `f7ec0bd` |
| m1 | ACCEPTÉ | `raw_fill_single` calculé par `_projected_ellipse_spans` à l'angle retenu. Script 01 : TIGHT, comme attendu. | `7fae6b1` |
| m2 | ACCEPTÉ | PNG illisible (`OSError`) → repli hors ligne (`offline_fallback=True`) au lieu d'un HTTP 500. Partie du script 03 non atteinte (voir M3) : couverte par un test. | `e7e8bd3` |
| m3 | ACCEPTÉ + PRÉCISÉ | Le correctif proposé (`naturalWidth`) serait faux avec un recadrage : il faut la largeur recadrée. Fonction pure `workViewGeometry` (`utils/panoramaHorizon.ts`) testée. Le script 05 réimplémente l'ancienne formule et affiche donc toujours les anciens chiffres. | `55c5d4b` |
| m4 | ACCEPTÉ | `evaluate` transmet les angles mémorisés ; `evaluate_custom_plan` prend `spec.camera_pa_deg`, sinon l'angle mémorisé. Gravité mineure confirmée : les interfaces envoient toujours l'angle. Script 03 : 42,0°. | `91a60b2` |
| m5 | ACCEPTÉ | Identifiants de sites et de rigs importés limités à `[A-Za-z0-9_-]{1,64}` (l'application crée des `uuid[:8]`) ; nom du fichier `.hrz` assaini à l'export. Script 03 : import → 400. | `ee30ab1` |
| m6 | ACCEPTÉ + PRÉCISÉ | Arrondi au dixième de seconde (Python) ou à la seconde (TS), puis décomposition entière. `formatDecDms` (TS) tronque (`Math.floor`) et ne pouvait pas produire 60 : inchangé. Le mobile partage `format.ts`. Script 05 : `01h 00m 00s` et `00h 00m 00s` ; Python : `01h 00m 00.0s`, `00h 00m 00.0s`, `+11° 00' 00.0"`. | `37cff90` |
| m7 | ACCEPTÉ | Copie non triée pendant le glisser (comme sur mobile), liste triée remontée au relâchement. Test jsdom du scénario du rapport (point à 100° glissé au-delà de 120°) : avant, le voisin finissait à 130°. | `1ff2c99` |
| m8 | ACCEPTÉ + PRÉCISÉ | Gravité surestimée : Pyodide 314 libère les proxies non détruits au ramasse-miettes (`FinalizationRegistry`), sans délai garanti ; Emscripten tolère deux `syncfs` simultanés (travail en double). Corrigé quand même : `callApp` détruit chaque proxy, y compris en cas d'erreur ; `syncScheduler` annule la sauvegarde différée et sérialise les sauvegardes. 4 tests, rouges sur une copie de l'ancien comportement. | `e1eb6fc` |
| m9 | ACCEPTÉ | Mobile : `twilightMode` transmis au catalogue, au détail et aux saisons ; `isSmartTelescope` transmis au graphique (Soirée et fiche) et libellé « culmination ». Le badge « Flip méridien » était déjà exclu pour les smartscopes par le planificateur (`planner.py:325`). | `4ccf6a6` |
| m10 | ACCEPTÉ (PROBABLE → CONFIRMÉ) | Reproduit : 8 fils × 30 tours → environ 190 `FileNotFoundError` sur l'ancien code, à chaque exécution. Fonction partagée `storage/files.py:write_bytes_atomic` (temporaire unique `mkstemp` dans le même dossier, supprimé en cas d'échec) utilisée par les trois services. | `0070930` |
| m11 | ACCEPTÉ (PROBABLE → CONFIRMÉ) | Verrou non bloquant : un second appel est refusé (409 par la route existante). `git reset --hard <ancien SHA>` si une étape échoue après le pull (arbre vérifié propre au départ, rien de local n'est perdu) : la mise à jour reste proposée. Limite : `frontend/dist` n'est pas versionné ; un build interrompu peut l'avoir vidé, il est reconstruit au réessai. | `f4c97cc` |
| I1 | PRÉCISÉ | Exact pour `LICENSE` (dépôt public sans licence), mais l'attribution n'était pas absente : le README créditait déjà OpenNGC (CC-BY-SA-4.0) et Stellarium. Décision du propriétaire : pas de licence pour le code. Ajout de `THIRD_PARTY_LICENSES.md` (données dérivées d'OpenNGC redistribuées sous CC-BY-SA-4.0, Stellarium, DejaVu) et d'un lien depuis le README. | `1e392ae` |
| I2 | ACCEPTÉ + PRÉCISÉ | `Image.Resampling.LANCZOS` (5 occurrences). Typage seulement : Pillow 13 accepte toujours `Image.LANCZOS`, sans avertissement. `mypy scripts` : 12 → 7 erreurs. Extension de mypy à `tests/` et `scripts/` en CI non faite (28 erreurs sans rapport) : proposée comme chantier séparé. | `3d02d26` |
| I3 | ACCEPTÉ | Erreurs affichées dans l'alerte existante de chaque page (catalogue, journal, export `.hrz`). Tests jsdom : vitest signalait des « Unhandled Rejection » avant. | `4a34b78` |
| I4 | ACCEPTÉ (PROBABLE → CONFIRMÉ) + PRÉCISÉ | Plus grave qu'« Info » : une visée en cours au changement de capteur se terminait après la remise à zéro, recalait l'azimut sur des mesures des deux capteurs et repassait en tracé (l'avertissement disparaissait) ; une visée de fermeture passait à « refermé » sans azimut calé ; un trait ouvert reprenait après recalage. Visée et trait sont maintenant abandonnés. Tests jsdom avec capteur simulé. | `649ec24` |

### Rejeu des preuves et vérifications (round 2)

- Scripts `01`, `02`, `04` et `05` : exécution complète, sorties conformes aux correctifs (détails dans le tableau).
- Script `03` : M4, M5, m4 et m5 conformes ; il s'arrête ensuite à M3 (voir M3), si bien que m2 et m6 (Python) ne sont plus atteints : ils sont couverts par des tests et, pour m6, par un rejeu manuel des valeurs du rapport.
- Scripts de réponse : `docs/audits/2026-12-19-reponse/` (`m1_nuit.py`, `m1_scan.py`, `m3_rejeu.py`).
- Outils : `ruff check`, `ruff format --check`, `mypy src` sans erreur ; `pytest` 257 réussis ; frontend `tsc` + `vitest` 118 réussis ; mobile `tsc` + `vitest` 118 réussis.

### Remarque nouvelle R1 (non corrigée) — Mode 4 cibles et grille de 15 min · Mineur · CONFIRMÉ

`_optimize_schedule` place les coupures sur une grille de 15 min qui commence à la durée minimale du créneau. Pour 4 × 45 min avec 5 min de transition, il faut donc 215 min de nuit et non 195. Exemple : Lyon, 09/07/2026, nuit astronomique de 208 min → aucun plan à 4 cibles, alors que 3 cibles passent (`m1_scan.py`). Limite préexistante, indépendante de M1 ; laissée à la décision du propriétaire.

## 8. Contre-vérification (à remplir par l'auditeur, round 2)

Contre-vérification effectuée sur `72f9bfa` (`v0.58.1`, incluant les correctifs `cee4f92` à `1e392ae`).

| ID | Verdict (CLOS / ROUVERT / MAINTENU) | Vérification effectuée |
|---|---|---|
| C1 | **CLOS** | Diff `cee4f92` relu (`optics.py:93-94`, signe `dx_deg` inversé + tests contre Astropy et ordre P1/P2). Script `01_mosaic_optics.py` rejoué : erreur `0,0001°` contre Astropy sur PA 0°/35°/90°/125°, et `0,00° (0,0′)` entre aperçu visuel et tableau J2000 sur M42, NGC7000, M31 et IC1805. |
| M1 | **CLOS** | Diff `5bd004b` relu et validé mathématiquement : `k = 4` + sélection récursive `_pick_pairs` (profondeur 2, ≤ 7 paires/masque) garantissant sans perte la meilleure paire disjointe pour toute exclusion de 2 cibles. Script `02` rejoué : cas minimal 4 cibles → `3 plans`. Précision de l'auteur sur le « cas réel » du rapport (Lyon, 15/07/2026, 4×60 min) **vérifiée et reconnue** (`m1_nuit.py` : nuit astronomique de `229 min < 255 min`, cas effectivement infaisable par durée de nuit ; la seconde cause dans `_keep_top_pairs` identifiée par l'auteur était également réelle). |
| M2 | **CLOS** | Diff `f9f7ccc` relu (`key = (total, fill)`). Script `01` rejoué : `45′×8′` et `55′×15′` (PA=0°) sur capteur paysage choisissent désormais `PA=90°` (`fill=0,513` et `0,626`). |
| M3 | **CLOS** | Diff `a1937ae` relu (`allow_inf_nan=False`, bornes `[0, 180)` sur `Orientation.camera_pa_deg`, `Database.transaction()` thread-local). Rejeu `m3_rejeu.py` (`422 / 400 / 400`, puis `200 / 200`) et vérifications complémentaires sur `Site`, `HorizonPoint`, `Rig` (`reducer_factor`, `mosaic_overlap_pct`) et `ObservationProject` (`goal_hours`) : tous rejettent `NaN` et `1e309` en `422`. Note résiduelle hors périmètre SQLite : voir `R2`. |
| M4 | **CLOS** | Diff `9edb485` relu (`AwareDatetime` sur `CustomSlotSpec` et `PlannedSlot`). Script `03` rejoué : `HTTP 422` sur `/api/planner/evaluate` et `/api/exports/pdf` avec dates naïves. |
| M5 | **CLOS** | Diff `77d5e2f` relu (`it.target.curated_rank is not None, -(it.target.curated_rank or 0)`). Script `03` rejoué : les 211 cibles curatées visibles de rang ≥ 1000 démarrent à l'index `639` (`ARP141`), avant les 315 cibles non curatées (à partir de `850`). |
| M6 | **CLOS** | Diff `f7ec0bd` relu (`key={idx}` dans `SitesPage.tsx` et `SiteEditor.tsx`) et tests jsdom passés (PC + mobile) vérifiant le maintien du focus lors de la saisie multi-chiffres. |
| m1 | **CLOS** | Diff `7fae6b1` relu (`raw_fill_single` calculé via `_projected_ellipse_spans` à `chosen_pa`). Script `01` rejoué : Seestar S50 + cible `37′×10′` à PA=90° retourne désormais `TIGHT`. |
| m2 | **CLOS** | Diff `e7e8bd3` relu (`except OSError:` dans `SkyPreviewService.fetch_cutout`). Rejeu direct confirmé : PNG corrompu retourne `SkyPreviewResult(image_bytes=None, from_cache=False, offline_fallback=True)` sans exception. |
| m3 | **CLOS** | Diff `55c5d4b` relu (`workViewGeometry` dans `panoramaHorizon.ts` prenant en compte le recadrage `trim` — amélioration pertinente par rapport à `naturalWidth` seul). Vérifié via Node : `12000×1000` plein → `focal=1,9099`, `15000×1000` plein → `2,3873`, `12000×1000` recadré 50 % → `0,9549`. |
| m4 | **CLOS** | Diff `91a60b2` relu (`camera_pa_by_target=c.rigs.camera_pa_map(rig.id)` dans `evaluate_plan` et résolution dans `evaluate_custom_plan`). Script `03` rejoué : `42,0°` retourné quand le champ est omis. |
| m5 | **CLOS** | Diff `ee30ab1` relu (`_SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")` dans `ConfigBundle` + assainissement `re.sub` dans `sites.py:116`). Script `03` rejoué : `import-config -> HTTP 400`, `export-hrz -> HTTP 404`. |
| m6 | **CLOS** | Diff `37cff90` relu (arrondi avant décomposition en dixièmes côté Python et secondes côté TS). Rejeu direct Python (`01h 00m 00.0s`, `00h 00m 00.0s`, `+11° 00' 00.0"`) et script `05` TS (`01h 00m 00s`, `00h 00m 00s`, `05h 36m 00s`). |
| m7 | **CLOS** | Diff `1ff2c99` relu (copie non triée `drag.pts` pendant le glisser, tri au `handlePointerUp`, aligné sur mobile) + test jsdom passé. |
| m8 | **CLOS** | Diff `e1eb6fc` relu (`request.ts` : `callApp` détruit `fn`, `app`, `headers` et `result` dans `finally` ; `syncScheduler` annule le timer et sérialise les sauvegardes ; `syncToDisk` résout toujours, donc la chaîne ne peut pas se bloquer) + 4 tests unitaires passés. Précision sur `FinalizationRegistry` prise en note. |
| m9 | **CLOS** | Diff `4ccf6a6` relu (`twilightMode` propagé à `TargetsPage` et `TargetScreen`, `isSmartTelescope` transmis à `TouchAltitudeChart` sur Soirée et Fiche, libellé « culmination ») + tests jsdom passés. |
| m10 | **CLOS** | Diff `0070930` relu (`storage/files.py:write_bytes_atomic` avec `tempfile.mkstemp` dans `path.parent` et suppression sur erreur, utilisé par `weather.py`, `sky_preview.py` et `target_image.py`) + test concurrent passé. |
| m11 | **CLOS** | Diff `f4c97cc` relu (`_apply_lock` non bloquant + `git reset --hard <old_sha>` en cas d'échec post-pull) + tests unitaires passés. Limite documentée (`frontend/dist` non versionné) claire et acceptable. |
| I1 | **CLOS** | Diff `1e392ae` relu (`THIRD_PARTY_LICENSES.md` + lien dans `README.md`). Précision vérifiée : `README.md:412` créditait effectivement déjà OpenNGC (CC-BY-SA-4.0) et Stellarium ; la redistribution des dérivés OpenNGC sous CC-BY-SA-4.0 est désormais explicitement documentée tout en respectant le choix du propriétaire sur la licence du code. |
| I2 | **CLOS** | Diff `3d02d26` relu (`Image.Resampling.LANCZOS` sur les 5 occurrences dans `scripts/build_android_icons.py`). Décision de ne pas étendre `mypy` à `tests/`/`scripts/` en CI dans ce lot cohérente. |
| I3 | **CLOS** | Diff `4a34b78` relu (`.catch(...)` + affichage d'alerte sur `CatalogPage.tsx`, `JournalPage.tsx` et `SitesPage.tsx`) + tests jsdom passés. |
| I4 | **CLOS** | Diff `649ec24` relu (`aimSamples.current = null`, `setAiming(null)`, `stroke.current = null`, `setTracing(false)` au changement de source capteur dans `HorizonSight.tsx`) + tests jsdom passés. Gravité réelle effectivement plus élevée qu'« Info » comme précisé par l'auteur. |

### Contrôles de non-régression (round 3 sur `72f9bfa`)
- `uv run --extra dev ruff format --check src tests scripts` : **PASS** (80 fichiers).
- `uv run --extra dev ruff check src tests scripts` : **PASS**.
- `uv run --extra dev mypy src` : **PASS** (43 fichiers).
- `uv run --extra dev pytest -q` : **PASS** (`257 passed, 22 warnings`).
- `cd frontend && npm test && npm run build` : **PASS** (`118 passed`, build Vite OK).
- `cd mobile && npm test && npx tsc --noEmit` : **PASS** (`21 test files, 118 passed`, `tsc` OK).
- Précision astronomique (`04_astro_accuracy_vs_astropy.py`) : inchangée et conforme.

### Suivi des remarques nouvelles (hors constats clos)
- **R1 (Mineur · CONFIRMÉ · ouvert, relevé par l'auteur)** : vérifié indépendamment (`m1_scan.py` : 3 échecs faisables sur 108, tous sur Lyon `2026-07-09`, nuit de `208 min` avec `4 × 45 min + 3 × 5 min = 195 min` mais pas de grille de 15 min exigeant `215 min`). Limite préexistante laissée à l'arbitrage du propriétaire.
- **R2 (Info · CONFIRMÉ · ouvert, relevé en contre-vérification)** : `CustomSlotSpec.camera_pa_deg: float | None = None` (`src/astroplan/domain/planner.py:76`) ne porte pas `Field(default=None, ge=0.0, lt=180.0, allow_inf_nan=False)`, si bien que `POST /api/planner/evaluate` avec `"camera_pa_deg": 1e309` renvoie `HTTP 500` (sans persistance ni corruption SQLite ; à traiter à l'occasion).

### Suite donnée par l'auteur aux remarques R1 et R2 (round 4, à contre-vérifier)

| ID | Réponse | Preuve | Commit |
|---|---|---|---|
| R1 | ACCEPTÉ, corrigé | Cause : grille de coupures au pas fixe de 15 min dans `_optimize_schedule`. Elle touchait aussi le mode 3 cibles (3 × 60 min + 2 × 5 min = 190 min exigeaient 205 min). Le pas vaut désormais `(créneau + transition) / ceil((créneau + transition) / 15)` (≤ 15 min ; 12,5 min pour 45 + 5, environ 13,6 min pour 90 + 5) : des créneaux minimaux accolés tombent exactement sur la grille. `_best_subinterval` tolère 1e-6 min sur la durée minimale (pas non entiers). Test `test_short_night_fits_back_to_back_slots` (Lyon, 09/07/2026, nuit de 208 min, modes 4 × 45 et 3 × 60) : échoue avant, passe après. `m1_scan.py` : 3 échecs faisables sur 108 avant, **0 sur 108** après. Coût sur PC (catalogue curaté, modes 2 à 4, créneaux de 45 et 90 min) : de 0,22 à 0,51 s avant, de 0,22 à 0,51 s après (pire cas 4 × 45 min : 0,37 s → 0,46 s). | `d268348` |
| R2 | ACCEPTÉ, corrigé | `CustomSlotSpec.camera_pa_deg` porte `Field(default=None, ge=0.0, lt=180.0, allow_inf_nan=False)`, comme `Orientation.camera_pa_deg`. Test `test_custom_slot_camera_pa_is_validated` (`1e309`, `180`, `-1` → 422) : échoue avant (`ValueError` NaN dans `optics._panels_for_axis`, donc HTTP 500), passe après. | `49f633c` |

Vérifications sur `d268348` : `ruff format --check`, `ruff check`, `mypy src` OK ; `pytest -q tests` : 259 passed.

### Contre-vérification finale des remarques R1 et R2 (auditeur, sur `67ae050` / `v0.58.2`)

| ID | Verdict | Vérification effectuée |
|---|---|---|
| R1 | **CLOS** | Diff `d268348` relu et validé algébriquement : `tick = period / ceil(period / 15)` (sans dérive cumulative via `min_slot_min + n * tick`, tolérance `1e-6` dans `_best_subinterval`) garantit que `k` créneaux minimaux accolés (`k ∈ {2, 3, 4}`) tombent exactement sur la grille. Rejeu `m1_scan.py` : **`0` échec faisable sur 108** ; test supplémentaire sur fenêtres exactement tendues (`2×45`, `3×45`, `4×45`, `3×60`, `4×60`, `4×37` min) : `3 plans` dans chaque cas. |
| R2 | **CLOS** | Diff `49f633c` relu (`Field(default=None, ge=0.0, lt=180.0, allow_inf_nan=False)` sur `CustomSlotSpec.camera_pa_deg`). Rejeu direct sur `POST /api/planner/evaluate` : `1e309`, `NaN`, `-1`, `180` → `HTTP 422` ; `45.5` → `HTTP 200`. |

Non-régression sur `67ae050` : `ruff format --check` (80 fichiers), `ruff check`, `mypy src` (43 fichiers) OK ; `pytest -q` : **`259 passed, 22 warnings`**. Audit intégralement clos (22/22 constats + 2/2 remarques clos).

## Annexes

### A. Fichiers lus

- **Documentation & configuration** : `CLAUDE.md`, `README.md`, `pyproject.toml`, `.gitignore`, `.githooks/post-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/bump_version.py`, `scripts/build_mobile_assets.py`, `scripts/build_android_icons.py`, `scripts/creer_raccourci_linux.sh`, `scripts/creer_raccourci_macos.sh`, `scripts/creer_raccourci_windows.ps1`.
- **Backend Python (`src/astroplan/` — 42/42 fichiers lus)** :
  - Racine : `__init__.py`, `config.py`, `cli.py`, `mobile.py`.
  - `domain/` : `models.py`, `horizon.py`, `optics.py`, `astronomy.py`, `filters.py`, `requirements.py`, `season.py`, `night_summary.py`, `planner.py`.
  - `catalog/` : `repository.py`.
  - `storage/` : `database.py`, `presets.py`, `repositories.py`.
  - `services/` : `weather.py`, `week_ahead.py`, `geocoding.py`, `sky_preview.py`, `target_image.py`, `config_exchange.py`, `diagnostics.py`, `updater.py`, `exporter.py`.
  - `api/` : `app.py`, `deps.py`, `routes/sites.py`, `routes/rigs.py`, `routes/catalog.py`, `routes/planner.py`, `routes/journal.py`, `routes/weather.py`, `routes/exports.py`, `routes/system.py`.
  - Tests consultés : `tests/domain/test_optics.py`.
- **Frontend web (`frontend/`)** : `package.json`, `vite.config.ts`, `src/App.tsx`, `src/types/astro.ts`, `src/api/transport.ts`, `src/api/client.ts`, `src/pages/{PlannerPage,CatalogPage,SitesPage,RigsPage,JournalPage}.tsx`, `src/components/{MosaicPreview,TargetImageModal,HorizonEditor,NightTimeline,AltitudeChart,PanoramaHorizonModal,NumberInput,SiteMap,WeatherGrid,WeekAheadList,NightSummaryBanner,TargetThumbnail,ErrorBoundary,CollapsibleSection,TypeMultiSelect}.tsx`, `src/utils/{framing,horizonSimplify,skyPosition,sessions,panoramaHorizon,format,logger,theme,weather,rigPresets,configExchange}.ts`.
- **Application mobile (`mobile/`)** : `package.json`, `vite.config.ts`, `capacitor.config.ts`, `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/java/fr/astroplan/app/MainActivity.java`, `src/App.tsx`, `src/engine/{worker,engine,boot,protocol}.ts`, `src/shell/{logic,update,splash,Splash,PickSheets,UpdateBanner,systemBars,problems,overlayBack,TopBar}.ts(x)`, `src/pages/{TonightPage,TargetsPage,SettingsPage}.tsx`, `src/pages/chart/{TouchAltitudeChart,altitude}.ts(x)`, `src/pages/targets/{FramingViewer,PhotoViewer,TargetScreen,Thumb,FiltersSheet,apiImages,filters,photoGestures,usePinchZoom}.ts(x)`, `src/pages/tonight/{plan,prefetch,useWeather,weather,SessionsSheet,WeatherBanner,WeatherSheet,OptionsSheet}.ts(x)`, `src/pages/settings/{SiteEditor,RigEditor,ConfigScreen,HorizonChart,horizonChart,shareFile}.ts(x)`, `src/pages/settings/sight/{pointing,position,sweep,useOrientation,HorizonSight}.ts(x)`.

### B. Scripts de preuve et sorties

Tous les scripts ont été exécutés depuis la racine du dépôt sur le commit `81b70ea` :

1. **`docs/audits/2026-12-19-preuves/01_mosaic_optics.py`** (`C1`, `M2`, `m1`) :
   ```text
   === C1 (a) : _gnomonic_offset_to_radec vs Astropy directional_offset_by ===
     PA=  0.0° dx=+1° : attendu=( 82.8156°,  -5.3892°) obtenu=( 84.8243°,  -5.3892°) -> erreur=1.9999°
     PA= 35.0° dx=+1° : attendu=( 82.9980°,  -4.8159°) obtenu=( 84.6435°,  -5.9629°) -> erreur=1.9999°
     PA= 90.0° dx=+1° : attendu=( 83.8200°,  -4.3900°) obtenu=( 83.8200°,  -6.3899°) -> erreur=1.9999°
     PA=125.0° dx=+1° : attendu=( 84.3954°,  -4.5706°) obtenu=( 83.2431°,  -6.2088°) -> erreur=1.9999°

   === C1 (b) : Panneaux J2000 backend vs aperçu visuel (MosaicPreview / FramingViewer) ===
     M42     sur s50  (2x2, PA=  0.0°) : erreur max=0.61° (36.6′) | P1 aperçu=(84.125°, -4.847°) vs tableau=(83.513°, -4.847°)
     NGC7000 sur n200 (2x2, PA= 90.0°) : erreur max=1.43° (85.8′) | P1 aperçu=(315.484°, +43.812°) vs tableau=(315.500°, +45.242°)
     M31     sur s50  (3x4, PA=  0.0°) : erreur max=1.83° (109.7′) | P1 aperçu=(11.922°, +42.348°) vs tableau=(9.448°, +42.347°)
     IC1805  sur n200 (3x2, PA=  0.0°) : erreur max=1.43° (85.8′) | P1 aperçu=(39.717°, +62.404°) vs tableau=(36.629°, +62.404°)

   === M2 : Orientation auto inversée en 1 panneau ===
     Capteur paysage : 101.0′ (largeur) × 67.5′ (hauteur)
     Cible 45′×8′ (PA=0°) : auto -> PA=0°, fill=0.767, status=OPTIMAL | PA=90° (optimal) -> fill=0.513, status=OPTIMAL
     Cible 55′×15′ (PA=0°) : auto -> PA=0°, fill=0.938, status=OPTIMAL | PA=90° (optimal) -> fill=0.626, status=OPTIMAL

   === m1 : raw_fill_single ignore l'orientation réelle sur télescope fixe ===
     S50 (43.0′×76.6′, PA fixe 0°), cible 37′×10′ à PA=90° : occupation réelle largeur=86.0%, fill_ratio=0.989 -> status=OPTIMAL (attendu : TIGHT)
   ```

2. **`docs/audits/2026-12-19-preuves/02_planner_4targets_pigeonhole.py`** (`M1`) :
   ```text
   === Cas minimal : 6 cibles valides visibles toute la nuit ===
     target_count=1 -> plans=3, candidates=6, warnings=[]
     target_count=2 -> plans=3, candidates=6, warnings=[]
     target_count=3 -> plans=3, candidates=6, warnings=[]
     target_count=4 -> plans=0, candidates=6, warnings=["Aucun plan ne satisfait tous les critères pour cette nuit (vérifier la durée minimale par objet, l'horizon ou les cibles épinglées)."]

   === Cas réel : catalogue curaté complet (1 285 cibles) + 3 projets IN_PROGRESS ===
     2026-07-15 target_count=3 -> plans=3, candidates=698, warnings=[]
     2026-07-15 target_count=4 -> plans=0, candidates=698, warnings=["Aucun plan ne satisfait tous les critères pour cette nuit (vérifier la durée minimale par objet, l'horizon ou les cibles épinglées)."]
   ```

3. **`docs/audits/2026-12-19-preuves/03_api_validation_and_persistence.py`** (`M3`, `M4`, `M5`, `m2`, `m4`, `m5`, `m6`) :
   ```text
   === M4 : datetimes naïfs (HTTP 500 au lieu de 422) ===
     POST /api/planner/evaluate (datetime naïf) -> HTTP 500
     POST /api/exports/pdf (datetime naïf)      -> HTTP 500

   === M5 : tri /api/catalog/tonight (curated_rank >= 1000) ===
     Cibles curatées rang >= 1000 : 286 / 1285 (max=1285)
     Visibles=1165 ; 315 non-curatées à partir de l'index 638 ; 211 curatées (rang>=1000) reléguées à partir de (954, 'ARP141', 1000)

   === m4 : /api/planner/evaluate ignore camera_pa_deg persisté ===
     Orientation en DB = 42.0° ; evaluate_plan (champ omis) retourne : 0.0°

   === m5 : Content-Disposition via site.id importé ===
     import-config -> HTTP 200 ; export-hrz -> HTTP 200
     Content-Disposition = attachment; filename="horizon_evil"; filename="pwned.exe.hrz"

   === M3 : Infinity / NaN -> corruption SQLite & HTTP 500 ===
     POST /api/rigs (focal=1e309) -> HTTP 201 (focal sérialisé=None) ; plan avec ce rig -> HTTP 500
     import-config (camera_pa_deg=NaN)   -> HTTP 500
     import-config (camera_pa_deg=1e309) -> HTTP 200 ; GET orientation -> HTTP 500 ; POST /api/planner/plan -> HTTP 500

   === m2 : SkyPreviewService sur PNG corrompu ===
     Exception non interceptée : UnidentifiedImageError: cannot identify image file <_io.BytesIO object at ...>

   === m6 (Python) : format_ra_hms / format_dec_dms arrondi 60.0 ===
     format_ra_hms(14.9999)  = '00h 59m 60.0s'
     format_ra_hms(359.9999) = '23h 59m 60.0s'
     format_dec_dms(10.99999) = '+10° 59\' 60.0"'
   ```

4. **`docs/audits/2026-12-19-preuves/04_astro_accuracy_vs_astropy.py`** (contrôle précision indépendant) :
   ```text
   === 1. Backend compute_targets_visibility vs Astropy AltAz ===
     Sans réfraction (1776 pts, arrondi API 0.01° inclus) : Δalt méd=0.0025° (9.0") max=0.0052° (18.6") | Δaz méd=0.0025° max=0.0051°
     Avec réfraction standard (alt >= 20°, 729 pts) : Δalt méd=1.01′ max=2.88′

   === 2. Client skyPosition.ts (Soleil, Lune, Polaire) vs Astropy ===
     Soleil  (n= 98, alt>=5°) : Δalt méd=0.003° max=0.009° | Δaz méd=0.003° max=0.013° | sep méd=0.005° max=0.011°
     Lune    (n= 92, alt>=5°) : Δalt méd=0.043° max=0.292° | Δaz méd=0.049° max=0.886° | sep méd=0.075° max=0.364°
     Polaire (n=146, alt>=5°) : Δalt méd=0.004° max=0.009° | Δaz méd=0.006° max=0.019° | sep méd=0.006° max=0.009°
   ```

5. **`docs/audits/2026-12-19-preuves/05_frontend_panorama_and_format.mjs`** (`m3`, `m6`) :
   ```text
   === m3 : PanoramaHorizonModal clamp workH >= 80 ===
     Panorama 360° standard (8000x1600, ratio 5:1):
       workW=720, workH=144 (non clampé=144) | focalFrac réel=0.796 vs modal=0.796 | alt(Δy=0.35) réelle=23.74° vs calculée=23.74° (erreur=+0.00°)
     Panorama smartphone large (12000x1000, ratio 12:1):
       workW=720, workH=80 (non clampé=60) | focalFrac réel=1.910 vs modal=1.432 | alt(Δy=0.35) réelle=10.38° vs calculée=13.73° (erreur=+3.35°)
     Panorama smartphone ultra-large (15000x1000, ratio 15:1):
       workW=720, workH=80 (non clampé=48) | focalFrac réel=2.387 vs modal=1.432 | alt(Δy=0.35) réelle=8.34° vs calculée=13.73° (erreur=+5.39°)

   === m6 (TypeScript) : arrondi 60s dans formatRaHms ===
     formatRaHms(14.9999) = "00h 59m 60s"
     formatRaHms(359.9999) = "23h 59m 60s"
     formatRaHms(83.9999) = "05h 35m 60s"
   ```

### C. Pistes écartées

- **Précision de `_vectorized_altaz_from_cirs` et `skyPosition.ts`** : vérifiées indépendamment contre Astropy (`04_astro_accuracy_vs_astropy.py`) ; les écarts sont négligeables (≤ 18,6″ côté backend sans réfraction, ≤ 0,36° pour la Lune côté client vs tolérance de 3° du viseur d'horizon).
- **Persistance des caches GET sous Pyodide/IDBFS (`mobile.py` `writes=False`)** : `mobile/src/engine/worker.ts:65-69` planifie bien un `syncToDisk(py)` différé (2 s) après les requêtes GET, donc les caches d'images/météo sont bien persistés en IDBFS.
- **Signe de la correction de dérive de fermeture du viseur d'horizon (`sweep.ts:116-117`) et matrices Euler/quaternion (`pointing.ts`)** : vérifiés algébriquement exacts (`azDeg - shift` compense bien une dérive linéaire positive).
- **Protection CSRF (`api/app.py:109-121`)** : vérifie correctement l'essence MIME `application/json` (résistant à `text/plain` ou `application/x-www-form-urlencoded`) ou l'en-tête personnalisé `X-AstroPlan: 1`.
- **Injection XML dans ReportLab (`services/exporter.py:540-617`)** : tous les textes utilisateurs injectés dans `Paragraph` passent par `xml_escape(...)` ; les chaînes directes dans `Table` ne sont pas parsées comme XML par ReportLab.
- **Fuite de coordonnées GPS dans `diagnostics.py`** : la rédaction JSON des coordonnées s'exécute avant troncature des corps de requêtes.
- **Compatibilité `PIL.Image.LANCZOS` au runtime (`scripts/build_android_icons.py`)** : testé sous Pillow 13.0.0 (`hasattr(Image, "LANCZOS") == True`), l'attribut reste présent au runtime ; l'anomalie est donc uniquement un défaut de typage/obsolescence classé en `I2`.
