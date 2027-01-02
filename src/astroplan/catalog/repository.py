"""Chargement et recherche rapide dans le catalogue DSO embarqué (curaté FR + OpenNGC)."""

from __future__ import annotations

import gzip
import json
import unicodedata
from collections.abc import Sequence
from functools import lru_cache
from pathlib import Path
from typing import Any

from astroplan.domain.models import ObjectType, Target

DATA_DIR = Path(__file__).resolve().parent / "data"

OBJECT_TYPE_LABELS_FR: dict[ObjectType, str] = {
    ObjectType.HII: "Nébuleuse en émission",
    ObjectType.SNR: "Rémanent de supernova",
    ObjectType.PN: "Nébuleuse planétaire",
    ObjectType.RN: "Nébuleuse par réflexion",
    ObjectType.DN: "Nébuleuse obscure",
    ObjectType.G: "Galaxie",
    ObjectType.GCL: "Amas globulaire",
    ObjectType.OCL: "Amas ouvert",
    ObjectType.MIX: "Nébuleuse mixte (émission & réflexion)",
    ObjectType.COMET: "Comète",
}


def _normalize_text(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return ascii_only.lower().strip()


def _normalize_code(text: str) -> str:
    compact = _normalize_text(text).replace(" ", "").replace("-", "")
    for prefix in ("ngc", "ic", "m"):
        if compact.startswith(prefix) and len(compact) > len(prefix):
            rest = compact[len(prefix) :]
            digits = ""
            suffix = ""
            for ch in rest:
                if ch.isdigit() and not suffix:
                    digits += ch
                else:
                    suffix += ch
            if digits:
                return f"{prefix}{int(digits)}{suffix}"
    return compact


def _fallback_description_fr(target: Target) -> str:
    label = OBJECT_TYPE_LABELS_FR.get(target.object_type, "Objet du ciel profond")
    parts = [label]
    if target.constellation:
        parts.append(f"dans la constellation {target.constellation}")
    details: list[str] = []
    if target.magnitude is not None:
        details.append(f"magnitude {target.magnitude:.1f}")
    details.append(f"taille {target.major_axis_arcmin:.1f}' × {target.minor_axis_arcmin:.1f}'")
    return f"{' '.join(parts)} ({', '.join(details)})."


def _search_entry(t: Target) -> tuple[Target, str, set[str]]:
    codes = {_normalize_code(t.id), *(_normalize_code(a) for a in t.catalog_ids)}
    haystack = " ".join(
        [
            _normalize_text(t.id),
            _normalize_text(t.common_name_fr),
            _normalize_text(t.constellation),
            *(_normalize_text(a) for a in t.catalog_ids),
        ]
    )
    return t, haystack, codes


class CatalogRepository:
    """Catalogue en mémoire indexé (cibles curatées prioritaires + OpenNGC complet).

    Les cibles `extended` (catalogue étendu Stellarium) ne servent qu'à la recherche texte
    et à la résolution par identifiant : elles restent hors de `list_all()` / `list_curated()`.
    """

    def __init__(self, targets: Sequence[Target], extended: Sequence[Target] = ()) -> None:
        self._targets: list[Target] = list(targets)
        self._curated: list[Target] = [t for t in self._targets if t.curated_rank is not None]
        self._by_id: dict[str, Target] = {}
        self._by_alias: dict[str, Target] = {}
        self._search_index: list[tuple[Target, str, set[str]]] = []
        self._extended_index: list[tuple[Target, str, set[str]]] = []

        for t in self._targets:
            self._by_id[t.id.upper()] = t
            entry = _search_entry(t)
            for code in entry[2]:
                if code not in self._by_alias or t.curated_rank is not None:
                    self._by_alias[code] = t
            self._by_alias[_normalize_code(t.id)] = t
            self._search_index.append(entry)

        # Le catalogue principal reste prioritaire sur un identifiant ou un alias partagé
        for t in extended:
            self._by_id.setdefault(t.id.upper(), t)
            entry = _search_entry(t)
            for code in entry[2]:
                self._by_alias.setdefault(code, t)
            self._extended_index.append(entry)

    @classmethod
    def load_bundled(cls, data_dir: Path | None = None) -> CatalogRepository:
        base = data_dir or DATA_DIR
        curated_raw: list[dict[str, Any]] = json.loads(
            (base / "curated_fr.json").read_text(encoding="utf-8")
        )
        compact_path = base / "openngc_compact.json.gz"
        with gzip.open(compact_path, "rt", encoding="utf-8") as fh:
            openngc_raw: list[dict[str, Any]] = json.load(fh)

        targets: list[Target] = []
        seen: set[str] = set()
        curated_aliases: set[str] = set()
        for raw in curated_raw:
            tid = str(raw["id"])
            if tid in seen:
                continue
            seen.add(tid)
            target = Target.model_validate(raw)
            if not target.description_fr:
                target = target.model_copy(
                    update={"description_fr": _fallback_description_fr(target)}
                )
            targets.append(target)
            curated_aliases.add(_normalize_code(target.id))
            for cid in target.catalog_ids:
                curated_aliases.add(_normalize_code(cid))

        for raw in openngc_raw:
            tid = str(raw["id"])
            if tid in seen or _normalize_code(tid) in curated_aliases:
                continue
            raw_aliases = raw.get("catalog_ids") or []
            if any(_normalize_code(str(a)) in curated_aliases for a in raw_aliases):
                continue
            seen.add(tid)
            target = Target.model_validate(raw)
            if not target.description_fr:
                target = target.model_copy(
                    update={"description_fr": _fallback_description_fr(target)}
                )
            targets.append(target)
        extended_path = base / "stellarium_extended.json.gz"
        extended: list[Target] = []
        if extended_path.exists():
            with gzip.open(extended_path, "rt", encoding="utf-8") as fh:
                extended = [
                    Target.model_validate({**raw, "extended": True}) for raw in json.load(fh)
                ]
        return cls(targets, extended)

    def __len__(self) -> int:
        return len(self._targets)

    def list_curated(self) -> list[Target]:
        return list(self._curated)

    def list_all(self) -> list[Target]:
        return list(self._targets)

    def get(self, identifier: str) -> Target | None:
        direct = self._by_id.get(identifier.strip().upper())
        if direct is not None:
            return direct
        return self._by_alias.get(_normalize_code(identifier))

    def search(
        self,
        query: str = "",
        object_types: Sequence[ObjectType] | None = None,
        curated_only: bool = False,
        constellations: Sequence[str] | None = None,
        limit: int = 100,
    ) -> list[Target]:
        q_norm = _normalize_text(query)
        q_code = _normalize_code(query) if query.strip() else ""
        type_set = set(object_types) if object_types else None
        const_set = {_normalize_text(c) for c in constellations} if constellations else None

        def matches(index: list[tuple[Target, str, set[str]]]) -> list[Target]:
            exact_matches: list[Target] = []
            prefix_matches: list[Target] = []
            other_matches: list[Target] = []
            for target, haystack, codes in index:
                if curated_only and target.curated_rank is None:
                    continue
                if type_set is not None and target.object_type not in type_set:
                    continue
                if const_set is not None and _normalize_text(target.constellation) not in const_set:
                    continue

                if not q_norm:
                    other_matches.append(target)
                    continue

                if q_code in codes:
                    exact_matches.append(target)
                elif any(c.startswith(q_code) for c in codes) or _normalize_text(
                    target.common_name_fr
                ).startswith(q_norm):
                    prefix_matches.append(target)
                elif q_norm in haystack:
                    other_matches.append(target)
            return [*exact_matches, *prefix_matches, *other_matches]

        ordered = matches(self._search_index)
        # Catalogue étendu : seulement sur une recherche texte, après le catalogue principal
        if q_norm and not curated_only and len(ordered) < limit:
            ordered += matches(self._extended_index)
        return ordered[:limit]


@lru_cache(maxsize=1)
def get_default_catalog() -> CatalogRepository:
    """Retourne le catalogue embarqué mis en cache en mémoire."""
    return CatalogRepository.load_bundled()
