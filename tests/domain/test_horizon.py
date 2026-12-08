"""Tests unitaires pour le profil d'horizon et le format .hrz."""

from __future__ import annotations

from io import BytesIO

import numpy as np
import pytest
from openpyxl import Workbook

from astroplan.domain.horizon import (
    effective_min_altitude,
    horizon_altitude_array,
    horizon_altitude_at,
    parse_horizon_csv,
    parse_horizon_file,
    parse_horizon_table,
    parse_hrz,
    serialize_hrz,
)
from astroplan.domain.models import HorizonPoint, Site


def test_horizon_empty_returns_zero() -> None:
    assert horizon_altitude_at([], 123.0) == 0.0


def test_horizon_circular_interpolation_wrap_around() -> None:
    pts = [
        HorizonPoint(azimuth_deg=10.0, altitude_deg=20.0),
        HorizonPoint(azimuth_deg=180.0, altitude_deg=40.0),
        HorizonPoint(azimuth_deg=350.0, altitude_deg=10.0),
    ]
    # Exactement entre 350° (alt 10°) et 10° (alt 20°), donc à 0° -> 15°
    assert horizon_altitude_at(pts, 0.0) == pytest.approx(15.0)
    assert horizon_altitude_at(pts, 360.0) == pytest.approx(15.0)
    assert horizon_altitude_at(pts, 355.0) == pytest.approx(12.5)
    assert horizon_altitude_at(pts, 5.0) == pytest.approx(17.5)
    assert horizon_altitude_at(pts, 95.0) == pytest.approx(30.0)


def test_horizon_vectorized_matches_scalar() -> None:
    pts = [
        HorizonPoint(azimuth_deg=0.0, altitude_deg=15.0),
        HorizonPoint(azimuth_deg=90.0, altitude_deg=30.0),
        HorizonPoint(azimuth_deg=200.0, altitude_deg=10.0),
        HorizonPoint(azimuth_deg=310.0, altitude_deg=45.0),
    ]
    azs = np.linspace(0.0, 359.0, 72)
    vec = horizon_altitude_array(pts, azs)
    for az, val in zip(azs, vec, strict=True):
        assert val == pytest.approx(horizon_altitude_at(pts, float(az)), abs=1e-6)


def test_effective_min_altitude_respects_floor() -> None:
    site = Site(
        name="Jardin",
        latitude_deg=45.0,
        longitude_deg=4.0,
        min_useful_altitude_deg=25.0,
        horizon_points=[
            HorizonPoint(azimuth_deg=0.0, altitude_deg=10.0),
            HorizonPoint(azimuth_deg=180.0, altitude_deg=42.0),
        ],
    )
    assert effective_min_altitude(site, 0.0) == pytest.approx(25.0)
    assert effective_min_altitude(site, 180.0) == pytest.approx(42.0)


def test_parse_and_serialize_hrz_roundtrip() -> None:
    raw = """
    # Mon jardin (format Stellarium / N.I.N.A.)
    0   15.0
    90  22.5 # haie Est
    180, 12.0
    270\t35.0
    360 15.0
    """
    pts = parse_hrz(raw)
    assert len(pts) == 4
    assert [p.azimuth_deg for p in pts] == [0.0, 90.0, 180.0, 270.0]
    assert pts[1].altitude_deg == pytest.approx(22.5)

    exported = serialize_hrz(pts, header="Site Jardin")
    reparsed = parse_hrz(exported)
    assert reparsed == pts


def test_parse_hrz_invalid_lines_raise() -> None:
    with pytest.raises(ValueError):
        parse_hrz("# uniquement des commentaires\n")
    with pytest.raises(ValueError):
        parse_hrz("400 10\n")
    with pytest.raises(ValueError):
        parse_hrz("abc 10\n")
    with pytest.raises(ValueError, match=r"\[-10, 90\]"):
        parse_hrz("90 -15\n")


def test_parse_horizon_table_rows_layout_with_labels_and_blanks() -> None:
    # Disposition du relevé « horizon_Ubik.xlsx » : une ligne par série, cellules vides autour.
    rows = [
        [None, None, None, None],
        [None, "Azimut", 0, 90, 180, 270],
        [None, "Hauteur", 20, 29, 36, 40],
        [None, None],
    ]
    pts = parse_horizon_table(rows)
    assert [(p.azimuth_deg, p.altitude_deg) for p in pts] == [
        (0.0, 20.0),
        (90.0, 29.0),
        (180.0, 36.0),
        (270.0, 40.0),
    ]


def test_parse_horizon_table_rows_layout_altitude_first_is_swapped() -> None:
    rows = [["Hauteur", 20, 29, 36], ["Azimut", 0, 120, 240]]
    pts = parse_horizon_table(rows)
    assert [(p.azimuth_deg, p.altitude_deg) for p in pts] == [
        (0.0, 20.0),
        (120.0, 29.0),
        (240.0, 36.0),
    ]


def test_parse_horizon_table_columns_layout_with_header() -> None:
    rows = [["Azimut", "Hauteur"], [0, 15], [90, 22.5], [180, 12], [None, None]]
    pts = parse_horizon_table(rows)
    assert [(p.azimuth_deg, p.altitude_deg) for p in pts] == [
        (0.0, 15.0),
        (90.0, 22.5),
        (180.0, 12.0),
    ]


def test_parse_horizon_table_columns_layout_altitude_header_first_is_swapped() -> None:
    rows = [["Élévation", "Azimut"], [15, 0], [22, 90]]
    pts = parse_horizon_table(rows)
    assert [(p.azimuth_deg, p.altitude_deg) for p in pts] == [(0.0, 15.0), (90.0, 22.0)]


def test_parse_horizon_table_rows_of_unequal_length_raise() -> None:
    with pytest.raises(ValueError, match="même nombre"):
        parse_horizon_table([["Azimut", 0, 90, 180], ["Hauteur", 20, 29]])


def test_parse_horizon_table_out_of_bounds_raise() -> None:
    with pytest.raises(ValueError, match=r"\[0, 360\]"):
        parse_horizon_table([[0, 10], [400, 10]])
    with pytest.raises(ValueError):
        parse_horizon_table([["Azimut", "Hauteur"]])


def test_parse_horizon_csv_french_semicolon_and_decimal_comma() -> None:
    text = "Azimut;Hauteur\n0;12,5\n90;20\n\n180;7,25\n"
    pts = parse_horizon_csv(text)
    assert [(p.azimuth_deg, p.altitude_deg) for p in pts] == [
        (0.0, 12.5),
        (90.0, 20.0),
        (180.0, 7.25),
    ]


def test_parse_horizon_csv_rows_layout_comma_separated() -> None:
    text = "Azimut,0,90,180\nHauteur,20,29,36\n"
    pts = parse_horizon_csv(text)
    assert [p.altitude_deg for p in pts] == [20.0, 29.0, 36.0]


def test_parse_horizon_file_dispatches_on_extension() -> None:
    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.append([])
    ws.append([None, "Azimut", 0, 6, 14])
    ws.append([None, "Hauteur", 20, 29, 36])
    buf = BytesIO()
    wb.save(buf)

    xlsx = parse_horizon_file("horizon_Ubik.xlsx", buf.getvalue())
    assert [(p.azimuth_deg, p.altitude_deg) for p in xlsx] == [
        (0.0, 20.0),
        (6.0, 29.0),
        (14.0, 36.0),
    ]
    assert len(parse_horizon_file("h.CSV", b"0;10\n180;20\n")) == 2
    assert len(parse_horizon_file("h.hrz", b"0 10\n180 20\n")) == 2
    with pytest.raises(ValueError, match="non pris en charge"):
        parse_horizon_file("h.xls", b"")
    with pytest.raises(ValueError, match="illisible"):
        parse_horizon_file("h.xlsx", b"pas un classeur")
