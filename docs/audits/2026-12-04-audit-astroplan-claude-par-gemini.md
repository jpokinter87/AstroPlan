# Audit de code — AstroPlan (v0.26.0 : cibles libres par AD/Déc)

| Champ | Valeur |
|---|---|
| Auteur du code | Claude Opus 5.5 (session `session_01RKRbZRoPSsut8ohgUQefBp`) |
| Auditeur | Gemini (Antigravity) |
| Date | 2026-12-04 |
| Dépôt / SHA audité | `/home/jp/PythonProject/AstroPlan` @ `f15e4c3` (fonctionnalité : `653c0d5`, release `v0.26.0`) |
| Périmètre | Évolutions depuis `v0.25.0` (`bd6dab9..f15e4c3`) : `pinned_free_targets` (`FreeTargetSpec`, `POST /api/planner/plan`) et ses interactions avec `domain/planner.py`, `domain/optics.py`, `api/routes/planner.py`, `api/routes/exports.py`, `services/exporter.py`, `catalog/repository.py`, `tests/api/test_api.py`. — Exclus : fonctionnalités antérieures déjà auditées. |
| Round | 1 (audit initial) |

## 1. Synthèse exécutive

L'amélioration apportée en `v0.26.0` (`653c0d5`, « cibles libres par AD/Déc épinglées dans le plan de nuit » pour l'intégration DriftApp) est **propre, concise (29 lignes de code applicatif + 78 lignes de tests)** et s'intègre naturellement dans le pipeline existant (`plan_night`, `curves_by_target`, sauvegarde/relecture de session, exports PDF/JSON/CSV).

L'audit met toutefois en évidence **3 défauts majeurs** et **3 défauts mineurs** tous confirmés par preuve exécutable :
1. **`M1`** : `major_axis_arcmin` n'a ni borne supérieure ni rejet d'`Infinity` ; comme une cible épinglée contourne le rejet `MOSAIC_TOO_LARGE` et que `analyze_framing` matérialise systématiquement tous les panneaux `rows × cols`, une taille erronée génère des dizaines de milliers de panneaux (19 600 panneaux / 1,46 Mo pour `10000`), bloque le serveur en boucle CPU/OOM (`1e308`) ou déclenche une HTTP `500` (`1e309`).
2. **`M2`** : la résolution `c.catalog.get(free.name) or free.to_target()` ne vérifie pas la proximité angulaire des coordonnées : un nom homonyme d'un alias du catalogue (ex. `"C 1"` aux coordonnées de `PN MWP 1`) remplace silencieusement l'objet demandé par un tout autre objet du ciel (`NGC188` à > 40°).
3. **`M3`** : l'absence de déduplication des cibles épinglées et des noms libres permet qu'un doublon (`M31` dans `pinned_target_ids` + `pinned_free_targets`) **éjecte silencieusement** une seconde cible épinglée, ou qu'un second objet libre de même nom (après `.strip()`) écrase silencieusement les coordonnées du premier.

**Verdict** : utilisable pour le cas nominal DriftApp, mais corriger **`M1`, `M2`, `M3`** (effort S chacun) avant exposition large ou saisie utilisateur libre.

| Gravité | Nombre | Dont CONFIRMÉ |
|---|---|---|
| Critique | 0 | 0 |
| Majeur | 3 | 3 |
| Mineur | 3 | 3 |
| Info | 2 | — |

## 2. Méthode et contrôles automatiques

- **Contrôles automatiques exécutés sur `f15e4c3`** :
  - `uv run --extra dev ruff format --check src tests scripts` : **OK** (`65 files already formatted`).
  - `uv run --extra dev ruff check src tests scripts` : **OK** (`All checks passed!`).
  - `uv run --extra dev mypy src` : **OK** (`Success: no issues found in 40 source files`).
  - `uv run --extra dev pytest -q` : **OK** (`155 passed, 22 warnings in 22.38s`, incluant les 5 nouveaux tests de `653c0d5`).
  - `cd frontend && npm test && npm run build` : **OK** (`9 test files, 55 passed`, build `v0.26.0` OK en `732 ms`).
- **Fichiers lus** : voir annexe A.
- **Script de preuve autonome** : `docs/audits/2026-12-04-preuves/verify_v026_free_targets.py` (voir annexe B).
- **Limites de l'audit** : l'appelant externe DriftApp n'est pas présent dans ce dépôt ; l'audit porte donc sur le contrat REST d'AstroPlan et ses consommateurs internes.

## 3. Points forts

- **Conception minimale et idiomatique** : réutilisation directe de `Target`, `PlanRequest`, `compute_targets_visibility`, `SavedSession` sans duplication de logique ni migration SQLite.
- **Séparation propre des responsabilités** : le domaine `domain/planner.py` n'a pas été pollué par la distinction « catalogue vs libre » ; la conversion reste cantonnée à la frontière API (`FreeTargetSpec.to_target()`).
- **Couverture nominale soignée** : les 5 tests ajoutés dans `tests/api/test_api.py` vérifient les cas courants (cible libre seule, avec complément, reprise de fiche catalogue, coordonnées hors bornes, round-trip de session sauvegardée).
- **Compatibilité exports** : une cible libre s'exporte sans erreur en JSON, CSV et PDF (avec échappement XML `xml_escape` déjà en place dans le PDF).

## 4. Constats

### M1 — `FreeTargetSpec.major_axis_arcmin` sans borne supérieure ni rejet d'`Infinity` : explosion mémoire/CPU ou HTTP 500 · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:43` (en interaction avec `src/astroplan/domain/planner.py:747-751` et `src/astroplan/domain/optics.py:189-222`)
- **Constat** : `major_axis_arcmin: float = Field(default=10.0, gt=0.0)` n'impose ni borne supérieure (`le=...`) ni `allow_inf_nan=False`. Or une cible épinglée n'est pas filtrée lorsqu'elle dépasse `max_mosaic_panels` (`domain/planner.py:747`), et `analyze_framing` appelle toujours `_build_mosaic_panels(rows, cols)` même en statut `MOSAIC_TOO_LARGE` (`optics.py:214-222`).
- **Preuve / scénario** :
  - `major_axis_arcmin=10000.0` (ex. erreur d'unité arcsec/arcmin) → `status=200`, **`19 600` panneaux générés**, réponse JSON de **`1 463 614` octets**.
  - `major_axis_arcmin=1e308` → boucle CPU/OOM bloquant le serveur dans `_build_mosaic_panels` (tué après 16 s lors de la vérification).
  - `major_axis_arcmin=1e309` (`Infinity` JSON) → **`status=500 Internal Server Error`** (`OverflowError` dans `math.ceil`).
  - Sortie du script `verify_v026_free_targets.py` :
    `[M1a] major_axis_arcmin=10000 -> status=200 panels=19600 bytes=1463614`
    `[M1b] major_axis_arcmin=1e309 (Infinity) -> status=500 body='Internal Server Error'`
- **Impact** : un client envoyant une taille angulaire erronée (ou mal convertie depuis SIMBAD/ASIAIR) peut bloquer le serveur AstroPlan ou provoquer une erreur `500`.
- **Correctif recommandé** : borner `FreeTargetSpec.major_axis_arcmin` à `Field(default=10.0, gt=0.0, le=600.0, allow_inf_nan=False)` (et `allow_inf_nan=False` sur `ra_deg` / `dec_deg` par cohérence). En défense en profondeur dans `domain/optics.py`, ne pas construire la liste complète `panels` lorsque `status == FramingStatus.MOSAIC_TOO_LARGE` (ou plafonner au-delà de `rig.max_mosaic_panels`).
- **Test de non-régression** : envoyer `major_axis_arcmin=10000.0` et `major_axis_arcmin=1e309` sur `POST /api/planner/plan` → attendre `422` dans les deux cas.

### M2 — Résolution par nom seul dans le catalogue ignore silencieusement les coordonnées fournies en cas d'homonyme · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:121-123`
- **Constat** : `target = c.catalog.get(free.name) or free.to_target()` substitue la fiche catalogue dès que `free.name` correspond à un identifiant ou un alias (normalisé via `_normalize_code`), sans vérifier que les coordonnées `(ra_deg, dec_deg)` fournies concordent avec celles de la fiche catalogue.
- **Preuve / scénario** :
  - Entrée : `{"name": "C 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}` (cible utilisateur ou comète/objet de nom court aux coordonnées de `PN MWP 1`).
  - Observé : `c.catalog.get("C 1")` matche l'alias Caldwell 1 (`NGC188`) et planifie **`NGC188`** à **`RA=12.108°`**, type **`OCl`**, à plus de 40° de la cible demandée, sans aucun avertissement !
  - Sortie du script `verify_v026_free_targets.py` :
    `[M2] homonyme 'C 1' (demandé RA=319.283, PN) -> remplacé silencieusement par id='NGC188' RA=12.108 type='OCl'`
- **Impact** : résultat métier silencieux faux — l'utilisateur demande la planification d'un objet à une position précise du ciel et obtient les créneaux/horaires/filtres d'un tout autre objet.
- **Correctif recommandé** : n'utiliser la fiche `found = c.catalog.get(free.name)` que si la séparation angulaire entre `(free.ra_deg, free.dec_deg)` et `(found.ra_deg, found.dec_deg)` est compatible (ex. `≤ max(1.0°, found.major_axis_arcmin / 30.0)`). Sinon, conserver `free.to_target()` (en s'assurant de ne pas écraser une fiche catalogue existante dans `targets_map` si même clé).
- **Test de non-régression** : envoyer `{"name": "C 1", "ra_deg": 319.283, "dec_deg": 46.717, "object_type": "PN"}` → vérifier que le slot planifié conserve `ra_deg == 319.283` et `object_type == "PN"`, tandis que `{"name": "M31", "ra_deg": 10.68, "dec_deg": 41.27}` continue de reprendre la fiche catalogue `M31`.

### M3 — Doublons de cibles épinglées : éjection silencieuse d'une autre cible épinglée ou écrasement de coordonnées · Majeur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:114-124` (en interaction avec `src/astroplan/domain/planner.py:837-842`)
- **Constat** : `resolved_pins` accumule les identifiants sans déduplication et `targets_map[target.id] = target` écrase silencieusement toute entrée de même `id` :
  1. Si `M31` figure à la fois dans `pinned_target_ids` et `pinned_free_targets` avec `PN MWP 1` et `target_count=2`, `resolved_pins` vaut `["M31", "M31", "PN MWP 1"]` (longueur 3 > 2). `plan_night` tronque à `[:2]` = `["M31", "M31"]` et **éjecte silencieusement `PN MWP 1`**.
  2. Si `pinned_free_targets` contient deux objets distincts portant le même nom après `.strip()` (`"Cible A"` et `" Cible A "`), la seconde écrase silencieusement les coordonnées de la première dans `targets_map`.
- **Preuve / scénario** :
  - Sortie du script `verify_v026_free_targets.py` :
    `[M3a] doublon M31 + PN MWP 1 (target_count=2) -> ids=['M31', 'IC410'] warnings=['Plus de cibles épinglées (3) que le nombre demandé (2) : seules les 2 premières sont retenues.']`
    `[M3b] deux cibles 'Cible A' / ' Cible A ' -> slots=[('NGC869', 34.744), ('Cible A', 83.82)] warnings=[]`
- **Impact** : une cible libre pourtant demandée par l'utilisateur ou DriftApp disparaît silencieusement du plan (ou voit ses coordonnées remplacées sans erreur).
- **Correctif recommandé** : rejeter en `400` / `422` deux cibles libres distinctes partageant le même `name.strip()` (coordonnées différentes), et dédupliquer `resolved_pins` en préservant l'ordre avant de le passer à `PlanRequest`.
- **Test de non-régression** :
  - `target_count=2`, `pinned_target_ids=["M31"]`, `pinned_free_targets=[M31, PN MWP 1]` → les deux cibles `M31` et `PN MWP 1` doivent être présentes dans le plan sans avertissement de dépassement.
  - Deux cibles libres `"Cible A"` et `" Cible A "` de coordonnées distinctes → rejetées en `400`/`422`.

### m1 — `POST /api/planner/evaluate` renvoie `404` sur tout plan contenant une cible libre · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:177-182`
- **Constat** : la route sœur `evaluate_plan` résout chaque `spec.target_id` uniquement via `c.catalog.get(spec.target_id)` et échoue en `404` pour toute cible libre retournée par `POST /api/planner/plan`.
- **Preuve / scénario** :
  - Plan généré pour `PN MWP 1`, puis soumis tel quel à `POST /api/planner/evaluate` :
    `[m1] POST /api/planner/evaluate sur PN MWP 1 -> status=404 body={"detail":"Cible inconnue : PN MWP 1"}`
- **Impact** : impossible pour DriftApp (ou une future UI AstroPlan) d'ajuster les horaires ou l'angle de caméra d'un plan contenant une cible libre via `/api/planner/evaluate`.
- **Correctif recommandé** : ajouter un champ optionnel `free_targets: list[FreeTargetSpec] = Field(default_factory=list)` sur `ApiEvaluateRequest` (résolu comme dans `generate_plan` avant la recherche catalogue).
- **Test de non-régression** : planifier `PN MWP 1` puis réévaluer son créneau décalé de 15 min via `POST /api/planner/evaluate` → `200 OK`.

### m2 — `FreeTargetSpec.name` composé uniquement d'espaces (`"   "`) accepté et produit `Target(id="")` · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:39, 47`
- **Constat** : `Field(min_length=1, max_length=80)` valide la chaîne brute avant `.strip()` dans `to_target()`, ce qui laisse passer `"   "` et produit une cible d'identifiant vide `""`.
- **Preuve / scénario** :
  - `[m2] name='   ' -> status=200 slot.target.id='' curves_keys=['']`
- **Impact** : cible sans nom dans le plan, la courbe d'altitude, les exports et la base SQLite des sessions sauvegardées.
- **Correctif recommandé** : utiliser `Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]` (ou `@field_validator("name")` avec `.strip()`).
- **Test de non-régression** : `name="   "` sur `POST /api/planner/plan` → `422`.

### m3 — Injection de formule CSV possible via le nom libre d'une cible lors de `POST /api/exports/csv` · Mineur · CONFIRMÉ
- **Localisation** : `src/astroplan/api/routes/planner.py:39` et `src/astroplan/services/exporter.py:147, 173`
- **Constat** : l'introduction d'un nom libre arbitraire (`FreeTargetSpec.name`) permet d'injecter un `target_id` commençant par `=`, `+`, `-` ou `@` qui est écrit brut dans le CSV d'export.
- **Preuve / scénario** :
  - `[m3] export PDF=200 (XML échappé) ; export CSV=200 row='1,=CMD|\'/C calc\'!A0 <x>&,P1,,PN,319.28300,46.71700,21h 17m 07.9s,"+46°'`
- **Impact** : à l'ouverture du CSV dans un tableur (Excel / LibreOffice Calc), une cellule commençant par `=` peut être interprétée comme formule.
- **Correctif recommandé** : ajouter un petit helper `_csv_safe(val: str)` dans `exporter.py` qui préfixe par `'` toute chaîne textuelle libre commençant par `=`, `+`, `-`, `@`, `\t`, `\r` (appliqué à `target.id`, `common_name_fr`, `filters.strategy_name`).
- **Test de non-régression** : exporter en CSV une session contenant `name="=SUM(A1:A2)"` → vérifier que la cellule est neutralisée (`"'=SUM(A1:A2)"`).

### I1 — Virgule orpheline dans la fiche PDF pour une cible libre sans constellation · Info · CONFIRMÉ
- **Localisation** : `src/astroplan/services/exporter.py:530`
- **Constat** : `FreeTargetSpec.to_target()` laisse `constellation=""`, ce qui génère `(PN, )` dans l'en-tête de cible du PDF.
- **Correctif recommandé** : n'inclure `, {xml_escape(t.constellation)}` que si `t.constellation` est non vide.

### I2 — Documentation API / `README.md` non mentionnée pour `pinned_free_targets` · Info · CONFIRMÉ
- **Localisation** : `README.md` (`v0.26.0` uniquement dans `CHANGELOG.md`)
- **Constat** : la nouvelle capacité API `pinned_free_targets` (intégration DriftApp) est documentée dans le commit et la docstring de `FreeTargetSpec`, mais pas mentionnée dans `README.md`. Optionnel si réservée à l'intégration DriftApp, utile si d'autres clients tiers s'y branchent.

## 5. Conformité à la spécification

| Exigence (source : message de commit `653c0d5` & docstring `FreeTargetSpec`) | Statut | Commentaire |
|---|---|---|
| `POST /api/planner/plan` accepte `pinned_free_targets` (`name`, `ra_deg`, `dec_deg`, `object_type?`, `major_axis_arcmin?`) en J2000 | **Conforme (avec réserves)** | Fonctionne sur les cas nominaux ; manque borne supérieure / `allow_inf_nan=False` (`M1`) et validation nom non blanc (`m2`). |
| Un nom connu du catalogue reprend sa fiche, sinon une cible ad hoc est créée | **Partiel** | Reprend la fiche catalogue même lorsque les coordonnées fournies désignent un tout autre objet (`M2`). |
| Les soirées enregistrées qui en contiennent se sauvegardent et se relisent telles quelles | **Conforme** | Vérifié par test round-trip et lecture de `storage/repositories.py`. |
| Compatibilité avec les routes compagnes du planificateur (`/evaluate`, exports) | **Partiel** | Exports JSON/CSV/PDF fonctionnent (hors formule CSV `m3` et virgule PDF `I1`), mais `/api/planner/evaluate` échoue en `404` (`m1`). |

## 6. Plan de remédiation priorisé

1. **`M1`** — Borner `major_axis_arcmin` (`le=600.0`, `allow_inf_nan=False`) et plafonner la matérialisation de `panels` dans `optics.py` quand `MOSAIC_TOO_LARGE` — **S**
2. **`M2`** — Vérifier la proximité angulaire avant de substituer une fiche catalogue à une cible libre — **S**
3. **`M3`** — Rejeter les collisions de noms libres distincts et dédupliquer `resolved_pins` en conservant l'ordre — **S**
4. **`m2`** — Rejeter les noms blancs via `StringConstraints(strip_whitespace=True, min_length=1, max_length=80)` — **S**
5. **`m1`** — Accepter `free_targets` optionnel sur `POST /api/planner/evaluate` — **S**
6. **`m3`** — Neutraliser les préfixes de formules CSV dans `export_session_csv` — **S**
7. **`I1` / `I2`** — Retirer la virgule orpheline dans le PDF et mentionner `pinned_free_targets` si souhaité — **S**

## 7. Droit de réponse de l'auteur (à remplir par l'IA A)

| ID | Réponse (ACCEPTÉ / CONTESTÉ / PRÉCISÉ) | Argument ou preuve | Commit du correctif |
|---|---|---|---|
| M1 | **ACCEPTÉ**, PRÉCISÉ sur le correctif | Reproduit sur `bce9abe` (`[M1a]` 200 / 19 600 panneaux, `[M1b]` 500). **Cause racine de `[M1b]` non nommée par le rapport** : `1e309` était déjà rejeté par la validation, mais le gestionnaire 422 par défaut de FastAPI renvoie l'entrée rejetée, et `json.dumps(inf)` échoue → 500 ; défaut **transverse à tout champ flottant de l'API**, corrigé par un gestionnaire `RequestValidationError` applicatif (`api/app.py`) qui écrit inf/NaN en texte. Borne retenue `le=720` et non `600` : le catalogue contient déjà le LMC (`ESO056-115`, 646′), qu'une borne à 600′ rendrait impossible à épingler en cible libre. Défense en profondeur : la focale d'un rig n'ayant pas de borne supérieure, même une fiche du catalogue épinglée peut produire des milliers de panneaux → `analyze_framing` ne liste plus les panneaux au-delà de 100 (`MAX_LISTED_PANELS`), sans retirer la liste d'une mosaïque épinglée légèrement au-dessus de `max_mosaic_panels` (≤ 9). Tests : `test_plan_api_free_target_oversized_is_rejected` (10000 et 1e309 → 422), `test_framing_huge_mosaic_does_not_list_every_panel`. Rejeu : `[M1a] 422 less_than_equal`, `[M1b] 422 finite_number`. | `01b2a92` |
| M2 | **ACCEPTÉ** | Reproduit. La fiche du catalogue n'est reprise que si elle est à moins de `max(1°, grand axe)` des coordonnées fournies (haversine ; écart max 4·10⁻¹³° contre `astropy` sur 2 000 couples aléatoires). Au-delà : un **alias** (« C 1 » → `NGC188`) reste une cible libre, comme le recommande le rapport ; l'**identifiant exact** d'une fiche éloignée (« M31 » à 166° de M31) est refusé en 400, car la cible libre prendrait l'identifiant de la fiche (collision dans `targets_map` et dans le journal `status_map`). Tests : `test_plan_api_free_target_homonym_far_away_keeps_given_coordinates`, `test_plan_api_free_target_catalog_id_far_away_is_rejected` ; `test_plan_api_free_target_known_to_catalog_uses_catalog` (M31 à sa position → fiche) inchangé et vert. | `3b82c7c` |
| M3 | **ACCEPTÉ** | Reproduit (`[M3a]` éjection de `PN MWP 1`, `[M3b]` écrasement). `resolved_pins` est dédoublonné en conservant l'ordre ; `_resolve_free_targets` refuse en 400 deux cibles libres **différentes** de même nom et fusionne deux déclarations identiques. Tests : `test_plan_api_duplicate_pin_does_not_evict_another_pin`, `test_plan_api_two_free_targets_same_name_rejected`. Rejeu : `[M3a] ids=['PN MWP 1', 'M31'] warnings=[]`, `[M3b] 400`. | `e0b3709` |
| m1 | **ACCEPTÉ** | Reproduit (404). `ApiEvaluateRequest.free_targets` (même format, résolu par la même fonction que `/plan`, cibles libres prioritaires sur le catalogue pour qu'un alias éloigné comme « C 1 » désigne bien la cible libre). Pas de changement frontend : l'interface ne crée pas de cibles libres et ne recharge pas une session sauvegardée dans le planificateur, donc l'appel `/evaluate` de `PlannerPage.tsx` ne peut pas porter une cible libre aujourd'hui. Test : `test_evaluate_api_accepts_free_target` (créneau décalé de 15 min → 200, coordonnées conservées). | `ca0aa23` |
| m2 | **ACCEPTÉ** | Reproduit. `StringConstraints(strip_whitespace=True, min_length=1, max_length=80)` ; le `.strip()` devenu redondant dans `to_target()` est retiré. Test : `test_plan_api_free_target_blank_name_rejected` (422). | `8225f26` |
| m3 | **ACCEPTÉ** | Reproduit. `_csv_safe` préfixe d'une apostrophe `target_id` et `common_name_fr` commençant par `= + - @ \t \r` ; appliqué aux seules colonnes de texte libre, pour ne pas altérer les déclinaisons négatives (`-05° …`) ni `strategy_name`, qui est interne. Vérifié qu'aucune des fiches du catalogue n'est concernée (0 identifiant ni nom commun avec ces préfixes). Test : `test_csv_export_neutralizes_formula_in_free_target_name` (`'=SUM(A1:A2)`). | `cd12dcc` |
| I1 | **ACCEPTÉ** | Type et constellation joints sans élément vide : `(PN)` au lieu de `(PN, )`. Test : `test_pdf_header_without_constellation_has_no_dangling_comma` (texte du `Paragraph` capturé). | `110d6b1` |
| I2 | **ACCEPTÉ** | Sous-section « API d'intégration : cibles libres par AD/Déc (DriftApp) » dans la partie Développement du `README.md` (format, valeurs par défaut, borne, règle de reprise de fiche, `free_targets` de `/evaluate`). `docs/manuel-utilisation.md` / `.pdf` non modifiés : manuel destiné à l'utilisateur, sans partie Développement, et la fonction n'est pas exposée dans l'interface. | `2c95b39` |

**Vérification après correctifs (IA A, sur `2c95b39`)** : `ruff format --check` OK (65 fichiers), `ruff check` OK, `mypy src` OK (40 fichiers), `pytest -q` **165 passed** (155 + 10 tests de non-régression, tous rouges avant correctif). Frontend inchangé.
**Script de preuve de l'auditeur** : `[M1a]`–`[M3a]` démontrent la correction (422, 422, `C 1` conservée, `ids=['PN MWP 1', 'M31']` sans avertissement) ; il s'arrête ensuite en `KeyError: 'plans'` à `[M3b]` parce qu'il suppose une réponse 200 avec plan, alors que le cas est désormais refusé en 400. Script laissé intact ; rejeu complet qui affiche statuts et détails : `docs/audits/2026-12-04-preuves-reponse-claude/rejeu_v026_free_targets.py`, sortie dans `sortie-rejeu.txt` du même dossier.

## 8. Contre-vérification (à remplir par l'auditeur, round 2)

Contre-vérification effectuée sur `b5285d6` (`v0.26.1`) : relecture intégrale des commits `01b2a92..2c95b39`, rejeu de `docs/audits/2026-12-04-preuves-reponse-claude/rejeu_v026_free_targets.py`, tests de cas limites complémentaires (`NaN`, `-Infinity`, `1e309`, `M31` éloignée, `/evaluate` sur alias `C 1`, doublons identiques, cible `720′` + export PDF) et suite complète (`ruff format/check` OK, `mypy src` OK sur 40 fichiers, `pytest -q` **165 passed**, `vitest` **55 passed**, `npm run build` OK).

| ID | Verdict (CLOS / ROUVERT / MAINTENU) | Vérification effectuée |
|---|---|---|
| M1 | **CLOS** | Relu `01b2a92` (`api/app.py`, `routes/planner.py`, `domain/optics.py`) et testé `10000` → 422, `NaN`/`-Infinity`/`1e309` → 422 (gestionnaire `RequestValidationError` + `_json_safe` pertinent pour toute l'API), borne `720′` justifiée pour le LMC (`646′`) + plafond `MAX_LISTED_PANELS = 100` dans `optics.py`. |
| M2 | **CLOS** | Relu `3b82c7c` (`_separation_deg`, `_resolve_free_target`) et vérifié : alias éloigné (`C 1` à `RA=319.283`) conservé comme cible libre (`PN`), identifiant exact éloigné (`M31` à 36,7°/166,4°) refusé proprement en 400, `M31` à sa position reprend bien sa fiche catalogue (`178.0′`). |
| M3 | **CLOS** | Relu `e0b3709` (`_resolve_free_targets`, `dict.fromkeys`) et vérifié : doublon `M31` + `PN MWP 1` (`target_count=2`) conserve les 2 cibles sans avertissement ; deux cibles libres distinctes de même nom refusées en 400 ; deux déclarations identiques fusionnées proprement (`200`). |
| m1 | **CLOS** | Relu `ca0aa23` (`ApiEvaluateRequest.free_targets`) et vérifié : `/evaluate` accepte `PN MWP 1` (décalé de 15 min) et l'alias éloigné `C 1` en donnant priorité aux cibles libres sur le catalogue (`200`, coordonnées conservées). |
| m2 | **CLOS** | Relu `8225f26` (`StringConstraints(strip_whitespace=True, min_length=1, max_length=80)`) et vérifié : `name="   "` → `422 string_too_short`. |
| m3 | **CLOS** | Relu `cd12dcc` (`_csv_safe` dans `services/exporter.py`) et vérifié : `target_id` et `common_name_fr` débutant par `= + - @ \t \r` sont neutralisés par apostrophe (`"'=CMD|'/C calc'!A0 <x>&"`) sans altérer les déclinaisons négatives. |
| I1 | **CLOS** | Relu `110d6b1` (`exporter.py:535`) et test `test_pdf_header_without_constellation_has_no_dangling_comma` : en-tête `(PN)` propre sans virgule orpheline. |
| I2 | **CLOS** | Relu `2c95b39` (`README.md`) : sous-section claire et fidèle à l'implémentation documentant `pinned_free_targets`, ses bornes/règles de résolution et `free_targets` sur `/evaluate`. |

**Bilan round 3** : **8/8 CLOS**, aucune régression détectée. Note cosmétique sans gravité : si une mosaïque dépasse 100 panneaux (`panels == []`), `exporter.py:580` garde un en-tête de tableau de panneaux vide dans le PDF (rendu valide HTTP 200).

## Annexes

### A. Fichiers lus
- `src/astroplan/api/routes/planner.py` (lignes 1–227, intégral)
- `src/astroplan/domain/planner.py` (lignes 1–1016, intégral)
- `src/astroplan/domain/models.py` (lignes 1–292, intégral)
- `src/astroplan/domain/optics.py` (lignes 1–239, intégral)
- `src/astroplan/catalog/repository.py` (lignes 140–195)
- `src/astroplan/api/routes/exports.py` (lignes 1–88, intégral)
- `src/astroplan/services/exporter.py` (lignes 1–210, 420–617)
- `src/astroplan/storage/repositories.py` (lignes 125–180)
- `frontend/src/pages/PlannerPage.tsx` (lignes 245–315, 875–940)
- `tests/api/test_api.py` (diff complet de `653c0d5`)

### B. Scripts de preuve et sorties
- Script : `docs/audits/2026-12-04-preuves/verify_v026_free_targets.py`
- Commande : `uv run --extra dev python docs/audits/2026-12-04-preuves/verify_v026_free_targets.py`
- Sortie brute observée sur `f15e4c3` :
```text
[M1a] major_axis_arcmin=10000 -> status=200 panels=19600 bytes=1463614
[M1b] major_axis_arcmin=1e309 (Infinity) -> status=500 body='Internal Server Error'
[M2] homonyme 'C 1' (demandé RA=319.283, PN) -> remplacé silencieusement par id='NGC188' RA=12.108 type='OCl'
[M3a] doublon M31 + PN MWP 1 (target_count=2) -> ids=['M31', 'IC410'] warnings=['Plus de cibles épinglées (3) que le nombre demandé (2) : seules les 2 premières sont retenues.']
[M3b] deux cibles 'Cible A' / ' Cible A ' -> slots=[('NGC869', 34.744), ('Cible A', 83.82)] warnings=[]
[m1] POST /api/planner/evaluate sur PN MWP 1 -> status=404 body={"detail":"Cible inconnue : PN MWP 1"}
[m2] name='   ' -> status=200 slot.target.id='' curves_keys=['']
[m3] export PDF=200 (XML échappé) ; export CSV=200 row='1,=CMD|\'/C calc\'!A0 <x>&,P1,,PN,319.28300,46.71700,21h 17m 07.9s,"+46°'
```

### C. Pistes écartées
- **Crash ReportLab PDF sur balises XML dans `FreeTargetSpec.name`** : écarté — `export_session_pdf` appelle bien `xml_escape(title_txt)` (`exporter.py:529`), le test avec `name="=CMD|'/C calc'!A0 <x>&"` renvoie `200 OK` et produit un PDF valide.
- **Export JSON / PDF / CSV sur cible libre sans métadonnées catalogue (`common_name_fr=""`, `magnitude=None`)** : écarté — les 3 exports réussissent en `200 OK` sur `PN MWP 1`.
- **Nom catalogue entouré d'espaces (`"  M31  "`)** : écarté — `CatalogRepository.get()` applique `.strip().upper()` et résout correctement `M31`.
- **Coordonnées hors bornes (`ra_deg=400`, `dec_deg=95`)** : écarté — correctement rejetées en `422` par les bornes Pydantic `Field(ge=0.0, lt=360.0)` et `Field(ge=-90.0, le=90.0)`.
