"""Gestion du profil d'horizon : interpolation circulaire, import .hrz/.csv/.xlsx, export .hrz."""

from __future__ import annotations

import csv
from collections.abc import Sequence
from io import BytesIO
from pathlib import PurePath

import numpy as np
from numpy.typing import NDArray

from astroplan.domain.models import HorizonPoint, Site


def normalize_horizon(points: Sequence[HorizonPoint]) -> list[HorizonPoint]:
    """Trie les points par azimut croissant et déduplique les azimuts identiques."""
    by_az: dict[float, float] = {}
    for pt in points:
        az = round(pt.azimuth_deg % 360.0, 4)
        if az >= 360.0:
            az = 0.0
        by_az[az] = max(0.0, min(90.0, pt.altitude_deg))
    return [HorizonPoint(azimuth_deg=az, altitude_deg=alt) for az, alt in sorted(by_az.items())]


def horizon_altitude_at(points: Sequence[HorizonPoint], azimuth_deg: float) -> float:
    """Interpole linéairement la hauteur d'horizon pour un azimut donné (bouclage 360°)."""
    ordered = normalize_horizon(points)
    if not ordered:
        return 0.0
    if len(ordered) == 1:
        return ordered[0].altitude_deg

    az = azimuth_deg % 360.0
    azs = [p.azimuth_deg for p in ordered]
    alts = [p.altitude_deg for p in ordered]

    # Extension circulaire avant le premier point et après le dernier point
    ext_azs = [azs[-1] - 360.0, *azs, azs[0] + 360.0]
    ext_alts = [alts[-1], *alts, alts[0]]

    return float(np.interp(az, ext_azs, ext_alts))


def horizon_altitude_array(
    points: Sequence[HorizonPoint], azimuths_deg: NDArray[np.float64]
) -> NDArray[np.float64]:
    """Version vectorisée de l'interpolation circulaire d'horizon."""
    ordered = normalize_horizon(points)
    if not ordered:
        return np.zeros_like(azimuths_deg, dtype=np.float64)
    if len(ordered) == 1:
        return np.full_like(azimuths_deg, ordered[0].altitude_deg, dtype=np.float64)

    azs = np.array([p.azimuth_deg for p in ordered], dtype=np.float64)
    alts = np.array([p.altitude_deg for p in ordered], dtype=np.float64)

    ext_azs = np.concatenate(([azs[-1] - 360.0], azs, [azs[0] + 360.0]))
    ext_alts = np.concatenate(([alts[-1]], alts, [alts[0]]))
    wrapped = np.mod(azimuths_deg, 360.0)
    return np.interp(wrapped, ext_azs, ext_alts).astype(np.float64)


def effective_min_altitude(site: Site, azimuth_deg: float) -> float:
    """Retourne le seuil d'altitude effectif : max(obstacle horizon, altitude minimale utile)."""
    return max(horizon_altitude_at(site.horizon_points, azimuth_deg), site.min_useful_altitude_deg)


def parse_hrz(text: str) -> list[HorizonPoint]:
    """Parse un fichier .hrz standard (Stellarium / N.I.N.A. / KStars).

    Format : deux colonnes numériques `azimuth altitude` par ligne, séparées par espaces,
    tabulations ou virgules ; les lignes vides et commentaires `#` sont ignorés.
    """
    points: list[HorizonPoint] = []
    for line_no, raw_line in enumerate(text.splitlines(), start=1):
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        cleaned = line.replace(",", " ").replace(";", " ")
        parts = cleaned.split()
        if len(parts) < 2:
            raise ValueError(f"Ligne {line_no} invalide dans le fichier .hrz : {raw_line!r}")
        try:
            az = float(parts[0])
            alt = float(parts[1])
        except ValueError as exc:
            raise ValueError(
                f"Ligne {line_no} non numérique dans le fichier .hrz : {raw_line!r}"
            ) from exc
        points.append(_checked_point(az, alt, f"Ligne {line_no}"))

    if not points:
        raise ValueError("Le fichier .hrz ne contient aucun point d'horizon valide.")
    return normalize_horizon(points)


def _checked_point(az: float, alt: float, where: str) -> HorizonPoint:
    """Valide les bornes d'un point (azimut 0–360, hauteur −10–90) ; négatif ramené à 0."""
    if not (0.0 <= az <= 360.0):
        raise ValueError(f"{where} : azimut hors bornes [0, 360] ({az})")
    if not (-10.0 <= alt <= 90.0):
        raise ValueError(f"{where} : altitude hors bornes [-10, 90] ({alt})")
    norm_az = 0.0 if abs(az - 360.0) < 1e-9 else az
    return HorizonPoint(azimuth_deg=norm_az, altitude_deg=max(0.0, alt))


def _cell_number(value: object) -> float | None:
    """Valeur numérique d'une cellule de tableur (virgule décimale acceptée), sinon None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.strip().replace(",", "."))
        except ValueError:
            return None
    return None


def _is_altitude_label(label: str) -> bool:
    low = label.strip().lower()
    return any(word in low for word in ("haut", "alt", "élév", "elev"))


def parse_horizon_table(rows: Sequence[Sequence[object]]) -> list[HorizonPoint]:
    """Extrait un profil d'horizon d'un tableau (lignes de cellules d'un CSV ou d'un classeur).

    Deux dispositions sont reconnues, cellules et lignes vides ignorées :
    - en lignes : une ligne d'azimuts et une ligne de hauteurs, libellés facultatifs en tête ;
    - en colonnes : une ligne par point (azimut, hauteur), en-tête facultatif.
    Un libellé « hauteur / altitude / élévation » placé en premier inverse l'ordre.
    """
    labels: list[str] = []  # textes de la dernière ligne sans nombre (en-tête de colonnes)
    numeric: list[tuple[str, list[float]]] = []  # (libellé de la ligne, nombres)
    for row in rows:
        texts = [c for c in row if isinstance(c, str) and c.strip() and _cell_number(c) is None]
        numbers = [n for n in (_cell_number(c) for c in row) if n is not None]
        if numbers:
            numeric.append((texts[0] if texts else "", numbers))
        elif texts and not numeric:
            labels = texts

    pairs: list[tuple[float, float]]
    if len(numeric) == 2 and max(len(numeric[0][1]), len(numeric[1][1])) >= 3:
        (first_label, first), (_, second) = numeric
        if len(first) != len(second):
            raise ValueError(
                "Les lignes d'azimuts et de hauteurs n'ont pas le même nombre de valeurs "
                f"({len(first)} et {len(second)})."
            )
        swap = _is_altitude_label(first_label)
        pairs = list(zip(first, second, strict=True))
    else:
        if any(len(numbers) < 2 for _, numbers in numeric):
            raise ValueError("Chaque ligne doit contenir un azimut et une hauteur.")
        swap = bool(labels) and _is_altitude_label(labels[0])
        pairs = [(numbers[0], numbers[1]) for _, numbers in numeric]

    if swap:
        pairs = [(b, a) for a, b in pairs]
    points = [_checked_point(az, alt, f"Point {i}") for i, (az, alt) in enumerate(pairs, start=1)]
    if not points:
        raise ValueError("Le fichier ne contient aucun point d'horizon valide.")
    return normalize_horizon(points)


def parse_horizon_csv(text: str) -> list[HorizonPoint]:
    """Parse un CSV d'horizon (séparateur `;`, tabulation ou `,` ; lignes `#` ignorées)."""
    lines = [line for line in text.splitlines() if not line.lstrip().startswith("#")]
    sample = "\n".join(lines)
    delimiter = ";" if ";" in sample else "\t" if "\t" in sample else ","
    return parse_horizon_table(list(csv.reader(lines, delimiter=delimiter)))


def parse_horizon_xlsx(data: bytes) -> list[HorizonPoint]:
    """Parse la feuille active d'un classeur .xlsx (valeurs calculées des formules)."""
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:  # zip invalide, XML corrompu… : fichier fourni par l'utilisateur
        raise ValueError("Classeur .xlsx illisible.") from exc
    try:
        sheet = workbook.active
        if sheet is None:
            raise ValueError("Le classeur .xlsx ne contient aucune feuille.")
        return parse_horizon_table(list(sheet.iter_rows(values_only=True)))
    finally:
        workbook.close()


def _decode_text(data: bytes) -> str:
    """Texte UTF-8 (BOM toléré), sinon Windows-1252 (CSV enregistrés par Excel)."""
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def parse_horizon_file(filename: str, data: bytes) -> list[HorizonPoint]:
    """Parse un fichier d'horizon selon son extension : .hrz/.txt, .csv ou .xlsx."""
    ext = PurePath(filename).suffix.lower()
    if ext in (".hrz", ".txt"):
        return parse_hrz(_decode_text(data))
    if ext == ".csv":
        return parse_horizon_csv(_decode_text(data))
    if ext == ".xlsx":
        return parse_horizon_xlsx(data)
    raise ValueError(
        f"Format {ext or 'sans extension'} non pris en charge : utilise .hrz, .txt, .csv ou .xlsx."
    )


def serialize_hrz(points: Sequence[HorizonPoint], header: str | None = None) -> str:
    """Sérialise un profil d'horizon au format .hrz (compatible Stellarium / N.I.N.A.)."""
    ordered = normalize_horizon(points)
    lines: list[str] = []
    if header:
        for line in header.splitlines():
            lines.append(f"# {line}")
    else:
        lines.append("# Horizon profile exported by AstroPlan (Azimuth_deg Altitude_deg)")
    for pt in ordered:
        lines.append(f"{pt.azimuth_deg:.1f} {pt.altitude_deg:.1f}")
    return "\n".join(lines) + "\n"
