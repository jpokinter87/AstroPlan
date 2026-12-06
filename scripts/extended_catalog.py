"""Génère le catalogue étendu (objets hors sélection, cherchables et épinglables).

Usage (depuis la racine du dépôt) :
    uv run python scripts/extended_catalog.py

Source : catalogue DSO de Stellarium (même source que `stellarium_catalog.py`). On garde les
catalogues de nébuleuses, d'amas et d'objets particuliers, sauf les objets portant un numéro
M/NGC/IC/Caldwell (couverts par OpenNGC) et ceux déjà présents dans le catalogue embarqué.
Écrit `src/astroplan/catalog/data/stellarium_extended.json.gz` (cf.
docs/superpowers/specs/2026-12-06-catalogue-etendu-design.md).
"""

from __future__ import annotations

import gzip
import json
import re
import sys
from pathlib import Path
from typing import Any

import astropy.units as u
import httpx
from astropy.coordinates import SkyCoord, get_constellation

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stellarium_catalog import (  # noqa: E402
    STELLARIUM_CATALOG_URL,
    STELLARIUM_NAMES_URL,
    STELLARIUM_TYPE_MAP,
    _clean_float,
    _clean_int,
    _norm_key,
    _parse_stellarium_names,
)

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "src" / "astroplan" / "catalog" / "data"
OUT = DATA_DIR / "stellarium_extended.json.gz"

# Types douteux (« ? ») ou abrégés absents de la table commune
EXTRA_TYPES = {"Cl": "OCl", "PN?": "PN", "SR?": "SNR"}

# (colonne 0-based, préfixe d'identifiant, libellé FR), par ordre de priorité pour l'identifiant
FAMILIES: list[tuple[int, str, str]] = [
    (21, "SH2-", "Région HII Sharpless"),
    (22, "VDB", "Nébuleuse par réflexion van den Bergh"),
    (20, "B", "Nébuleuse obscure Barnard"),
    (25, "LBN", "Nébuleuse brillante Lynds"),
    (24, "LDN", "Nébuleuse obscure Lynds"),
    (30, "CED", "Nébuleuse diffuse Cederblad"),
    (23, "RCW", "Région HII RCW"),
    (40, "DWB", "Région HII DWB"),
    (26, "CR", "Amas Collinder"),
    (27, "MEL", "Amas Melotte"),
    (41, "TR", "Amas Trumpler"),
    (42, "ST", "Amas Stock"),
    (43, "RU", "Amas Ruprecht"),
    (39, "VDBH", "Nébuleuse van den Bergh-Herbst"),
    (44, "VDB-HA", "Amas van den Bergh-Hagen"),
    (31, "ARP", "Galaxie particulière Arp"),
    (37, "HCG", "Groupe compact de Hickson"),
    (35, "SNR G", "Rémanent de supernova"),
    (34, "PN G", "Nébuleuse planétaire"),
    (33, "PK ", "Nébuleuse planétaire"),
]
EXCLUDED_COLS = (16, 17, 18, 19)  # NGC, IC, M, Caldwell

DEFAULT_SIZE_ARCMIN = {"OCl": 5.0, "G": 1.0, "PN": 0.5, "DN": 5.0, "SNR": 10.0}


def _dedup_key(code: str) -> str:
    """Identifiant comparable : majuscules, sans séparateurs ni zéros de tête (B033 = B33)."""
    compact = re.sub(r"[^A-Z0-9.+]", "", code.upper())
    return re.sub(r"(?<=[A-Z])0+(?=\d)", "", _norm_key(compact))


def _bundled_keys() -> set[str]:
    keys: set[str] = set()
    curated = json.loads((DATA_DIR / "curated_fr.json").read_text(encoding="utf-8"))
    with gzip.open(DATA_DIR / "openngc_compact.json.gz", "rt", encoding="utf-8") as fh:
        compact = json.load(fh)
    for raw in [*curated, *compact]:
        for cid in [raw["id"], *(raw.get("catalog_ids") or [])]:
            keys.add(_dedup_key(str(cid)))
    return keys


def _aliases(cols: list[str]) -> list[tuple[str, str]]:
    """(identifiant, libellé de famille) de chaque catalogue retenu où figure l'objet."""
    found: list[tuple[str, str]] = []
    for col, prefix, label in FAMILIES:
        raw = cols[col].strip()
        if not raw or raw == "0":
            continue
        if col in (30, 33, 34, 35, 37, 39):  # identifiants texte (Ced 19f, PN G 120.0+09.8…)
            value = raw.replace(" ", "")
        else:
            n = _clean_int(raw)
            if n is None:
                continue
            value = str(n)
        found.append((f"{prefix}{value}", label))
    return found


def build() -> list[dict[str, Any]]:
    print("Téléchargement du catalogue DSO Stellarium…")
    cat = httpx.get(STELLARIUM_CATALOG_URL, timeout=60.0, follow_redirects=True)
    cat.raise_for_status()
    names_resp = httpx.get(STELLARIUM_NAMES_URL, timeout=30.0, follow_redirects=True)
    names_resp.raise_for_status()
    names = _parse_stellarium_names(names_resp.text)
    bundled = _bundled_keys()

    items: list[dict[str, Any]] = []
    labels: list[str] = []
    seen: set[str] = set()
    for line in cat.text.splitlines():
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) < 45 or any(_clean_int(cols[i]) for i in EXCLUDED_COLS):
            continue
        raw_type = cols[5].strip()
        otype = STELLARIUM_TYPE_MAP.get(raw_type) or EXTRA_TYPES.get(raw_type)
        aliases = _aliases(cols)
        if otype is None or not aliases:
            continue
        keys = {_dedup_key(a) for a, _ in aliases}
        if keys & bundled or keys & seen:
            continue
        seen |= keys
        try:
            ra_deg = float(cols[1]) % 360.0
            dec_deg = float(cols[2])
        except ValueError:
            continue

        # Une nébuleuse obscure n'a pas de magnitude (Stellarium y range autre chose)
        mag = None if otype == "DN" else (_clean_float(cols[4]) or _clean_float(cols[3]))
        maj = _clean_float(cols[7]) or DEFAULT_SIZE_ARCMIN.get(otype, 3.0)
        min_ax = min(maj, _clean_float(cols[8]) or maj)
        pa = _clean_float(cols[9])
        primary, label = aliases[0]
        cname = next((names[k] for a, _ in aliases if (k := _norm_key(a)) in names), "")
        items.append(
            {
                "id": primary,
                "catalog_ids": [a for a, _ in aliases],
                "common_name_fr": f"{cname} ({primary})" if cname else f"{label} {primary}",
                "ra_deg": round(ra_deg, 5),
                "dec_deg": round(dec_deg, 5),
                "major_axis_arcmin": round(max(0.1, maj), 2),
                "minor_axis_arcmin": round(max(0.1, min_ax), 2),
                "position_angle_deg": round(pa % 180.0, 1) if pa and pa > 0 else None,
                "magnitude": round(mag, 2) if mag is not None else None,
                "object_type": otype,
                "difficulty": "difficile",
            }
        )
        labels.append(label)

    coords = SkyCoord(
        ra=[t["ra_deg"] for t in items] * u.deg, dec=[t["dec_deg"] for t in items] * u.deg
    )
    for item, label, const in zip(
        items, labels, get_constellation(coords, short_name=True), strict=True
    ):
        item["constellation"] = str(const)
        mag_txt = f"magnitude {item['magnitude']:.1f}, " if item["magnitude"] is not None else ""
        item["description_fr"] = (
            f"{label} dans {const} ({mag_txt}taille {item['major_axis_arcmin']:.1f}' × "
            f"{item['minor_axis_arcmin']:.1f}'). Objet hors sélection AstroPlan (catalogue "
            "Stellarium) : jamais proposé automatiquement, épinglez-le pour le planifier."
        )
    return items


def main() -> None:
    items = build()
    with gzip.open(OUT, "wt", encoding="utf-8") as fh:
        json.dump(items, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(items)} objets → {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} Ko)")


if __name__ == "__main__":
    main()
