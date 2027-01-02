"""Tests unitaires de l'analyse d'en-têtes FITS pour le journal d'observations."""

from __future__ import annotations

from datetime import date

from astropy.io import fits

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.models import FilterCode, Rig, RigCategory, SensorType
from astroplan.services.fits_import import FitsHeaderInput, parse_fits_headers


def _make_header(**cards: object) -> str:
    hdr = fits.Header()
    hdr["SIMPLE"] = True
    hdr["BITPIX"] = 16
    hdr["NAXIS"] = 2
    for key, val in cards.items():
        hdr[key] = val
    return str(hdr.tostring())


def _sample_rigs() -> list[Rig]:
    return [
        Rig(
            id="s50",
            name="ZWO Seestar S50",
            category=RigCategory.SMART_TELESCOPE,
            focal_length_mm=250.0,
            aperture_mm=50.0,
            camera_name="IMX462",
            sensor_width_mm=5.57,
            sensor_height_mm=3.13,
            pixel_size_um=2.9,
            sensor_type=SensorType.OSC,
        ),
        Rig(
            id="redcat",
            name="RedCat 51 + ASI533MC",
            focal_length_mm=250.0,
            aperture_mm=51.0,
            camera_name="ZWO ASI533MC Pro",
            sensor_width_mm=11.31,
            sensor_height_mm=11.31,
            pixel_size_um=3.76,
            sensor_type=SensorType.OSC,
        ),
    ]


def test_parse_fits_groups_lights_across_midnight_and_ignores_calibration() -> None:
    catalog = get_default_catalog()
    rigs = _sample_rigs()
    files = [
        FitsHeaderInput(
            filename="Light_M31_180.0s_Bin1_0001.fit",
            header_text=_make_header(
                IMAGETYP="LIGHT",
                OBJECT="M 31",
                EXPTIME=180.0,
                FILTER="UV/IR Cut",
                INSTRUME="ZWO ASI533MC Pro",
                **{"DATE-OBS": "2026-12-15T23:45:00"},
            ),
        ),
        # Après minuit : même nuit astronomique du 2026-12-15
        FitsHeaderInput(
            filename="Light_M31_180.0s_Bin1_0002.fit",
            header_text=_make_header(
                IMAGETYP="LIGHT",
                OBJECT="M31",
                EXPTIME=180.0,
                FILTER="IRCUT",
                INSTRUME="ZWO ASI533MC Pro",
                **{"DATE-OBS": "2026-12-16T00:15:00"},
            ),
        ),
        FitsHeaderInput(
            filename="Dark_180.0s_0001.fit",
            header_text=_make_header(
                IMAGETYP="DARK",
                EXPTIME=180.0,
                **{"DATE-OBS": "2026-12-16T02:00:00"},
            ),
        ),
        FitsHeaderInput(
            filename="notes.txt",
            header_text="ceci n'est pas un fichier FITS",
        ),
    ]

    res = parse_fits_headers(files, catalog, rigs)
    assert res.total_files == 4
    assert res.parsed_light_files == 2
    assert res.ignored_calibration == 1
    assert res.ignored_invalid == 1
    assert len(res.sessions) == 1

    session = res.sessions[0]
    assert session.target_id == "M31"
    assert session.known_in_catalog is True
    assert session.session_date == date(2026, 12, 15)
    assert session.filter_used == FilterCode.UV_IR_CUT
    assert session.exposure_count == 2
    assert session.sub_exposure_sec == 180.0
    assert session.total_minutes == 6.0
    assert session.rig_id == "redcat"
    assert session.is_stacked is False


def test_parse_fits_handles_seestar_stacked_master_and_dual_band_filter() -> None:
    catalog = get_default_catalog()
    rigs = _sample_rigs()
    files = [
        FitsHeaderInput(
            filename="Stacked_142_NGC 7000_10.0s_LP_20261215-221000.fit",
            header_text=_make_header(
                IMAGETYP="LIGHT",
                OBJECT="NGC 7000",
                EXPTIME=10.0,
                TOTALEXP=1420.0,
                STACKCNT=142,
                FILTER="LP",
                TELESCOP="Seestar S50",
                **{"DATE-OBS": "2026-12-15T22:10:00"},
            ),
        )
    ]

    res = parse_fits_headers(files, catalog, rigs)
    assert len(res.sessions) == 1
    s = res.sessions[0]
    assert s.target_id == "NGC7000"
    assert s.known_in_catalog is True
    assert s.filter_used == FilterCode.DUAL_HA_OIII
    assert s.exposure_count == 142
    assert s.sub_exposure_sec == 10.0
    assert s.total_minutes == 23.7
    assert s.rig_id == "s50"
    assert s.is_stacked is True


def test_parse_fits_distinguishes_filters_and_fallback_filename_target() -> None:
    catalog = get_default_catalog()
    files = [
        FitsHeaderInput(
            filename="Light_IC434_300s_L-eXtreme_20261210.fits",
            header_text=_make_header(
                EXPTIME=300.0,
                FILTER="Optolong L-eXtreme",
                **{"DATE-OBS": "2026-12-10T21:00:00"},
            ),
        ),
        FitsHeaderInput(
            filename="Light_IC434_300s_SII_20261210.fits",
            header_text=_make_header(
                OBJECT="IC 434",
                EXPTIME=300.0,
                FILTER="SII",
                **{"DATE-OBS": "2026-12-10T22:00:00"},
            ),
        ),
    ]

    res = parse_fits_headers(files, catalog, [])
    assert len(res.sessions) == 2
    by_filter = {s.filter_used: s for s in res.sessions}
    assert by_filter[FilterCode.DUAL_HA_OIII].target_id == "IC434"
    assert by_filter[FilterCode.SII].target_id == "IC434"
