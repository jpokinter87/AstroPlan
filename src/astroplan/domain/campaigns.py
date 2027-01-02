"""Campagnes multi-nuits : alertes fin de saison sur le Journal et collections / challenges."""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from astroplan.catalog.repository import CatalogRepository
from astroplan.domain.astronomy import compute_night_bounds, compute_targets_visibility
from astroplan.domain.models import (
    Difficulty,
    ObjectType,
    ObservationProject,
    ProjectStatus,
    Site,
    Target,
    TwilightMode,
)
from astroplan.domain.season import compute_season

MONTH_NAMES_FR: tuple[str, ...] = (
    "",
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
)

SeasonUrgency = Literal["ending_this_month", "ending_soon", "in_season", "off_season"]

_URGENCY_ORDER: dict[SeasonUrgency, int] = {
    "ending_this_month": 0,
    "ending_soon": 1,
    "in_season": 2,
    "off_season": 3,
}

_RE_MESSIER = re.compile(r"^M(\d+)$", re.IGNORECASE)
_RE_CALDWELL = re.compile(r"^C(\d+)$", re.IGNORECASE)
_RE_SHARPLESS = re.compile(r"^SH2-(\d+)$", re.IGNORECASE)

COLLECTION_VISIBLE_MIN_MINUTES = 60.0


class ProjectSeasonAlert(BaseModel):
    target_id: str
    common_name_fr: str = ""
    status: ProjectStatus
    remaining_hours: float = 0.0
    urgency: SeasonUrgency
    good_months: list[int] = Field(default_factory=list)
    best_month: int | None = None
    next_good_month: int | None = None
    message_fr: str


class CollectionItem(BaseModel):
    target_id: str
    label: str
    common_name_fr: str = ""
    object_type: ObjectType
    constellation: str = ""
    status: ProjectStatus | None = None
    total_minutes: float = 0.0
    visible_tonight: bool = False


class ChallengeCollection(BaseModel):
    id: str
    name_fr: str
    description_fr: str
    total_count: int
    completed_count: int
    in_progress_count: int
    todo_count: int
    progress_pct: float
    visible_tonight_remaining_count: int = 0
    items: list[CollectionItem] = Field(default_factory=list)


def _next_good_month(cur_month: int, good_months: Sequence[int]) -> int | None:
    if not good_months:
        return None
    good_set = set(good_months)
    for offset in range(1, 13):
        candidate = ((cur_month - 1 + offset) % 12) + 1
        if candidate in good_set:
            return candidate
    return None


def compute_project_season_alerts(
    projects: Sequence[ObservationProject],
    catalog: CatalogRepository,
    site: Site,
    reference_date: date,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
) -> list[ProjectSeasonAlert]:
    """Calcule l'état saisonnier et les alertes « Fin de saison » des projets non terminés."""
    active: list[tuple[ObservationProject, Target]] = []
    seen_targets: dict[str, Target] = {}
    for proj in projects:
        if proj.status == ProjectStatus.COMPLETED:
            continue
        target = catalog.get(proj.target_id)
        if target is None:
            continue
        active.append((proj, target))
        seen_targets[target.id] = target

    if not active:
        return []

    season_map = compute_season(
        site, list(seen_targets.values()), reference_date.year, twilight_mode
    )
    cur_m = reference_date.month
    next_m = (cur_m % 12) + 1
    next2_m = ((cur_m + 1) % 12) + 1

    alerts: list[ProjectSeasonAlert] = []
    for proj, target in active:
        season = season_map.get(target.id)
        good = list(season.good_months) if season else []
        best = season.best_month if season else None
        good_set = set(good)
        remaining = round(max(0.0, proj.goal_hours - proj.total_minutes / 60.0), 1)
        next_good: int | None = None

        if not good:
            urgency: SeasonUrgency = "off_season"
            msg = "Jamais favorable depuis ce site et cet horizon."
        elif cur_m in good_set and next_m not in good_set:
            urgency = "ending_this_month"
            msg = (
                f"Dernier mois favorable ({MONTH_NAMES_FR[cur_m]}) — "
                f"à terminer avant {MONTH_NAMES_FR[next_m]} !"
            )
        elif cur_m in good_set and next_m in good_set and next2_m not in good_set:
            urgency = "ending_soon"
            msg = f"Fin de saison proche : encore favorable jusqu'à fin {MONTH_NAMES_FR[next_m]}."
        elif cur_m not in good_set:
            urgency = "off_season"
            next_good = _next_good_month(cur_m, good)
            if next_good is not None:
                msg = f"Hors saison — revenir en {MONTH_NAMES_FR[next_good]}."
            else:
                msg = "Hors saison."
        else:
            urgency = "in_season"
            if len(good) == 12:
                msg = "Circumpolaire : favorable toute l'année."
            else:
                msg = f"En pleine saison ({MONTH_NAMES_FR[cur_m]})."

        alerts.append(
            ProjectSeasonAlert(
                target_id=proj.target_id,
                common_name_fr=target.common_name_fr,
                status=proj.status,
                remaining_hours=remaining,
                urgency=urgency,
                good_months=good,
                best_month=best,
                next_good_month=next_good,
                message_fr=msg,
            )
        )

    alerts.sort(
        key=lambda a: (
            _URGENCY_ORDER[a.urgency],
            0 if a.status == ProjectStatus.IN_PROGRESS else 1,
            -a.remaining_hours,
            a.target_id,
        )
    )
    return alerts


def _extract_code_number(target: Target, pattern: re.Pattern[str]) -> tuple[int, str] | None:
    """Retourne `(numéro, libellé canonique)` si l'id ou un alias correspond au motif."""
    for code in (target.id, *target.catalog_ids):
        m = pattern.fullmatch(code.strip())
        if m:
            num = int(m.group(1))
            prefix = code.strip()[: m.start(1)].upper()
            if prefix == "SH2-":
                return num, f"Sh2-{num}"
            return num, f"{prefix}{num}"
    return None


def _build_collection_entries(
    catalog: CatalogRepository,
) -> list[tuple[str, str, str, list[tuple[Target, str]]]]:
    all_targets = catalog.list_all()
    curated = catalog.list_curated()

    # 1. Débutant — Grands classiques
    debutant = sorted(
        (
            t
            for t in curated
            if t.curated_rank is not None
            and t.curated_rank <= 40
            and t.difficulty == Difficulty.EASY
        ),
        key=lambda t: (t.curated_rank or 999, t.id),
    )

    # 2. Messier (M1..M110)
    messier_pairs: list[tuple[int, str, Target]] = []
    seen_m: set[str] = set()
    for t in all_targets:
        found = _extract_code_number(t, _RE_MESSIER)
        if found and t.id not in seen_m:
            seen_m.add(t.id)
            messier_pairs.append((found[0], found[1], t))
    messier_pairs.sort(key=lambda x: x[0])

    # 3. Caldwell (C1..C109)
    caldwell_pairs: list[tuple[int, str, Target]] = []
    seen_c: set[str] = set()
    for t in all_targets:
        found = _extract_code_number(t, _RE_CALDWELL)
        if found and t.id not in seen_c:
            seen_c.add(t.id)
            caldwell_pairs.append((found[0], found[1], t))
    caldwell_pairs.sort(key=lambda x: x[0])

    # 4. Galaxies incontournables (faciles, curatées)
    galaxies = sorted(
        (t for t in curated if t.object_type == ObjectType.G and t.difficulty == Difficulty.EASY),
        key=lambda t: (t.curated_rank or 999, t.id),
    )

    # 5. Nébuleuses Sharpless curatées (Sh2-)
    sharpless_pairs: list[tuple[int, str, Target]] = []
    seen_sh: set[str] = set()
    for t in curated:
        found = _extract_code_number(t, _RE_SHARPLESS)
        if found and t.id not in seen_sh:
            seen_sh.add(t.id)
            sharpless_pairs.append((found[0], found[1], t))
    sharpless_pairs.sort(key=lambda x: x[0])

    return [
        (
            "debutant",
            "Débutant — Grands classiques",
            "Les objets les plus brillants et emblématiques pour bien démarrer ou tester un rig.",
            [(t, t.id) for t in debutant],
        ),
        (
            "messier",
            "Catalogue Messier",
            "Les 109 objets du ciel profond du catalogue historique de Charles Messier.",
            [(t, label) for _, label, t in messier_pairs],
        ),
        (
            "caldwell",
            "Catalogue Caldwell",
            "Les 110 merveilles du ciel profond sélectionnées par Patrick Moore hors Messier.",
            [(t, label) for _, label, t in caldwell_pairs],
        ),
        (
            "galaxies_faciles",
            "Galaxies incontournables",
            "Sélection de galaxies brillantes idéales pour les nuits sans Lune.",
            [(t, t.id) for t in galaxies],
        ),
        (
            "sharpless",
            "Nébuleuses Sharpless (Sh2)",
            "Régions HII et nébuleuses en émission curatées : terrain de jeu bande étroite.",
            [(t, label) for _, label, t in sharpless_pairs],
        ),
    ]


def compute_collections(
    catalog: CatalogRepository,
    projects: Sequence[ObservationProject],
    site: Site | None = None,
    night_date: date | None = None,
    twilight_mode: TwilightMode = TwilightMode.ASTRONOMICAL,
) -> list[ChallengeCollection]:
    """Calcule la progression de l'utilisateur sur les collections reliées au Journal."""
    entries = _build_collection_entries(catalog)
    projects_by_id = {p.target_id.upper(): p for p in projects}

    visible_ids: set[str] = set()
    if site is not None and night_date is not None:
        night_bounds = compute_night_bounds(site, night_date, twilight_mode)
        if night_bounds.duration_minutes > 0.0:
            unique_targets: dict[str, Target] = {}
            for _, _, _, target_pairs in entries:
                for t, _ in target_pairs:
                    unique_targets[t.id] = t
            vis_map = compute_targets_visibility(
                site,
                list(unique_targets.values()),
                night_bounds,
                step_minutes=15,
                include_samples=False,
            )
            visible_ids = {
                tid
                for tid, vis in vis_map.items()
                if vis.total_visible_minutes >= COLLECTION_VISIBLE_MIN_MINUTES
            }

    collections: list[ChallengeCollection] = []
    for cid, name_fr, desc_fr, target_pairs in entries:
        items: list[CollectionItem] = []
        completed = 0
        in_progress = 0
        todo = 0
        vis_remaining = 0
        for target, label in target_pairs:
            proj = projects_by_id.get(target.id.upper())
            st = proj.status if proj is not None else None
            mins = proj.total_minutes if proj is not None else 0.0
            vis_ok = target.id in visible_ids
            if st == ProjectStatus.COMPLETED:
                completed += 1
            elif st == ProjectStatus.IN_PROGRESS:
                in_progress += 1
                if vis_ok:
                    vis_remaining += 1
            elif st == ProjectStatus.TODO:
                todo += 1
                if vis_ok:
                    vis_remaining += 1
            elif vis_ok:
                vis_remaining += 1

            items.append(
                CollectionItem(
                    target_id=target.id,
                    label=label,
                    common_name_fr=target.common_name_fr,
                    object_type=target.object_type,
                    constellation=target.constellation,
                    status=st,
                    total_minutes=mins,
                    visible_tonight=vis_ok,
                )
            )

        total = len(items)
        pct = round((completed / total) * 100.0, 1) if total > 0 else 0.0
        collections.append(
            ChallengeCollection(
                id=cid,
                name_fr=name_fr,
                description_fr=desc_fr,
                total_count=total,
                completed_count=completed,
                in_progress_count=in_progress,
                todo_count=todo,
                progress_pct=pct,
                visible_tonight_remaining_count=vis_remaining,
                items=items,
            )
        )
    return collections
