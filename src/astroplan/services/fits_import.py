"""Analyse d'en-têtes FITS pour pré-remplir le journal d'observations.

Le navigateur n'envoie que le texte ASCII des cartes d'en-tête FITS (jusqu'à `END`,
quelques kilo-octets par fichier) afin d'importer des centaines de brutes ou des masters
empilés Seestar/ASIAIR/N.I.N.A./Siril sans transférer les pixels.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Any

from astropy.io import fits
from pydantic import BaseModel, Field

from astroplan.catalog.repository import CatalogRepository
from astroplan.domain.models import FilterCode, Rig

CALIBRATION_TOKENS = ("DARK", "FLAT", "BIAS", "OFFSET", "MASTERDARK", "MASTERFLAT", "MASTERBIAS")

# Ordre du plus spécifique au plus générique pour éviter que « L » capture « L-eXtreme »
_FILTER_PATTERNS: list[tuple[re.Pattern[str], FilterCode]] = [
    (
        re.compile(r"\b(sii[/_\-\s]*oiii|s2[/_\-\s]*o3|d2|asq[\s_-]*d2)\b", re.I),
        FilterCode.DUAL_SII_OIII,
    ),
    (
        re.compile(
            r"\b(dual|lp|db|ha[/_\-\s]*oiii|h[/_\-\s]*o|l[\s_-]*extre?me|l[\s_-]*ultimate|"
            r"l[\s_-]*enhance|alp[\s_-]*t|nbz|triband|duo[\s_-]*band)\b",
            re.I,
        ),
        FilterCode.DUAL_HA_OIII,
    ),
    (re.compile(r"\b(l[\s_-]*pro|l[\s_-]*qef|quad)\b", re.I), FilterCode.L_PRO),
    (re.compile(r"\b(cls|uhc)\b", re.I), FilterCode.CLS_UHC),
    (re.compile(r"\b(uv[\s/_-]*ir|ir[\s/_-]*cut|ircut|uvir)\b", re.I), FilterCode.UV_IR_CUT),
    (re.compile(r"\b(h[\s_-]*alpha|halpha|ha)\b", re.I), FilterCode.HA),
    (re.compile(r"\b(o[\s_-]*iii|oiii|o3)\b", re.I), FilterCode.OIII),
    (re.compile(r"\b(s[\s_-]*ii|sii|s2)\b", re.I), FilterCode.SII),
    (re.compile(r"\b(lum|luminance|l)\b", re.I), FilterCode.L),
    (re.compile(r"\b(red|rouge|r)\b", re.I), FilterCode.R),
    (re.compile(r"\b(green|vert|g)\b", re.I), FilterCode.G),
    (re.compile(r"\b(blue|bleu|b)\b", re.I), FilterCode.B),
]

_FILENAME_OBJ_RE = re.compile(
    r"^(?:light|stacked_\d+|sub|master(?:_light)?)[_\-\s]+([^_]+?)(?:_\d+(?:\.\d+)?s\b|_|$)",
    re.I,
)
_FILENAME_EXP_RE = re.compile(r"(?:^|[_\-\s])(\d+(?:\.\d+)?)s(?:[_\-\s.]|$)", re.I)
_FILENAME_DATE_RE = re.compile(r"(20\d{2})[-_]?([01]\d)[-_]?([0-3]\d)")
_CATALOG_CODE_RE = re.compile(
    r"\b((?:M|NGC|IC|SH2|SH|LDN|LBN|VDB|B|BARNARD|C|CALDWELL|ARP|HCG|ABELL|CED|RCW|CR|MEL)[\s_-]?\d+[A-Z]?)\b",
    re.I,
)


class FitsHeaderInput(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    header_text: str = Field(max_length=120_000)


class FitsSessionCandidate(BaseModel):
    target_id: str
    known_in_catalog: bool
    common_name_fr: str = ""
    session_date: date
    filter_used: FilterCode
    exposure_count: int = Field(ge=1)
    sub_exposure_sec: float = Field(gt=0.0)
    total_minutes: float = Field(ge=0.0)
    rig_id: str | None = None
    instrument_hint: str = ""
    file_count: int = Field(ge=1)
    is_stacked: bool = False


class ParseFitsResponse(BaseModel):
    sessions: list[FitsSessionCandidate]
    total_files: int
    parsed_light_files: int
    ignored_calibration: int
    ignored_invalid: int
    warnings_fr: list[str] = Field(default_factory=list)


def _parse_astropy_header(header_text: str) -> fits.Header | None:
    """Parse une chaîne d'en-tête FITS (cartes de 80 caractères, avec ou sans `END`)."""
    raw = header_text.encode("ascii", errors="ignore").decode("ascii")
    if not raw.strip():
        return None
    if not raw.lstrip().startswith("SIMPLE"):
        return None
    try:
        return fits.Header.fromstring(raw)
    except Exception:
        # Repli tolérant si l'en-tête a été tronqué avant END ou contient une carte atypique
        try:
            cards = [raw[i : i + 80] for i in range(0, len(raw), 80)]
            cleaned: list[str] = []
            for card in cards:
                if card.startswith("END"):
                    break
                if len(card) >= 8:
                    cleaned.append(card.ljust(80)[:80])
            if not cleaned:
                return None
            return fits.Header.fromstring("".join(cleaned))
        except Exception:
            return None


def _header_str(header: fits.Header, *keys: str) -> str:
    for key in keys:
        val: Any = header.get(key)
        if val is not None:
            text = str(val).strip()
            if text:
                return text
    return ""


def _header_float(header: fits.Header, *keys: str) -> float | None:
    for key in keys:
        val: Any = header.get(key)
        if isinstance(val, int | float) and not isinstance(val, bool) and val > 0:
            return float(val)
        if isinstance(val, str):
            try:
                parsed = float(val.strip())
            except ValueError:
                continue
            if parsed > 0:
                return parsed
    return None


def _header_int(header: fits.Header, *keys: str) -> int | None:
    val = _header_float(header, *keys)
    return int(round(val)) if val is not None and val >= 1 else None


def _is_calibration_frame(header: fits.Header, filename: str) -> bool:
    frame_type = _header_str(header, "IMAGETYP", "FRAME", "OBSTYPE").upper()
    compact = re.sub(r"[\s_-]+", "", frame_type)
    if any(tok in compact for tok in CALIBRATION_TOKENS):
        return True
    stem = re.sub(r"[\s-]+", "_", filename.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]).upper()
    return any(
        stem.startswith(prefix)
        for prefix in (
            "DARK_",
            "FLAT_",
            "BIAS_",
            "OFFSET_",
            "MASTERDARK",
            "MASTERFLAT",
            "MASTERBIAS",
        )
    )


def _map_filter(raw_filter: str, filename: str) -> FilterCode:
    for source in (raw_filter, filename.replace("_", " ").replace("-", " ")):
        if not source.strip():
            continue
        for pattern, code in _FILTER_PATTERNS:
            if pattern.search(source):
                return code
    return FilterCode.NONE


def _clean_object_name(raw: str) -> str:
    cleaned = raw.strip()
    cleaned = re.sub(r"^(?:light|stacked_\d+|mosaic)[_\-\s]+", "", cleaned, flags=re.I)
    cleaned = re.sub(r"[_\-\s]+(?:mosaic|panel[_\s]*\d+|p\d+)$", "", cleaned, flags=re.I)
    return cleaned.strip()


def _resolve_target(
    header: fits.Header, filename: str, catalog: CatalogRepository
) -> tuple[str, bool, str]:
    base_name = filename.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    stem = base_name.rsplit(".", 1)[0]
    candidates: list[str] = []

    raw_obj = _header_str(header, "OBJECT", "OBJNAME", "TARGET")
    if raw_obj:
        candidates.append(_clean_object_name(raw_obj))
        candidates.append(raw_obj)

    m_file = _FILENAME_OBJ_RE.match(stem)
    if m_file:
        candidates.append(_clean_object_name(m_file.group(1)))

    for text in (raw_obj, stem.replace("_", " ")):
        if text:
            m_code = _CATALOG_CODE_RE.search(text)
            if m_code:
                candidates.append(m_code.group(1))

    for cand in candidates:
        if not cand:
            continue
        found = catalog.get(cand)
        if found is not None:
            return found.id, True, found.common_name_fr

    fallback = next((c for c in candidates if c), "") or stem
    return fallback.strip().upper()[:64], False, ""


def _parse_astro_night_date(header: fits.Header, filename: str) -> date | None:
    raw = _header_str(header, "DATE-LOC", "DATE-OBS", "DATE")
    if raw:
        iso = raw.strip().rstrip("Z")
        try:
            dt = datetime.fromisoformat(iso)
            # Règle astronomique midi → midi : avant 12 h, c'est la nuit de la veille
            return (dt - timedelta(days=1)).date() if dt.hour < 12 else dt.date()
        except ValueError:
            try:
                return date.fromisoformat(iso[:10])
            except ValueError:
                pass

    m = _FILENAME_DATE_RE.search(filename)
    if m:
        try:
            return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    return None


def _extract_exposure(header: fits.Header, filename: str) -> tuple[int, float, bool] | None:
    exptime = _header_float(header, "EXPTIME", "EXPOSURE")
    total_exp = _header_float(header, "TOTALEXP", "LIVETIME")
    stack_cnt = _header_int(header, "STACKCNT", "NCOMBINE")
    file_exp_match = _FILENAME_EXP_RE.search(filename)
    file_exp = float(file_exp_match.group(1)) if file_exp_match else None

    if stack_cnt is not None and stack_cnt > 1:
        if exptime is not None:
            if total_exp is not None and abs(exptime * stack_cnt - total_exp) <= 0.1 * total_exp:
                sub = exptime
            elif file_exp is not None and abs(exptime - file_exp * stack_cnt) <= 0.1 * exptime:
                sub = file_exp
            elif exptime > 1200.0:
                sub = exptime / stack_cnt
            else:
                sub = exptime
        elif total_exp is not None:
            sub = total_exp / stack_cnt
        elif file_exp is not None:
            sub = file_exp
        else:
            return None
        return stack_cnt, round(sub, 1), True

    sub_single = exptime if exptime is not None else file_exp
    if sub_single is None or sub_single <= 0:
        return None
    return 1, round(sub_single, 1), False


def _match_rig(header: fits.Header, rigs: Sequence[Rig]) -> tuple[str | None, str]:
    telescop = _header_str(header, "TELESCOP")
    instrume = _header_str(header, "INSTRUME")
    hint = " · ".join(part for part in (telescop, instrume) if part)
    if not hint or not rigs:
        return None, hint

    haystack = re.sub(r"[^a-z0-9]+", " ", hint.lower()).strip()
    tokens = [t for t in haystack.split() if len(t) >= 3]
    best_id: str | None = None
    best_score = 0
    for rig in rigs:
        rig_text = re.sub(r"[^a-z0-9]+", " ", f"{rig.name} {rig.camera_name}".lower())
        score = 0
        if telescop and telescop.lower() in rig_text:
            score += 4
        if instrume and instrume.lower() in rig_text:
            score += 4
        for tok in tokens:
            if tok in rig_text:
                score += 1
        if score > best_score:
            best_score = score
            best_id = rig.id
    return (best_id if best_score >= 2 else None), hint


def parse_fits_headers(
    files: Sequence[FitsHeaderInput],
    catalog: CatalogRepository,
    rigs: Sequence[Rig],
) -> ParseFitsResponse:
    """Analyse un lot d'en-têtes FITS et les regroupe en séances candidates pour le Journal."""
    ignored_calibration = 0
    ignored_invalid = 0
    parsed_lights = 0
    warnings: list[str] = []

    grouped: dict[
        tuple[str, date, FilterCode, float, str | None],
        dict[str, Any],
    ] = {}

    for item in files:
        header = _parse_astropy_header(item.header_text)
        if header is None:
            ignored_invalid += 1
            continue
        if _is_calibration_frame(header, item.filename):
            ignored_calibration += 1
            continue

        exp = _extract_exposure(header, item.filename)
        if exp is None:
            ignored_invalid += 1
            continue
        exp_count, sub_sec, is_stacked = exp

        night = _parse_astro_night_date(header, item.filename)
        if night is None:
            night = date.today()
            warnings.append(
                f"Date absente dans {item.filename} : date du jour utilisée par défaut."
            )

        target_id, known, common_name = _resolve_target(header, item.filename, catalog)
        flt = _map_filter(_header_str(header, "FILTER"), item.filename)
        rig_id, hint = _match_rig(header, rigs)

        parsed_lights += 1
        key = (target_id, night, flt, sub_sec, rig_id)
        entry = grouped.get(key)
        if entry is None:
            grouped[key] = {
                "target_id": target_id,
                "known_in_catalog": known,
                "common_name_fr": common_name,
                "session_date": night,
                "filter_used": flt,
                "exposure_count": exp_count,
                "sub_exposure_sec": sub_sec,
                "rig_id": rig_id,
                "instrument_hint": hint,
                "file_count": 1,
                "is_stacked": is_stacked,
            }
        else:
            entry["exposure_count"] += exp_count
            entry["file_count"] += 1
            entry["is_stacked"] = entry["is_stacked"] or is_stacked
            if not entry["instrument_hint"] and hint:
                entry["instrument_hint"] = hint

    sessions = [
        FitsSessionCandidate(
            **data,
            total_minutes=round((data["exposure_count"] * data["sub_exposure_sec"]) / 60.0, 1),
        )
        for data in sorted(
            grouped.values(),
            key=lambda d: (d["session_date"], d["target_id"], d["filter_used"].value),
            reverse=True,
        )
    ]

    return ParseFitsResponse(
        sessions=sessions,
        total_files=len(files),
        parsed_light_files=parsed_lights,
        ignored_calibration=ignored_calibration,
        ignored_invalid=ignored_invalid,
        warnings_fr=list(dict.fromkeys(warnings))[:5],
    )
