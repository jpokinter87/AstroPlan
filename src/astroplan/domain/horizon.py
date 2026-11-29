"""Gestion du profil d'horizon : interpolation circulaire et import/export .hrz."""

from __future__ import annotations

from collections.abc import Sequence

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

        if not (0.0 <= az <= 360.0):
            raise ValueError(f"Ligne {line_no} : azimut hors bornes [0, 360] ({az})")
        if not (-10.0 <= alt <= 90.0):
            raise ValueError(f"Ligne {line_no} : altitude hors bornes [-10, 90] ({alt})")

        norm_az = 0.0 if abs(az - 360.0) < 1e-9 else az
        clamped_alt = max(0.0, alt)
        points.append(HorizonPoint(azimuth_deg=norm_az, altitude_deg=clamped_alt))

    if not points:
        raise ValueError("Le fichier .hrz ne contient aucun point d'horizon valide.")
    return normalize_horizon(points)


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
