"""Parseur MPC `Soft00Cmt.txt` et calcul orbital 100 % hors-ligne pour comètes.

Implémente les trois régimes keplériens (elliptique, parabolique via Barker, hyperbolique),
la rotation écliptique J2000 → équatorial J2000 (ICRS), la correction de temps-lumière et la
position héliocentrique de la Terre via les éphémérides intégrées d'Astropy (compatible Pyodide).
"""

from __future__ import annotations

import contextlib
import math
import re
from datetime import UTC, date, datetime, timedelta

import astropy.units as u
from astropy.coordinates import get_body_barycentric, solar_system_ephemeris
from astropy.time import Time
from pydantic import BaseModel, Field

from astroplan.domain.models import Difficulty, ObjectType, Target

MPC_COMETS_URL = "https://www.minorplanetcenter.net/iau/Ephemerides/Comets/Soft00Cmt.txt"

# Constante gravitationnelle gaussienne (rad / jour)
K_GAUSS = 0.01720209895
# Obliquité moyenne de l'écliptique à J2000.0 (radians)
EPS_J2000_RAD = math.radians(23.439291111)
# Vitesse de la lumière en UA / jour (pour correction temps-lumière)
C_AU_PER_DAY = 173.144632674


class CometElements(BaseModel):
    """Éléments orbitaux osculateurs d'une comète (format MPC `Soft00Cmt.txt`)."""

    id: str
    designation: str
    name: str
    perihelion_year: int = Field(ge=1000, le=3000)
    perihelion_month: int = Field(ge=1, le=12)
    perihelion_day: float = Field(gt=0.0, lt=33.0)
    q_au: float = Field(gt=0.0, allow_inf_nan=False)
    eccentricity: float = Field(ge=0.0, allow_inf_nan=False)
    arg_perihelion_deg: float = Field(allow_inf_nan=False)
    asc_node_deg: float = Field(allow_inf_nan=False)
    inclination_deg: float = Field(allow_inf_nan=False)
    abs_mag: float = Field(default=10.0, allow_inf_nan=False)
    slope_param: float = Field(default=4.0, allow_inf_nan=False)
    updated_at: str = ""


class CometEphemeris(BaseModel):
    """Position géocentrique J2000 et photométrie estimée d'une comète à un instant donné."""

    ra_deg: float
    dec_deg: float
    r_au: float
    delta_au: float
    elongation_deg: float
    magnitude: float
    motion_arcsec_min: float = 0.0


def _make_comet_id(designation: str, packed: str) -> str:
    """Identifiant URL-safe stable pour les routes `/api/catalog/{target_id}/...`."""
    raw = designation.strip() or packed.strip()
    # Ex. "C/2023 A3" -> "COMET_C2023_A3", "12P" -> "COMET_12P"
    cleaned = re.sub(r"[/\s]+", "_", raw.upper())
    cleaned = re.sub(r"[^A-Z0-9_-]", "", cleaned).strip("_")
    cleaned = re.sub(r"_+", "_", cleaned)
    if not cleaned:
        cleaned = "UNKNOWN"
    return f"COMET_{cleaned[:42]}"


def _extract_designation(name: str, packed: str) -> str:
    """Extrait la désignation courte (ex. `12P`, `C/2023 A3`) depuis le champ nom MPC."""
    name = name.strip()
    if name:
        # Ex. "12P/Pons-Brooks" -> "12P" ; "C/2023 A3 (Tsuchinshan-ATLAS)" -> "C/2023 A3"
        m_num = re.match(r"^(\d+[PDXI])(?:/|\s|$)", name)
        if m_num:
            return m_num.group(1)
        m_des = re.match(r"^([CPDXI]/\d{4}\s+[A-Z0-9]+)", name)
        if m_des:
            return m_des.group(1)
        return name.split("(")[0].strip()[:32]
    return packed.strip()


def parse_mpc_soft00cmt(text: str, updated_at: str = "") -> list[CometElements]:
    """Parse le format MPC `Soft00Cmt.txt` (1 ligne par comète, colonnes fixes)."""
    comets: list[CometElements] = []
    seen_ids: set[str] = set()

    for raw_line in text.splitlines():
        line = raw_line.rstrip("\r\n")
        if len(line) < 79 or line.lstrip().startswith("#"):
            continue
        try:
            packed = line[0:12].strip()
            year = int(line[14:18].strip())
            month = int(line[19:21].strip())
            day = float(line[22:29].strip())
            q_au = float(line[30:39].strip())
            ecc = float(line[41:49].strip())
            arg_peri = float(line[51:59].strip())
            asc_node = float(line[61:69].strip())
            inc = float(line[71:79].strip())
        except ValueError:
            continue

        if q_au <= 0.0 or ecc < 0.0 or not (1 <= month <= 12) or not (0.0 < day < 33.0):
            continue

        abs_mag = 10.0
        slope = 4.0
        if len(line) >= 95 and line[91:95].strip():
            with contextlib.suppress(ValueError):
                abs_mag = float(line[91:95].strip())
        if len(line) >= 100 and line[96:100].strip():
            with contextlib.suppress(ValueError):
                slope = float(line[96:100].strip())

        name = line[102:158].strip() if len(line) > 102 else ""
        if not name:
            name = packed or f"Comet-{year}-{month:02d}"
        designation = _extract_designation(name, packed)
        base_id = _make_comet_id(designation, packed)
        comet_id = base_id
        suffix = 2
        while comet_id in seen_ids:
            comet_id = f"{base_id}_{suffix}"
            suffix += 1
        seen_ids.add(comet_id)

        comets.append(
            CometElements(
                id=comet_id,
                designation=designation,
                name=name,
                perihelion_year=year,
                perihelion_month=month,
                perihelion_day=day,
                q_au=q_au,
                eccentricity=ecc,
                arg_perihelion_deg=arg_peri,
                asc_node_deg=asc_node,
                inclination_deg=inc,
                abs_mag=abs_mag,
                slope_param=slope,
                updated_at=updated_at,
            )
        )
    return comets


def _perihelion_jd_tt(comet: CometElements) -> float:
    base = datetime(comet.perihelion_year, comet.perihelion_month, 1, tzinfo=UTC) + timedelta(
        days=comet.perihelion_day - 1.0
    )
    return float(Time(base, scale="tt").jd)


def _orbital_plane_xy(q: float, e: float, dt_days: float) -> tuple[float, float]:
    """Coordonnées (x, y) en UA dans le plan orbital (périhélie selon +x)."""
    if abs(1.0 - e) <= 1e-5:
        # Orbite parabolique : équation de Barker (analytique, sans annulation numérique)
        w = (3.0 * K_GAUSS / math.sqrt(2.0)) * dt_days / (q * math.sqrt(q))
        sign = 1.0 if w >= 0.0 else -1.0
        aw = abs(w)
        y_val = (aw + math.hypot(aw, 1.0)) ** (1.0 / 3.0)
        d = sign * (y_val - 1.0 / y_val)
        return q * (1.0 - d * d), 2.0 * q * d

    if e < 1.0:
        # Orbite elliptique : équation de Kepler E - e sin(E) = M
        a = q / (1.0 - e)
        n = K_GAUSS / (a * math.sqrt(a))
        m_anom = (n * dt_days) % (2.0 * math.pi)
        if m_anom > math.pi:
            m_anom -= 2.0 * math.pi
        if e > 0.8:
            ecc_anom = math.pi if m_anom >= 0.0 else -math.pi
        else:
            ecc_anom = m_anom + e * math.sin(m_anom)
        for _ in range(50):
            f = ecc_anom - e * math.sin(ecc_anom) - m_anom
            df = 1.0 - e * math.cos(ecc_anom)
            step = f / df
            ecc_anom -= step
            if abs(step) < 1e-12:
                break
        x_orb = a * (math.cos(ecc_anom) - e)
        y_orb = a * math.sqrt(max(0.0, 1.0 - e * e)) * math.sin(ecc_anom)
        return x_orb, y_orb

    # Orbite hyperbolique : e sinh(H) - H = M_h
    a = q / (e - 1.0)
    m_h = K_GAUSS * dt_days / (a * math.sqrt(a))
    h_anom = math.asinh(m_h / e)
    for _ in range(50):
        f = e * math.sinh(h_anom) - h_anom - m_h
        df = e * math.cosh(h_anom) - 1.0
        step = f / df
        h_anom -= step
        if abs(step) < 1e-12:
            break
    x_orb = a * (e - math.cosh(h_anom))
    y_orb = a * math.sqrt(e * e - 1.0) * math.sinh(h_anom)
    return x_orb, y_orb


def _heliocentric_eq_j2000(comet: CometElements, jd_tt: float) -> tuple[float, float, float]:
    dt = jd_tt - _perihelion_jd_tt(comet)
    x_orb, y_orb = _orbital_plane_xy(comet.q_au, comet.eccentricity, dt)

    w = math.radians(comet.arg_perihelion_deg)
    o = math.radians(comet.asc_node_deg)
    inc = math.radians(comet.inclination_deg)
    cw, sw = math.cos(w), math.sin(w)
    co, so = math.cos(o), math.sin(o)
    ci, si = math.cos(inc), math.sin(inc)

    px = cw * co - sw * so * ci
    py = cw * so + sw * co * ci
    pz = sw * si
    qx = -sw * co - cw * so * ci
    qy = -sw * so + cw * co * ci
    qz = cw * si

    xe = px * x_orb + qx * y_orb
    ye = py * x_orb + qy * y_orb
    ze = pz * x_orb + qz * y_orb

    ce, se = math.cos(EPS_J2000_RAD), math.sin(EPS_J2000_RAD)
    return xe, ye * ce - ze * se, ye * se + ze * ce


def _earth_heliocentric_eq_j2000(when_utc: datetime) -> tuple[float, float, float]:
    t = Time(when_utc.astimezone(UTC))
    with solar_system_ephemeris.set("builtin"):
        earth = get_body_barycentric("earth", t) - get_body_barycentric("sun", t)
    return (
        float(earth.x.to_value(u.au)),
        float(earth.y.to_value(u.au)),
        float(earth.z.to_value(u.au)),
    )


def _ra_dec_from_vec(dx: float, dy: float, dz: float) -> tuple[float, float, float]:
    delta = math.sqrt(dx * dx + dy * dy + dz * dz)
    if delta <= 0.0:
        return 0.0, 0.0, 1e-6
    ra_deg = math.degrees(math.atan2(dy, dx)) % 360.0
    dec_deg = math.degrees(math.asin(max(-1.0, min(1.0, dz / delta))))
    return ra_deg, dec_deg, delta


def _angular_sep_arcsec(ra1: float, dec1: float, ra2: float, dec2: float) -> float:
    p1, p2 = math.radians(dec1), math.radians(dec2)
    h = (
        math.sin((p2 - p1) / 2.0) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(ra2 - ra1) / 2.0) ** 2
    )
    return math.degrees(2.0 * math.asin(min(1.0, math.sqrt(h)))) * 3600.0


def compute_comet_ephemeris(
    comet: CometElements,
    when_utc: datetime,
    earth_xyz: tuple[float, float, float] | None = None,
    include_motion: bool = True,
) -> CometEphemeris:
    """Calcule la position J2000, distances, élongation, magnitude et vitesse apparente."""
    t_utc = when_utc.astimezone(UTC)
    jd_tt = float(Time(t_utc).tt.jd)
    xe, ye, ze = earth_xyz if earth_xyz is not None else _earth_heliocentric_eq_j2000(t_utc)

    # 1 passe + correction temps-lumière
    xc, yc, zc = _heliocentric_eq_j2000(comet, jd_tt)
    delta0 = math.sqrt((xc - xe) ** 2 + (yc - ye) ** 2 + (zc - ze) ** 2)
    xc, yc, zc = _heliocentric_eq_j2000(comet, jd_tt - delta0 / C_AU_PER_DAY)

    dx, dy, dz = xc - xe, yc - ye, zc - ze
    ra_deg, dec_deg, delta = _ra_dec_from_vec(dx, dy, dz)
    r_au = math.sqrt(xc * xc + yc * yc + zc * zc)

    r_earth = math.sqrt(xe * xe + ye * ye + ze * ze)
    cos_el = (dx * (-xe) + dy * (-ye) + dz * (-ze)) / max(1e-9, delta * r_earth)
    elong_deg = math.degrees(math.acos(max(-1.0, min(1.0, cos_el))))

    mag = (
        comet.abs_mag
        + 5.0 * math.log10(max(1e-4, delta))
        + (2.5 * comet.slope_param * math.log10(max(1e-4, r_au)))
    )

    motion = 0.0
    if include_motion:
        dt_h = timedelta(minutes=30)
        t_plus = t_utc + dt_h
        xe2, ye2, ze2 = _earth_heliocentric_eq_j2000(t_plus)
        xc2, yc2, zc2 = _heliocentric_eq_j2000(
            comet, float(Time(t_plus).tt.jd) - delta / C_AU_PER_DAY
        )
        ra2, dec2, _ = _ra_dec_from_vec(xc2 - xe2, yc2 - ye2, zc2 - ze2)
        motion = round(_angular_sep_arcsec(ra_deg, dec_deg, ra2, dec2) / 30.0, 2)

    return CometEphemeris(
        ra_deg=round(ra_deg, 5),
        dec_deg=round(dec_deg, 5),
        r_au=round(r_au, 3),
        delta_au=round(delta, 3),
        elongation_deg=round(elong_deg, 1),
        magnitude=round(mag, 1),
        motion_arcsec_min=motion,
    )


def comet_to_target(
    comet: CometElements,
    eph: CometEphemeris,
    night_date: date,
) -> Target:
    """Convertit une comète + son éphéméride de la nuit en `Target` planifiable."""
    diff = (
        Difficulty.EASY
        if eph.magnitude <= 8.5
        else Difficulty.MEDIUM
        if eph.magnitude <= 11.5
        else Difficulty.HARD
    )
    motion_txt = f', déplacement {eph.motion_arcsec_min:.1f}"/min' if eph.motion_arcsec_min else ""
    desc = (
        f"Comète {comet.name} (nuit du {night_date.isoformat()}) — "
        f"mag. estimée {eph.magnitude:.1f}, r = {eph.r_au:.2f} UA, "
        f"Δ = {eph.delta_au:.2f} UA, élongation solaire {eph.elongation_deg:.0f}°{motion_txt}."
    )
    return Target(
        id=comet.id,
        catalog_ids=[comet.designation, comet.name],
        common_name_fr=comet.name,
        constellation="",
        ra_deg=eph.ra_deg,
        dec_deg=eph.dec_deg,
        major_axis_arcmin=15.0,
        minor_axis_arcmin=15.0,
        magnitude=eph.magnitude,
        object_type=ObjectType.COMET,
        description_fr=desc,
        difficulty=diff,
    )
