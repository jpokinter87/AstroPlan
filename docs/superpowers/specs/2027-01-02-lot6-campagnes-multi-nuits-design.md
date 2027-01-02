# Spec — Lot 6 : Campagnes multi-nuits

Date : 2027-01-02  
Périmètre : PC d'abord (domaine Python partagé PC / Pyodide + interface React PC).  
Référence : [Feuille de route](2027-01-01-feuille-de-route-evolutions.md#lot-6--campagnes-multi-nuits).

---

## 1. Objectif

Accompagner l'astrophotographe sur des projets qui s'étalent sur plusieurs nuits, plusieurs lunaisons ou toute une saison :

1. **Alertes « Fin de saison » sur les projets actifs du Journal** : prévenir avant qu'une cible `En cours` (ou `À faire`) ne quitte sa fenêtre saisonnière favorable depuis le site et l'horizon réels, avec épinglage en un clic vers le planificateur.
2. **Stratégie mixte Lune / sans-Lune sur une même nuit & répartition conseillée par filtre** :
   - Sur une nuit à Lune partielle (ex. premier/dernier quartier), mettre en évidence les deux phases (Lune levée → bande étroite / amas ; sans Lune → galaxies / réflexion) et permettre au planificateur d'aligner chaque type de cible sur la bonne phase.
   - Conseiller un partage concret du temps entre filtres (`Ha / OIII / SII`, `L / R / G / B`, `Dual Ha/OIII + UV/IR Cut` ou `Dual SII/OIII`), couplé aux heures déjà consignées par filtre dans le Journal.
3. **Collections / challenges reliés au Journal** : suivre sa progression sur 5 grands parcours (*Grands classiques Débutant*, *Catalogue Messier*, *Catalogue Caldwell*, *Galaxies incontournables*, *Nébuleuses Sharpless*), filtrer les cibles restantes **visibles ce soir**, et les ajouter au Journal ou les épingler en un clic.

---

## 2. Conception backend (100 % hors-ligne, compatible Pyodide)

### 2.1 Nouveau module domaine `src/astroplan/domain/campaigns.py`

Regroupe la logique pure des campagnes multi-nuits :

1. **Alertes fin de saison (`compute_project_season_alerts`)**
   - Modèle `ProjectSeasonAlert` :
     - `target_id: str`, `common_name_fr: str`, `status: ProjectStatus`, `remaining_hours: float`
     - `urgency: Literal["ending_this_month", "ending_soon", "off_season", "in_season"]`
     - `good_months: list[int]`, `best_month: int | None`, `next_good_month: int | None`
     - `message_fr: str`
   - Réutilise `compute_season(site, targets, reference_date.year, twilight_mode)` uniquement sur les cibles présentes dans les projets non terminés (`status != COMPLETED`).
   - Classification par rapport au mois `m = reference_date.month` :
     - `m in good_months` et `next_m not in good_months` → `ending_this_month` (*« Dernier mois favorable (janvier) — à terminer avant février ! »*).
     - `m in good_months`, `next_m in good_months` et `next2_m not in good_months` → `ending_soon` (*« Fin de saison proche : encore favorable jusqu'à fin février. »*).
     - `m not in good_months` (hors circumpolaires) → `off_season` (*« Hors saison — revenir en octobre. »*).
     - Sinon → `in_season`.
   - Tri par urgence (`ending_this_month` puis `ending_soon`, puis `in_season`, puis `off_season`), avec les projets `En cours` prioritaires sur `À faire`.

2. **Collections / challenges (`compute_collections`)**
   - 5 collections dérivées dynamiquement du catalogue embarqué (`CatalogRepository`), sans duplication de données :
     - `debutant` : **Débutant — Grands classiques** (cibles curatées `curated_rank <= 40` et `difficulty == "facile"`, ~34 objets).
     - `messier` : **Catalogue Messier** (109 objets DSO `M1`…`M110`, triés par numéro Messier).
     - `caldwell` : **Catalogue Caldwell** (110 objets `C1`…`C109`, triés par numéro Caldwell).
     - `galaxies_faciles` : **Galaxies incontournables** (galaxies curatées `difficulty == "facile"`, 21 objets).
     - `sharpless` : **Nébuleuses Sharpless** (nébuleuses `Sh2-` curatées, triées par numéro `Sh2`).
   - Modèles `CollectionItem` et `ChallengeCollection` :
     - Compte `total_count`, `completed_count`, `in_progress_count`, `todo_count`, `progress_pct`, `visible_tonight_remaining_count`.
     - Si `site` et `night_date` sont fournis, calcule la visibilité réelle (hors-horizon, `min_minutes=60`) en un seul appel vectorisé `compute_targets_visibility` sur l'union des cibles des collections (quelques dizaines de millisecondes).

3. **Routes REST dans `src/astroplan/api/routes/journal.py`** :
   - `GET /api/journal/season-alerts?site_id=...&reference_date=...&twilight_mode=astronomical` → `list[ProjectSeasonAlert]`
   - `GET /api/journal/collections?site_id=...&night_date=...&twilight_mode=astronomical` (`site_id` et `night_date` optionnels) → `list[ChallengeCollection]`

### 2.2 Répartition conseillée par filtre (`domain/filters.py` & `domain/models.py`)

- Nouveaux champs optionnels sur `FilterRecommendation` (rétrocompatibles avec DriftApp et sessions sauvegardées) :
  - `FilterShare(filter_code: FilterCode, pct: int, minutes: float | None = None, logged_minutes: float = 0.0)`
  - `filter_shares: list[FilterShare] = Field(default_factory=list)`
  - `split_hint_fr: str | None = None`
- Calculé par `compute_filter_split(...)` appelé depuis `recommend_filters(...)` (avec paramètres optionnels `slot_minutes: float | None = None` et `logged_minutes_by_filter: Mapping[str, float] | None = None`) :
  - **MONO HII/SNR/PN** :
    - SHO (`HA`, `OIII`, `SII`) : `Ha 40 % · OIII 35 % · SII 25 %` (ou `Ha 60 % · SII 40 %` si `severity >= 0.35`, avec note de report d'OIII hors Lune).
    - HOO (`HA`, `OIII` sans `SII`) : `Ha 55 % · OIII 45 %` (ou `Ha 100 %` si `severity >= 0.5`).
  - **MONO Galaxie / RN / DN / Amas** :
    - LRGB (`L`, `R`, `G`, `B`) : `L 50 % · R 17 % · G 16 % · B 17 %` (avec `HA` possédé sur Galaxie : `L 40 % · R 15 % · G 15 % · B 15 % · Ha 15 %`).
    - RGB sans `L` : `R 34 % · G 33 % · B 33 %`.
  - **MONO MIX** :
    - Sous Lune (`severity >= 0.45`) : `Ha 100 %` ; sinon `L 35 % · Ha 25 % · R 14 % · G 13 % · B 13 %`.
  - **OSC HII/SNR/PN** :
    - `DUAL_HA_OIII` + `DUAL_SII_OIII` possédés → `Dual Ha/OIII 65 % · Dual SII/OIII 35 %`.
    - `DUAL_HA_OIII` + `UV_IR_CUT` possédés (hors forte Lune) → `Dual Ha/OIII 85 % · UV/IR Cut 15 %` (étoiles RGB).
  - **OSC MIX** :
    - `DUAL_HA_OIII` + (`UV_IR_CUT` ou `L_PRO`) possédés hors forte Lune → `65 % large bande · 35 % Dual Ha/OIII`.
- Quand le Journal contient déjà des poses sur la cible (`logged_minutes_by_filter`), `split_hint_fr` signale la couche la plus en retard par rapport au ratio cible (ex. *« Couche en retard au journal : OIII (0 min consignées) »*).

### 2.3 Stratégie mixte Lune / sans-Lune (`domain/night_summary.py` & `domain/planner.py`)

- **`NightSummary`** :
  - Ajout de `MixedMoonPhase(kind: Literal["dark", "moon"], start_utc, end_utc, duration_minutes, label_fr, recommended_filters_fr, recommended_types_fr)` et `MixedMoonStrategy(summary_fr, phases: list[MixedMoonPhase])`.
  - Renseigné sur `NightSummary.mixed_strategy` dès que la nuit est `PARTIAL`, que `illumination_pct >= 25.0`, et qu'il existe au moins **60 min** de nuit noire sans Lune **et** au moins **60 min** avec Lune levée.
- **Planificateur (`PlanRequest`, `ApiPlanRequest`, `planner.py`)** :
  - Nouveau booléen optionnel `mixed_moon_strategy: bool = False`.
  - Quand `mixed_moon_strategy=True` et que la nuit possède à la fois une phase sans Lune et une phase avec Lune (`illumination_pct >= 25.0`) :
    - Pré-calcul en O(N) d'un tableau cumulatif de présence lunaire (`moon_up_prefix`) sur l'échantillonnage de la nuit.
    - Pour chaque fenêtre candidate `[s_min, e_min]`, calcul en O(1) de `moon_frac ∈ [0, 1]` (part du créneau sous Lune).
    - Ajustement d'orientation (hors note affichée, comme `far_from_moon` / `fit_exposure`) :
      - Cible large bande (`G`, `RN`, `DN`, `MIX`) : bonus jusqu'à `+28` quand `moon_frac → 0` (calée sans Lune), pénalité jusqu'à `-22` quand `moon_frac → 1`.
      - Cible bande étroite / amas (`HII`, `SNR`, `PN`, `GCl`, `OCl`) : bonus jusqu'à `+20` quand `moon_frac → 1` (exploite les heures lunaires et libère les heures noires).
    - Dans `_build_planned_slot`, `recommend_filters` utilise la présence lunaire effective **pendant le créneau `[s_min, e_min]`** (si la Lune est couchée tout au long du créneau, pas d'avertissement Lune injustifié) et reçoit `slot_minutes` + `logged_minutes_by_filter` du Journal.

---

## 3. Interface utilisateur (PC)

- **Journal (`JournalPage.tsx`)** :
  - Bascule en tête : **`Mes projets`** / **`Collections & challenges`**.
  - Bandeau **« Fin de saison »** en haut de *Mes projets* dès qu'au moins un projet `En cours` est en dernier mois ou fin de saison proche, avec bouton **« ★ Épingler pour ce soir »** (relie directement au planificateur via `App.tsx`).
  - Badge saisonnier sur chaque carte de projet (`⚠ Dernier mois`, `⏳ Fin de saison`, `Hors saison · revenir en …`) + bouton rapide **« ★ Planifier »**.
  - Vue **Collections & challenges** : cartes des 5 collections avec barre de progression, compteur `X / N terminés`, compteur `Y visibles ce soir`, puis liste détaillée filtrable (`Tous`, `Restantes`, `Visibles ce soir`, `Terminées`) avec actions **« + Journal »** et **« ★ Planifier »**.
- **Planifier (`PlannerPage.tsx` & `NightSummaryBanner.tsx`)** :
  - Alerte discrète en haut si des projets `En cours` du Journal sont en **dernier mois favorable** (bouton **« ★ Épingler »** en 1 clic).
  - Case à cocher **« Stratégie mixte Lune / sans-Lune »** dans les options (affichée avec aide contextuelle ; mise en avant quand la nuit active est mixte et `targetCount >= 2`).
  - Dans `NightSummaryBanner.tsx` : bloc dédié à la **stratégie mixte** quand `summary.mixed_strategy` est présent (les deux créneaux horaires *Lune levée* vs *Sans Lune* avec filtres et types conseillés).
  - Sur chaque carte cible du plan : affichage de la **répartition conseillée par filtre** (`Ha 40 % (~48 min) · OIII 35 % (~42 min) · SII 25 % (~30 min)`) et de `split_hint_fr` (couche en retard au Journal ou report OIII).

---

## 4. Critères de succès & vérifications

- `pytest` (tous tests existants + nouveaux tests dédiés pour `campaigns.py`, `filters.py`, `night_summary.py`, `planner.py`, routes `/api/journal/season-alerts` et `/api/journal/collections`, contrat DriftApp et test croisé Pyodide).
- `ruff format`, `ruff check`, `mypy src`.
- `cd frontend && npm test && npm run build`.
- `README.md`, `docs/manuel-utilisation.md` et `docs/manuel-utilisation.pdf` synchronisés.
