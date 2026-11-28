"""Import des catalogues spécialisés astrophotographie depuis le catalogue DSO Stellarium v3.23.

Couvre : Caldwell (C), Sharpless (Sh2), van den Bergh (VdB), Barnard (B),
Arp (galaxies particulières), Hickson (HCG), Lynds Bright/Dark (LBN/LDN),
Cederblad (Ced) et rémanents/planétaires remarquables.
"""

from __future__ import annotations

import math
import re
from typing import Any

import astropy.units as u
import httpx
from astropy.coordinates import SkyCoord, get_constellation

STELLARIUM_CATALOG_URL = (
    "https://raw.githubusercontent.com/Stellarium/stellarium/master/nebulae/default/catalog.txt"
)
STELLARIUM_NAMES_URL = (
    "https://raw.githubusercontent.com/Stellarium/stellarium/master/nebulae/default/names.dat"
)

STELLARIUM_TYPE_MAP: dict[str, str] = {
    "G": "G",
    "Gx": "G",
    "GX": "G",
    "AGx": "G",
    "rG": "G",
    "RG": "G",
    "IG": "G",
    "IG2": "G",
    "IG3": "G",
    "GiG": "G",
    "CGG": "G",
    "ClG": "G",
    "SA": "G",
    "SC": "G",
    "CL": "G",
    "HII": "HII",
    "HA": "HII",
    "EN": "HII",
    "BN": "HII",
    "GNe": "HII",
    "SFR": "HII",
    "bub": "HII",
    "ISM": "HII",
    "NB": "MIX",
    "C+N": "MIX",
    "RN": "RN",
    "RNe": "RN",
    "DN": "DN",
    "DNe": "DN",
    "MoC": "DN",
    "PN": "PN",
    "SNR": "SNR",
    "SNRG": "SNR",
    "OC": "OCl",
    "OpC": "OCl",
    "GC": "GCl",
}

CATALOG_FR_META: dict[str, tuple[str, str, str]] = {
    "C": (
        "Catalogue Caldwell",
        "intermediaire",
        "Objet phare du catalogue Caldwell (complément du catalogue Messier).",
    ),
    "SH2": (
        "Région HII Sharpless",
        "intermediaire",
        "Nébuleuse en émission du catalogue Sharpless : idéale en Dual-Band Ha/OIII ou SHO.",
    ),
    "VDB": (
        "Nébuleuse par réflexion VdB",
        "difficile",
        "Nébuleuse par réflexion du catalogue van den Bergh : privilégier le LRGB sans Lune.",
    ),
    "B": (
        "Nébuleuse obscure Barnard",
        "difficile",
        "Nuage de poussière du catalogue Barnard : contraste sur fond étoilé sous ciel noir.",
    ),
    "ARP": (
        "Galaxie particulière Arp",
        "intermediaire",
        "Galaxie en interaction (Atlas d'Arp) : idéale en LRGB aux focales moyennes à longues.",
    ),
    "HCG": (
        "Groupe compact de Hickson",
        "difficile",
        "Groupe serré de galaxies (Hickson) : cible exigeante pour focales moyennes à longues.",
    ),
    "LBN": (
        "Nébuleuse brillante Lynds",
        "intermediaire",
        "Nébuleuse diffuse du catalogue Lynds Bright Nebulae : poses longues en Ha/OIII ou LRGB.",
    ),
    "LDN": (
        "Nébuleuse obscure Lynds",
        "difficile",
        "Nuage sombre étendu (Lynds Dark Nebulae) : à imager en large bande sous ciel très sombre.",
    ),
    "CED": (
        "Nébuleuse diffuse Cederblad",
        "intermediaire",
        "Nébuleuse galactique diffuse (catalogue Cederblad) : intéressante en LRGB ou Dual-Band.",
    ),
    "SNR": (
        "Rémanent de supernova",
        "difficile",
        "Rémanent filamenteux galactique : privilégier les filtres bande étroite Ha et OIII.",
    ),
}


def _norm_key(code: str) -> str:
    compact = re.sub(r"[^A-Z0-9]", "", code.upper())
    for prefix in ("NGC", "IC", "SH2", "VDB", "LDN", "LBN", "ARP", "HCG", "CED", "M", "C", "B"):
        if compact.startswith(prefix) and len(compact) > len(prefix):
            rest = compact[len(prefix) :]
            m = re.match(r"^0*(\d+)(.*)$", rest)
            if m:
                return f"{prefix}{m.group(1)}{m.group(2)}"
    return compact


def _clean_int(val: str) -> int | None:
    s = val.strip()
    if not s or s == "0":
        return None
    try:
        n = int(s)
        return n if n > 0 else None
    except ValueError:
        return None


def _clean_float(val: str) -> float | None:
    s = val.strip()
    if not s:
        return None
    try:
        v = float(s)
        return None if v >= 98.0 else v
    except ValueError:
        return None


def _parse_stellarium_names(raw: str) -> dict[str, str]:
    """Parse names.dat (premier nom usuel par identifiant normalisé)."""
    names: dict[str, str] = {}
    pat = re.compile(r'^([^\t"]+?)\s+_\("([^"]+)"\)')
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = pat.match(line)
        if not m:
            continue
        key = _norm_key(m.group(1))
        if key and key not in names:
            names[key] = m.group(2).strip()
    return names


def _ang_sep_arcmin(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    d_dec = dec1 - dec2
    if abs(d_dec) > 1.0:
        return abs(d_dec) * 60.0
    cos_d = math.cos(math.radians(0.5 * (dec1 + dec2)))
    d_ra = ((ra1 - ra2 + 180.0) % 360.0 - 180.0) * cos_d
    return math.hypot(d_ra, d_dec) * 60.0


def enrich_curated_with_stellarium(
    curated_targets: list[dict[str, Any]],
    compact_targets: dict[str, dict[str, Any]],
    seen_curated_ids: set[str],
    rank_start: int = 371,
) -> int:
    """Télécharge Stellarium DSO v3.23, enrichit les alias et ajoute les catalogues spécialisés."""
    print("Téléchargement du catalogue DSO Stellarium (v3.23)...")
    cat_resp = httpx.get(STELLARIUM_CATALOG_URL, timeout=45.0, follow_redirects=True)
    cat_resp.raise_for_status()
    names_resp = httpx.get(STELLARIUM_NAMES_URL, timeout=20.0, follow_redirects=True)
    names_resp.raise_for_status()
    common_names = _parse_stellarium_names(names_resp.text)

    # Index existant des cibles curatées par alias normalisé (priorité aux meilleurs rangs)
    curated_by_alias: dict[str, dict[str, Any]] = {}
    for t in sorted(curated_targets, key=lambda x: x.get("curated_rank") or 9999):
        curated_by_alias.setdefault(_norm_key(t["id"]), t)
        for cid in t.get("catalog_ids", [t["id"]]):
            curated_by_alias.setdefault(_norm_key(cid), t)

    # Candidats classés par famille de catalogue spécialisé
    buckets: dict[str, list[dict[str, Any]]] = {
        "C": [],
        "SH2": [],
        "VDB": [],
        "B": [],
        "ARP": [],
        "HCG": [],
        "LBN": [],
        "LDN": [],
        "CED": [],
        "SNR": [],
    }
    seen_primary_in_buckets: set[str] = set()

    for line in cat_resp.text.splitlines():
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) < 40:
            continue

        raw_type = cols[5].strip()
        otype = STELLARIUM_TYPE_MAP.get(raw_type)
        if otype is None:
            continue

        try:
            ra_deg = float(cols[1].strip()) % 360.0
            dec_deg = float(cols[2].strip())
        except ValueError:
            continue

        b_mag = _clean_float(cols[3])
        v_mag = _clean_float(cols[4])
        mag = v_mag if v_mag is not None else b_mag

        maj = _clean_float(cols[7]) or 0.0
        min_ax = _clean_float(cols[8]) or 0.0
        pa_raw = _clean_float(cols[9])
        pa_deg = pa_raw % 180.0 if pa_raw is not None and pa_raw > 0 else None

        ngc = _clean_int(cols[16])
        ic = _clean_int(cols[17])
        messier = _clean_int(cols[18])
        caldwell = _clean_int(cols[19])
        barnard = _clean_int(cols[20])
        sh2 = _clean_int(cols[21])
        vdb = _clean_int(cols[22])
        ldn = _clean_int(cols[24])
        lbn = _clean_int(cols[25])
        ced = cols[30].strip()
        arp = _clean_int(cols[31])
        snr_g = cols[35].strip()
        hcg = cols[37].strip()

        # Construire la liste des alias de cette entrée Stellarium
        aliases: list[str] = []
        if messier:
            aliases.append(f"M{messier}")
        if ngc:
            aliases.append(f"NGC{ngc}")
        if ic:
            aliases.append(f"IC{ic}")
        if caldwell:
            aliases.append(f"C{caldwell}")
        if sh2:
            aliases.append(f"SH2-{sh2}")
        if vdb:
            aliases.append(f"VDB{vdb}")
        if barnard:
            aliases.append(f"B{barnard}")
        if arp:
            aliases.append(f"ARP{arp}")
        if hcg:
            m_hcg = re.match(r"(\d+)", hcg)
            hcg_code = f"HCG{m_hcg.group(1)}" if m_hcg else f"HCG{hcg.upper().replace(' ', '')}"
            aliases.append(hcg_code)
        if lbn:
            aliases.append(f"LBN{lbn}")
        if ldn:
            aliases.append(f"LDN{ldn}")
        if ced:
            ced_code = f"CED{ced.upper().replace(' ', '')}"
            aliases.append(ced_code)
        if snr_g:
            aliases.append(f"SNR {snr_g}")

        if not aliases:
            continue

        # 1. Si l'objet existe déjà dans nos curatés, enrichir ses alias cross-catalogues
        matched_existing: dict[str, Any] | None = None
        for al in aliases:
            existing = curated_by_alias.get(_norm_key(al))
            if existing is not None:
                matched_existing = existing
                break
        if matched_existing is not None:
            existing_ids: list[str] = matched_existing.setdefault(
                "catalog_ids", [matched_existing["id"]]
            )
            existing_norm = {_norm_key(x) for x in existing_ids}
            for al in aliases:
                if _norm_key(al) not in existing_norm:
                    existing_ids.append(al)
                    existing_norm.add(_norm_key(al))
                    curated_by_alias[_norm_key(al)] = matched_existing
            continue

        # 2. Déterminer la famille spécialisée prioritaire et les critères qualité photo
        family: str | None = None
        primary_id: str | None = None
        default_maj = 5.0

        if caldwell is not None:
            family = "C"
            primary_id = f"NGC{ngc}" if ngc else (f"IC{ic}" if ic else f"C{caldwell}")
            default_maj = 10.0
        elif sh2 is not None and (maj >= 3.0 or maj == 0.0):
            family = "SH2"
            primary_id = f"SH2-{sh2}"
            otype = "HII"
            default_maj = 12.0
        elif vdb is not None and (maj >= 2.0 or maj == 0.0):
            family = "VDB"
            primary_id = f"VDB{vdb}"
            otype = "RN"
            default_maj = 6.0
        elif barnard is not None and maj >= 4.0:
            family = "B"
            primary_id = f"B{barnard}"
            otype = "DN"
            default_maj = 10.0
        elif arp is not None and maj >= 1.8 and (mag is None or mag <= 13.8):
            family = "ARP"
            primary_id = f"ARP{arp}"
            otype = "G"
            default_maj = 3.0
        elif hcg and maj >= 1.2 and (mag is None or mag <= 14.5):
            family = "HCG"
            primary_id = hcg_code
            otype = "G"
            default_maj = 2.5
        elif snr_g and maj >= 5.0 and dec_deg >= -30.0:
            family = "SNR"
            primary_id = f"SNR-{snr_g.split()[0]}"
            otype = "SNR"
            default_maj = 15.0
        elif lbn is not None and maj >= 12.0 and dec_deg >= -30.0:
            family = "LBN"
            primary_id = f"LBN{lbn}"
            otype = "HII"
            default_maj = 15.0
        elif ced and maj >= 8.0 and dec_deg >= -30.0:
            family = "CED"
            primary_id = ced_code
            default_maj = 10.0
        elif ldn is not None and maj >= 18.0 and dec_deg >= -30.0:
            family = "LDN"
            primary_id = f"LDN{ldn}"
            otype = "DN"
            default_maj = 20.0

        if family is None or primary_id is None:
            continue

        norm_pid = _norm_key(primary_id)
        if norm_pid in seen_primary_in_buckets or primary_id in seen_curated_ids:
            continue
        seen_primary_in_buckets.add(norm_pid)

        maj_final = round(max(1.0, maj if maj > 0 else default_maj), 1)
        min_final = round(
            min(maj_final, min_ax if min_ax > 0 else maj_final * 0.72),
            1,
        )

        # Chercher un nom usuel dans Stellarium names.dat
        cname = ""
        for al in aliases:
            if _norm_key(al) in common_names:
                cname = common_names[_norm_key(al)]
                break

        # Score de tri interne par famille (favorise taille, brillance et visibilité tempérée)
        dec_bonus = 20.0 if dec_deg >= -25.0 else 0.0
        mag_bonus = max(0.0, (14.0 - mag) * 3.0) if mag is not None else 6.0
        size_bonus = min(40.0, maj_final * 0.8)
        sort_score = dec_bonus + mag_bonus + size_bonus + (15.0 if cname else 0.0)

        ordered_aliases = [primary_id] + [a for a in aliases if _norm_key(a) != norm_pid]
        buckets[family].append(
            {
                "_score": sort_score,
                "_family": family,
                "id": primary_id,
                "catalog_ids": ordered_aliases,
                "common_name_fr": cname,
                "ra_deg": round(ra_deg, 5),
                "dec_deg": round(dec_deg, 5),
                "major_axis_arcmin": maj_final,
                "minor_axis_arcmin": min_final,
                "position_angle_deg": round(pa_deg, 1) if pa_deg is not None else None,
                "magnitude": round(mag, 2) if mag is not None else None,
                "surface_brightness": None,
                "object_type": otype,
            }
        )

    # Quotas par famille : complets sur C, Sh2, VdB, Barnard, Arp, HCG + sélection LBN/LDN/Ced/SNR
    family_quotas: list[tuple[str, int]] = [
        ("C", 110),
        ("SH2", 280),
        ("VDB", 150),
        ("B", 240),
        ("ARP", 180),
        ("HCG", 70),
        ("LBN", 90),
        ("LDN", 80),
        ("CED", 45),
        ("SNR", 35),
    ]

    selected_new: list[dict[str, Any]] = []
    # Index spatial simplifié des objets déjà retenus (curatés existants + nouveaux)
    existing_coords: list[tuple[float, float, str]] = [
        (float(t["ra_deg"]), float(t["dec_deg"]), str(t["object_type"])) for t in curated_targets
    ]

    for fam, quota in family_quotas:
        items = buckets[fam]
        items.sort(key=lambda x: x["_score"], reverse=True)
        added_fam = 0
        for item in items:
            if added_fam >= quota:
                break
            ra_i = float(item["ra_deg"])
            dec_i = float(item["dec_deg"])
            ot_i = str(item["object_type"])
            # Dédoublonnage spatial : éviter deux entrées quasi identiques du même type (< 4')
            is_dup = False
            for r0, d0, ot0 in existing_coords:
                if ot0 == ot_i and _ang_sep_arcmin(ra_i, dec_i, r0, d0) < 4.0:
                    is_dup = True
                    break
            if is_dup:
                continue

            selected_new.append(item)
            existing_coords.append((ra_i, dec_i, ot_i))
            added_fam += 1

    if not selected_new:
        return 0

    # Calcul vectorisé des constellations IAU 100 % hors-ligne via Astropy
    coords = SkyCoord(
        ra=[x["ra_deg"] for x in selected_new] * u.deg,
        dec=[x["dec_deg"] for x in selected_new] * u.deg,
    )
    constellations = get_constellation(coords, short_name=True)

    rank_cursor = rank_start
    for item, const in zip(selected_new, constellations, strict=True):
        fam = str(item.pop("_family"))
        item.pop("_score", None)
        label_cat, default_diff, advice = CATALOG_FR_META[fam]
        cname = item["common_name_fr"]
        if not cname:
            cname = f"{label_cat} {item['id']}"
        elif (
            fam in {"SH2", "VDB", "B", "ARP", "HCG", "LBN", "LDN", "CED"}
            and item["id"] not in cname
        ):
            cname = f"{cname} ({item['id']})"
        item["common_name_fr"] = cname
        item["constellation"] = str(const)
        mag_txt = f"mag {item['magnitude']:.1f}, " if item["magnitude"] is not None else ""
        item["description_fr"] = (
            f"{label_cat} dans {const} ({mag_txt}{item['major_axis_arcmin']:.1f}' × "
            f"{item['minor_axis_arcmin']:.1f}'). {advice}"
        )
        item["difficulty"] = (
            "facile"
            if (item["magnitude"] is not None and item["magnitude"] <= 8.5)
            else default_diff
        )
        item["curated_rank"] = rank_cursor
        rank_cursor += 1

        curated_targets.append(item)
        seen_curated_ids.add(item["id"])
        compact_targets[item["id"]] = item

    return len(selected_new)
