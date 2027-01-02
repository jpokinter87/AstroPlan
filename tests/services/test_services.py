"""Tests unitaires pour les services DSS (cache/offline), météo Open-Meteo et exports."""

from __future__ import annotations

import csv
import io
import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import httpx
import pytest
import respx
from PIL import Image

from astroplan.catalog.repository import get_default_catalog
from astroplan.domain.astronomy import compute_night_bounds
from astroplan.domain.models import (
    FilterCode,
    NightBounds,
    ObjectType,
    Rig,
    SensorType,
    Site,
    Target,
    TwilightMode,
)
from astroplan.domain.planner import PlanRequest, PlanResponse, plan_night
from astroplan.services.exporter import (
    export_session_csv,
    export_session_json,
    export_session_pdf,
    format_dec_dms,
    format_ra_hms,
)
from astroplan.services.sky_preview import HIPS2FITS_URL, SkyPreviewService
from astroplan.services.weather import (
    AIR_QUALITY_URL,
    MODELS_PARAM,
    OPEN_METEO_URL,
    WeatherHour,
    WeatherService,
    find_clear_window,
    summarize_models,
)


def _png(color: tuple[int, int, int, int], size: int = 8) -> bytes:
    """PNG RGBA uni, tel que renvoyé par hips2fits (alpha 0 = hors couverture)."""
    buf = io.BytesIO()
    Image.new("RGBA", (size, size), color).save(buf, format="PNG")
    return buf.getvalue()


def _png_response(color: tuple[int, int, int, int]) -> httpx.Response:
    return httpx.Response(200, content=_png(color), headers={"content-type": "image/png"})


@pytest.mark.asyncio
async def test_sky_preview_cache_and_offline_fallback(tmp_path: Path) -> None:
    svc = SkyPreviewService(cache_dir=tmp_path / "sky")

    with respx.mock:
        route = respx.get(HIPS2FITS_URL).mock(return_value=_png_response((40, 60, 80, 255)))
        first = await svc.fetch_cutout(10.6847, 41.2687, 3.0, 512)
        assert first.image_bytes is not None
        assert first.image_bytes.startswith(b"\xff\xd8")  # JPEG
        assert first.from_cache is False
        assert first.offline_fallback is False
        assert route.call_count == 1
        assert "format=png" in str(route.calls[0].request.url)

        # Deuxième appel : doit venir du cache disque sans requête réseau
        second = await svc.fetch_cutout(10.6847, 41.2687, 3.0, 512)
        assert second.image_bytes == first.image_bytes
        assert second.from_cache is True
        assert route.call_count == 1

    # Hors-ligne sur une autre coordonnée : repli propre sans exception
    with respx.mock:
        respx.get(HIPS2FITS_URL).mock(side_effect=httpx.ConnectError("offline"))
        offline = await svc.fetch_cutout(83.82, -5.39, 2.0, 512)
        assert offline.image_bytes is None
        assert offline.offline_fallback is True


@pytest.mark.asyncio
async def test_sky_preview_out_of_coverage_is_black_not_white(tmp_path: Path) -> None:
    """Zone hors relevé (ex. Legacy DR10 sur le plan galactique) : pixels transparents
    rendus en noir, jamais en blanc ; champ entièrement vide = pas d'image."""
    svc = SkyPreviewService(cache_dir=tmp_path / "sky")

    # Couverture partielle : la partie transparente devient noire
    partial = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    partial.paste((200, 200, 200, 255), (0, 0, 4, 8))
    buf = io.BytesIO()
    partial.save(buf, format="PNG")
    with respx.mock:
        respx.get(HIPS2FITS_URL).mock(
            return_value=httpx.Response(
                200, content=buf.getvalue(), headers={"content-type": "image/png"}
            )
        )
        res = await svc.fetch_cutout(339.27, 34.42, 0.5, 512, survey="legacy")
    assert res.image_bytes is not None
    out = Image.open(io.BytesIO(res.image_bytes)).convert("RGB")
    assert max(out.getpixel((7, 4))) < 20  # zone vide : noire
    assert min(out.getpixel((0, 4))) > 150  # zone couverte : conservée

    # Aucune couverture : aucune image (le front propose DSS2), rien en cache
    with respx.mock:
        route = respx.get(HIPS2FITS_URL).mock(return_value=_png_response((0, 0, 0, 0)))
        empty = await svc.fetch_cutout(84.85, 37.03, 2.66, 512, survey="legacy")
        assert empty.image_bytes is None
        assert empty.offline_fallback is False
        await svc.fetch_cutout(84.85, 37.03, 2.66, 512, survey="legacy")
        assert route.call_count == 2


@pytest.mark.asyncio
async def test_sky_preview_corrupt_png_is_a_remote_failure(tmp_path: Path) -> None:
    """Audit m2 : un PNG illisible (200 image/png) donne un repli propre, rien en cache."""
    svc = SkyPreviewService(cache_dir=tmp_path / "sky")
    with respx.mock:
        respx.get(HIPS2FITS_URL).mock(
            return_value=httpx.Response(
                200, content=b"not a valid png", headers={"content-type": "image/png"}
            )
        )
        res = await svc.fetch_cutout(83.82, -5.39, 1.0, 512)
    assert res.image_bytes is None
    assert res.offline_fallback is True
    assert not any((tmp_path / "sky").glob("*.jpg"))


@pytest.mark.asyncio
async def test_weather_open_meteo_dew_risk_and_offline(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    site = Site(
        id="s1",
        name="Lyon",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        timezone="Europe/Paris",
    )
    today = date.today()
    bounds = compute_night_bounds(site, today)

    d0 = today.isoformat()
    sample_payload = {
        "hourly": {
            "time": [f"{d0}T20:00", f"{d0}T21:00", f"{d0}T22:00"],
            "cloud_cover": [5, 10, 15],
            "cloud_cover_low": [0, 5, 5],
            "cloud_cover_mid": [5, 5, 5],
            "cloud_cover_high": [0, 0, 5],
            "temperature_2m": [8.0, 6.0, 5.0],
            "relative_humidity_2m": [75, 88, 92],
            "dew_point_2m": [4.0, 4.5, 4.2],  # T - T_dew = 0.8°C à 22h -> risque buée!
            "wind_speed_10m": [6.0, 8.0, 7.0],
        }
    }

    with respx.mock:
        # Requête séparée de comparaison des modèles (indicateur de fiabilité)
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            return_value=httpx.Response(200, json={"hourly": {"time": []}})
        )
        route = respx.get(OPEN_METEO_URL).mock(
            return_value=httpx.Response(200, json=sample_payload)
        )
        fc1 = await svc.get_night_weather(site, bounds)
        assert fc1.available is True
        assert fc1.from_cache is False
        assert fc1.mean_cloud_cover_pct == pytest.approx(10.0)
        assert fc1.dew_risk_any is True
        assert route.call_count == 1

        # Cache hit
        fc2 = await svc.get_night_weather(site, bounds)
        assert fc2.available is True
        assert fc2.from_cache is True
        assert route.call_count == 1

    # Date trop lointaine : indisponible gracieusement
    far_bounds = compute_night_bounds(site, date(2035, 1, 15))
    far_fc = await svc.get_night_weather(site, far_bounds)
    assert far_fc.available is False
    assert far_fc.message_fr is not None


def test_weather_null_clouds_and_night_bounds_window(tmp_path: Path) -> None:
    """M5 : cloud_cover=None n'est pas compté comme 0 % et les heures hors nuit sont exclues."""
    svc = WeatherService(cache_dir=tmp_path / "weather")
    site = Site(
        id="s1",
        name="Lyon",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        timezone="Europe/Paris",
    )
    # 1. Nuages à None -> jamais "Excellente" ni 0 %
    nb_winter = compute_night_bounds(site, date(2026, 12, 24))
    fc_null = svc.parse_hourly(
        {
            "hourly": {
                "time": ["2026-12-24T20:00", "2026-12-24T21:00"],
                "cloud_cover": [None, None],
            }
        },
        nb_winter,
        False,
        timezone=site.timezone,
    )
    assert fc_null.available is False
    assert fc_null.mean_cloud_cover_pct is None
    assert "Excellente" not in fc_null.rating_fr

    # 2. Nuit courte d'été (21 juin) : 18h et 07h sont de jour -> exclus de la moyenne nocturne
    nb_summer = compute_night_bounds(site, date(2026, 6, 21))
    fc_summer = svc.parse_hourly(
        {
            "hourly": {
                "time": [
                    "2026-06-21T18:00",
                    "2026-06-22T01:00",
                    "2026-06-22T02:00",
                    "2026-06-22T07:00",
                ],
                "cloud_cover": [100, 5, 5, 100],
            }
        },
        nb_summer,
        False,
        timezone=site.timezone,
    )
    assert fc_summer.available is True
    assert len(fc_summer.hours) == 2
    assert fc_summer.mean_cloud_cover_pct == pytest.approx(5.0)


@pytest.mark.asyncio
async def test_weather_corrupted_cache_recovered_cleanly(tmp_path: Path) -> None:
    """m11 : un cache météo JSON tronqué est ignoré sans 500 et remplacé atomiquement."""
    svc = WeatherService(cache_dir=tmp_path / "weather")
    site = Site(
        id="s1",
        name="Lyon",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        timezone="Europe/Paris",
    )
    today = date.today()
    bounds = compute_night_bounds(site, today)
    cache_path = svc._cache_path(
        site.latitude_deg, site.longitude_deg, bounds.night_date, site.timezone
    )
    cache_path.write_text("{corrupted json", encoding="utf-8")

    d0 = today.isoformat()
    with respx.mock:
        respx.get(OPEN_METEO_URL).mock(
            return_value=httpx.Response(
                200,
                json={"hourly": {"time": [f"{d0}T22:00"], "cloud_cover": [12]}},
            )
        )
        fc = await svc.get_night_weather(site, bounds)
    assert fc.available is True
    assert fc.from_cache is False
    assert fc.mean_cloud_cover_pct == pytest.approx(12.0)
    assert json.loads(cache_path.read_text(encoding="utf-8"))["hourly"]["cloud_cover"] == [12]


def test_sexagesimal_rounding_carries_into_minutes_and_hours() -> None:
    """m6 : l'arrondi des secondes ne doit jamais produire « 60 »."""
    assert format_ra_hms(14.9999) == "01h 00m 00.0s"
    assert format_ra_hms(359.9999) == "00h 00m 00.0s"
    assert format_dec_dms(10.99999) == "+11° 00' 00.0\""
    assert format_dec_dms(-10.99999) == "-11° 00' 00.0\""
    assert format_ra_hms(83.6331) == "05h 34m 31.9s"
    assert format_dec_dms(22.0145) == "+22° 00' 52.2\""


def test_exports_json_csv_pdf_with_mosaic() -> None:
    assert format_ra_hms(15.0) == "01h 00m 00.0s"
    assert format_dec_dms(-5.5) == "-05° 30' 00.0\""

    site = Site(
        id="s1", name="Jardin", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    # Focale 800 mm pour forcer une mosaïque sur M31
    rig = Rig(
        id="r1",
        name="Newton 200/800 + ASI2600MC",
        focal_length_mm=800.0,
        aperture_mm=200.0,
        sensor_width_mm=23.5,
        sensor_height_mm=15.7,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
        owned_filters=[FilterCode.UV_IR_CUT],
        max_mosaic_panels=6,
    )
    curated = get_default_catalog().list_curated()
    resp = plan_night(
        PlanRequest(
            site=site,
            rig=rig,
            night_date=date(2026, 11, 28),
            target_count=2,
            pinned_target_ids=["M31"],
        ),
        curated,
    )
    assert resp.plans
    plan = resp.plans[0]

    raw_json = export_session_json(site, rig, resp.optics, resp.night_bounds, resp.moon, plan)
    parsed = json.loads(raw_json)
    assert parsed["schema"] == "astroplan.session.v1"
    assert len(parsed["plan"]["slots"]) == 2

    raw_csv = export_session_csv(site, plan)
    rows = list(csv.DictReader(io.StringIO(raw_csv)))
    # M31 est en mosaïque multi-panneaux donc plus de 2 lignes CSV attendues
    assert len(rows) > 2
    assert any(r["target_id"] == "M31" and r["panel"] == "P2" for r in rows)
    # Angle lu sur l'ASIAIR = angle du haut du capteur − 90° (modulo 180°)
    for r in rows:
        expected = (float(r["camera_pa_deg"]) - 90.0) % 180.0
        assert float(r["asiair_angle_deg"]) == pytest.approx(expected, abs=0.05)

    pdf_bytes = export_session_pdf(site, rig, resp.optics, resp.night_bounds, resp.moon, plan)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 2000


def test_pdf_chart_draws_horizon_4_target_legend_and_weather() -> None:
    """m8 : PDF trace la courbe d'horizon, dispose 4 légendes sans déborder et inclut la météo."""
    from reportlab.graphics.shapes import PolyLine, String

    from astroplan.domain.models import HorizonPoint
    from astroplan.services.exporter import _build_altitude_chart_drawing
    from astroplan.services.weather import WeatherForecast

    site = Site(
        id="s1",
        name="Jardin",
        latitude_deg=45.764,
        longitude_deg=4.8357,
        timezone="Europe/Paris",
        horizon_points=[
            HorizonPoint(azimuth_deg=0.0, altitude_deg=25.0),
            HorizonPoint(azimuth_deg=180.0, altitude_deg=55.0),
            HorizonPoint(azimuth_deg=359.0, altitude_deg=25.0),
        ],
    )
    rig = Rig(
        id="r1",
        name="RedCat 51",
        focal_length_mm=250.0,
        aperture_mm=51.0,
        sensor_width_mm=11.3,
        sensor_height_mm=11.3,
        pixel_size_um=3.76,
        owned_filters=[FilterCode.UV_IR_CUT],
    )
    resp = plan_night(
        PlanRequest(
            site=site,
            rig=rig,
            night_date=date(2026, 11, 28),
            target_count=4,
            min_slot_minutes=60,
        ),
        get_default_catalog().list_curated(),
    )
    assert resp.plans
    plan = resp.plans[0]
    assert len(plan.slots) == 4

    drawing = _build_altitude_chart_drawing(site, resp.night_bounds, resp.moon, plan)
    polylines = [c for c in drawing.contents if isinstance(c, PolyLine)]
    # 4 courbes cibles + au moins 1 courbe d'horizon (et éventuellement la Lune)
    assert len(polylines) >= 5
    # Aucune légende ne doit sortir du cadre (largeur 496 pt)
    legend_strings = [
        c for c in drawing.contents if isinstance(c, String) and c.x >= 30 and c.y > 140
    ]
    assert len(legend_strings) == 4
    assert all(s.x < drawing.width - 120 for s in legend_strings)
    assert all("■" not in s.text for s in legend_strings)

    fc = WeatherForecast(
        available=True,
        rating_fr="Excellente (ciel dégagé)",
        mean_cloud_cover_pct=8.0,
        max_wind_kmh=10.0,
        dew_risk_any=False,
    )
    pdf_bytes = export_session_pdf(
        site, rig, resp.optics, resp.night_bounds, resp.moon, plan, weather=fc
    )
    assert pdf_bytes.startswith(b"%PDF-")


def _night(start: datetime, hours: float) -> NightBounds:
    return NightBounds(
        night_date=start.date(),
        twilight_mode=TwilightMode.ASTRONOMICAL,
        effective_twilight_mode=TwilightMode.ASTRONOMICAL,
        night_start_utc=start,
        night_end_utc=start + timedelta(hours=hours),
        duration_minutes=hours * 60.0,
    )


def _hours(start: datetime, clouds: list[float | None]) -> list[WeatherHour]:
    return [
        WeatherHour(
            time_local="",
            time_utc=start + timedelta(hours=i),
            cloud_cover_pct=c,
        )
        for i, c in enumerate(clouds)
    ]


def test_find_clear_window_longest_run_bounded_to_night() -> None:
    t0 = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
    night = _night(t0 + timedelta(minutes=30), 10.0)  # 18:30 → 04:30
    hours = _hours(t0, [10, 80, 5, 20, 30, 90, 0, 0, 100, 100, 10])
    window = find_clear_window(hours, night)
    assert window == (t0 + timedelta(hours=2), t0 + timedelta(hours=5))

    # Première heure claire tronquée au début de la nuit (18:30), puis nuages
    window = find_clear_window(_hours(t0, [0, 0, 100, 100, 100]), night)
    assert window == (t0 + timedelta(minutes=30), t0 + timedelta(hours=2))


def test_find_clear_window_ties_short_runs_and_missing_data() -> None:
    t0 = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
    night = _night(t0, 10.0)
    # Deux fenêtres de 2 h : la plus précoce gagne
    hours = _hours(t0, [0, 0, 90, 0, 0, 90])
    assert find_clear_window(hours, night) == (t0, t0 + timedelta(hours=2))
    # Aucune heure ≤ 30 %
    assert find_clear_window(_hours(t0, [40, 60, 100]), night) is None
    # Nuages inconnus : jamais « clairs » ; seule l'heure claire isolée (< 60 min utile) reste
    assert find_clear_window(_hours(t0 - timedelta(minutes=30), [0, None, None]), night) is None
    # Fenêtre trop courte une fois bornée à la nuit (30 min)
    late = _night(t0, 2.5)
    assert find_clear_window(_hours(t0 + timedelta(hours=2), [0, 0]), late) is None


def testparse_hourly_new_fields_and_clear_window(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    site = Site(
        id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    nb = compute_night_bounds(site, date(2026, 12, 24))
    day = "2026-12-24"
    fc = svc.parse_hourly(
        {
            "timezone": "Europe/Paris",
            "hourly": {
                "time": [f"{day}T20:00", f"{day}T21:00", f"{day}T22:00", f"{day}T23:00"],
                "cloud_cover": [90, 10, 5, 20],
                "visibility": [24000, 30000, 31000, None],
                "wind_gusts_10m": [12.0, 9.5, 8.0, 7.0],
                "precipitation_probability": [40, 5, 0, 0],
            },
        },
        nb,
        False,
        timezone=site.timezone,
    )
    first = fc.hours[0]
    assert first.visibility_km == 24.0
    assert first.gusts_kmh == 12.0
    assert first.rain_probability_pct == 40.0
    assert fc.hours[3].visibility_km is None
    assert first.time_utc == datetime(2026, 12, 24, 19, 0, tzinfo=UTC)
    assert fc.clear_window_start_utc == datetime(2026, 12, 24, 20, 0, tzinfo=UTC)
    assert fc.clear_window_end_utc == datetime(2026, 12, 24, 23, 0, tzinfo=UTC)


def test_parse_hourly_keeps_hour_overlapping_night_start(tmp_path: Path) -> None:
    """Audit croisé M4a : l'heure 18:00 couvre [18:00, 19:00[ et recoupe une nuit à 18:31."""
    svc = WeatherService(cache_dir=tmp_path / "weather")
    t0 = datetime(2026, 11, 29, 18, 31, tzinfo=UTC)
    night = _night(t0, 64.0 / 60.0)  # 18:31 → 19:35
    fc = svc.parse_hourly(
        {
            "timezone": "UTC",
            "hourly": {
                "time": ["2026-11-29T18:00", "2026-11-29T19:00", "2026-11-29T20:00"],
                "cloud_cover": [0, 0, 100],
            },
        },
        night,
        False,
        timezone="UTC",
    )
    assert [h.time_local for h in fc.hours] == ["2026-11-29T18:00", "2026-11-29T19:00"]
    assert (fc.clear_window_start_utc, fc.clear_window_end_utc) == (
        t0,
        t0 + timedelta(minutes=64),
    )


def test_parse_hourly_uses_open_meteo_fixed_utc_offset(tmp_path: Path) -> None:
    """Audit croisé M4b : Open-Meteo étiquette toute la série avec `utc_offset_seconds` fixe.

    Constaté sur l'API réelle (requête de novembre pour le 24/10/2026, encore en heure d'été) :
    `utc_offset_seconds = 3600`, 48 heures sur deux jours, pas de « 02:00 » dupliqué. Relire les
    heures avec le fuseau du site (règles d'heure d'été) décale donc tout d'une heure ou crée un
    trou la nuit du changement d'heure.
    """
    svc = WeatherService(cache_dir=tmp_path / "weather")
    paris = Site(name="Paris", latitude_deg=48.8566, longitude_deg=2.3522, timezone="Europe/Paris")
    nb = compute_night_bounds(paris, date(2026, 10, 24), TwilightMode.ASTRONOMICAL)
    start = datetime(2026, 10, 24, 12, 0)
    times = [(start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(24)]
    fc = svc.parse_hourly(
        {
            "timezone": "Europe/Paris",
            "utc_offset_seconds": 3600,
            "hourly": {"time": times, "cloud_cover": [0] * len(times)},
        },
        nb,
        False,
        timezone="Europe/Paris",
    )
    first = next(h for h in fc.hours if h.time_local == "2026-10-24T20:00")
    assert first.time_utc == datetime(2026, 10, 24, 19, 0, tzinfo=UTC)
    utc_hours = [h.time_utc for h in fc.hours]
    assert all(b - a == timedelta(hours=1) for a, b in zip(utc_hours, utc_hours[1:], strict=False))
    assert (fc.clear_window_start_utc, fc.clear_window_end_utc) == (
        nb.night_start_utc,
        nb.night_end_utc,
    )


def test_pdf_font_is_bundled_and_covers_greek_and_arrows() -> None:
    """Audit m8 : police Unicode embarquée, indépendante des polices installées sur l'OS."""
    from reportlab.pdfbase import pdfmetrics

    from astroplan.services.exporter import FONTS_DIR, _get_pdf_fonts

    regular, bold = _get_pdf_fonts()
    assert (regular, bold) == ("AstroSans", "AstroSans-Bold")
    assert (FONTS_DIR / "DejaVuSans.ttf").is_file()
    assert (FONTS_DIR / "LICENSE-DejaVu.txt").is_file()
    for name in (regular, bold):
        face = pdfmetrics.getFont(name).face
        assert str(FONTS_DIR) in face.filename
        for char in "Hα → ° ■":
            assert ord(char) in face.charToGlyph, (name, char)


def _free_target_plan(target_id: str) -> tuple[Site, Rig, PlanResponse]:
    """Plan d'une cible libre (sans constellation ni nom commun), comme via pinned_free_targets."""
    site = Site(
        id="s1", name="Jardin", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    rig = Rig(
        id="r1",
        name="RedCat",
        focal_length_mm=250.0,
        aperture_mm=51.0,
        sensor_width_mm=11.31,
        sensor_height_mm=11.31,
        pixel_size_um=3.76,
        sensor_type=SensorType.OSC,
    )
    free = Target(
        id=target_id,
        ra_deg=319.283,
        dec_deg=46.717,
        major_axis_arcmin=10.0,
        minor_axis_arcmin=10.0,
        object_type=ObjectType.PN,
    )
    resp = plan_night(
        PlanRequest(
            site=site, rig=rig, night_date=date(2026, 12, 3), pinned_target_ids=[target_id]
        ),
        [free],
    )
    assert resp.plans
    return site, rig, resp


def test_csv_export_neutralizes_formula_in_free_target_name() -> None:
    """Audit v0.26.0 m3 : un nom libre commençant par = n'est pas une formule de tableur."""
    site, _rig, resp = _free_target_plan("=SUM(A1:A2)")
    rows = list(csv.DictReader(io.StringIO(export_session_csv(site, resp.plans[0]))))
    assert rows[0]["target_id"] == "'=SUM(A1:A2)"


def test_pdf_header_without_constellation_has_no_dangling_comma(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Audit v0.26.0 I1 : pas de « (PN, ) » pour une cible libre sans constellation."""
    import astroplan.services.exporter as exporter

    texts: list[str] = []
    real_paragraph = exporter.Paragraph

    def spy(text: str, *args: object, **kwargs: object) -> object:
        texts.append(text)
        return real_paragraph(text, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(exporter, "Paragraph", spy)
    site, rig, resp = _free_target_plan("PN MWP 1")
    export_session_pdf(site, rig, resp.optics, resp.night_bounds, resp.moon, resp.plans[0])
    header = next(t for t in texts if "PN MWP 1" in t)
    assert header.endswith("(PN)")


def _models_payload(day: str, per_model: dict[str, list[float | None]]) -> dict[str, object]:
    hourly: dict[str, object] = {"time": [f"{day}T22:00", f"{day}T23:00"]}
    for model, values in per_model.items():
        hourly[f"cloud_cover_{model}"] = values
    return {"utc_offset_seconds": 3600, "hourly": hourly}


def _winter_bounds() -> NightBounds:
    site = Site(
        id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    return compute_night_bounds(site, date(2026, 12, 6))


def test_summarize_models_flags_diverging_forecasts() -> None:
    """Nuit du 6/12/2026 : ICON couvert, Météo-France/ECMWF/GFS dégagés → prévision incertaine."""
    payload = _models_payload(
        "2026-12-06",
        {
            "meteofrance_seamless": [12, 23],
            "ecmwf_ifs025": [1, 2],
            "icon_seamless": [97, 87],
            "gfs_seamless": [0, 0],
            "ukmo_seamless": [None, None],  # modèle sans données : ignoré
        },
    )
    spread = summarize_models(payload, _winter_bounds())
    assert spread is not None
    assert [m.label_fr for m in spread.models] == ["Météo-France", "ECMWF", "ICON (DWD)", "GFS"]
    assert spread.models[2].mean_cloud_cover_pct == pytest.approx(92.0)
    assert spread.spread_pct == pytest.approx(92.0)
    assert spread.agreement_fr == "Prévision incertaine : les modèles divergent"


def test_summarize_models_agreement_levels() -> None:
    bounds = _winter_bounds()
    close = summarize_models(
        _models_payload("2026-12-06", {"icon_seamless": [10, 20], "gfs_seamless": [20, 30]}),
        bounds,
    )
    assert close is not None and close.agreement_fr == "Modèles d'accord"
    mid = summarize_models(
        _models_payload("2026-12-06", {"icon_seamless": [10, 10], "gfs_seamless": [50, 50]}),
        bounds,
    )
    assert mid is not None and mid.agreement_fr == "Modèles partiellement d'accord"
    single = summarize_models(_models_payload("2026-12-06", {"icon_seamless": [10, 20]}), bounds)
    assert single is None


@pytest.mark.asyncio
async def test_night_weather_includes_model_spread_and_survives_its_failure(
    tmp_path: Path,
) -> None:
    site = Site(
        id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    today = date.today()
    bounds = compute_night_bounds(site, today)
    d0 = today.isoformat()
    main = {"hourly": {"time": [f"{d0}T22:00", f"{d0}T23:00"], "cloud_cover": [90, 100]}}
    models = _models_payload(d0, {"icon_seamless": [90, 100], "ecmwf_ifs025": [0, 10]})

    svc = WeatherService(cache_dir=tmp_path / "w1")
    with respx.mock:
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            return_value=httpx.Response(200, json=models)
        )
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=main))
        fc = await svc.get_night_weather(site, bounds)
    assert fc.agreement_fr == "Prévision incertaine : les modèles divergent"
    assert {m.model_id for m in fc.models} == {"icon_seamless", "ecmwf_ifs025"}

    svc2 = WeatherService(cache_dir=tmp_path / "w2")
    with respx.mock:
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            side_effect=httpx.ConnectError("down")
        )
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=main))
        fc2 = await svc2.get_night_weather(site, bounds)
    assert fc2.available is True
    assert fc2.models == [] and fc2.agreement_fr is None


def test_weather_jet_stream_and_thermal_delta_and_gusts(tmp_path: Path) -> None:
    svc = WeatherService(cache_dir=tmp_path / "weather")
    site = Site(
        id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    bounds = compute_night_bounds(site, date(2026, 12, 6))

    # 1. Jet-stream fort + chute de température >= 4°C -> alerte mise au point
    payload_turbulent = {
        "timezone": "Europe/Paris",
        "hourly": {
            "time": ["2026-12-06T21:00", "2026-12-06T22:00", "2026-12-06T23:00"],
            "cloud_cover": [5, 10, 5],
            "temperature_2m": [10.0, 7.5, 5.2],
            "wind_speed_10m": [12.0, 15.0, 11.0],
            "wind_gusts_10m": [22.0, 31.0, 24.0],
            "wind_speed_250hPa": [140.0, 155.0, 130.0],
            "wind_speed_300hPa": [120.0, 160.0, 125.0],
        },
    }
    fc = svc.parse_hourly(payload_turbulent, bounds, False, timezone=site.timezone)
    assert fc.available is True
    assert fc.max_gusts_kmh == pytest.approx(31.0)
    # Prend le max entre 250 et 300 hPa par heure -> [140, 160, 130] -> moy 143.3, max 160
    assert [h.jet_stream_kmh for h in fc.hours] == [140.0, 160.0, 130.0]
    assert fc.mean_jet_stream_kmh == pytest.approx(143.3)
    assert fc.max_jet_stream_kmh == pytest.approx(160.0)
    assert fc.seeing_hint_fr == "Turbulent (jet-stream fort)"
    assert fc.temp_min_c == pytest.approx(5.2)
    assert fc.temp_max_c == pytest.approx(10.0)
    assert fc.temp_delta_c == pytest.approx(4.8)
    assert fc.temp_max_drop_per_hour_c == pytest.approx(2.5)
    assert fc.focus_drift_risk is True

    # 2. Jet-stream calme + faible amplitude thermique -> pas d'alerte MAP
    payload_calm = {
        "timezone": "Europe/Paris",
        "hourly": {
            "time": ["2026-12-06T21:00", "2026-12-06T22:00"],
            "cloud_cover": [0, 0],
            "temperature_2m": [8.0, 6.5],
            "wind_speed_250hPa": [45.0, 55.0],
        },
    }
    fc_calm = svc.parse_hourly(payload_calm, bounds, False, timezone=site.timezone)
    assert fc_calm.seeing_hint_fr == "Bon (jet calme)"
    assert fc_calm.temp_delta_c == pytest.approx(1.5)
    assert fc_calm.focus_drift_risk is False


@pytest.mark.asyncio
async def test_weather_aerosols_optional_cache_and_offline_fallback(tmp_path: Path) -> None:
    site = Site(
        id="s1", name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, timezone="Europe/Paris"
    )
    today = date.today()
    bounds = compute_night_bounds(site, today)
    d0 = today.isoformat()
    main = {
        "timezone": "Europe/Paris",
        "hourly": {
            "time": [f"{d0}T22:00", f"{d0}T23:00"],
            "cloud_cover": [5, 10],
            "temperature_2m": [9.0, 8.0],
        },
    }
    aq = {
        "timezone": "Europe/Paris",
        "hourly": {
            "time": [f"{d0}T22:00", f"{d0}T23:00"],
            "aerosol_optical_depth": [0.42, 0.38],
            "dust": [45.0, 62.0],
        },
    }

    svc = WeatherService(cache_dir=tmp_path / "aq1")
    with respx.mock:
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            return_value=httpx.Response(200, json={"hourly": {"time": []}})
        )
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=main))
        aq_route = respx.get(AIR_QUALITY_URL).mock(return_value=httpx.Response(200, json=aq))

        fc = await svc.get_night_weather(site, bounds, include_aerosols=True)
        assert fc.available is True
        assert fc.mean_aod == pytest.approx(0.4)
        assert fc.max_dust_ug_m3 == pytest.approx(62.0)
        assert fc.transparency_hint_fr == "Transparence dégradée (brume / poussières)"
        assert [h.aerosol_optical_depth for h in fc.hours] == [0.42, 0.38]
        assert [h.dust_ug_m3 for h in fc.hours] == [45.0, 62.0]
        assert aq_route.call_count == 1

        # Cache hit sur AQ également
        fc_cached = await svc.get_night_weather(site, bounds, include_aerosols=True)
        assert fc_cached.mean_aod == pytest.approx(0.4)
        assert aq_route.call_count == 1

    # Repli propre si Air Quality échoue
    svc2 = WeatherService(cache_dir=tmp_path / "aq2")
    with respx.mock:
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            return_value=httpx.Response(200, json={"hourly": {"time": []}})
        )
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=main))
        respx.get(AIR_QUALITY_URL).mock(side_effect=httpx.ConnectError("aq down"))
        fc_fallback = await svc2.get_night_weather(site, bounds, include_aerosols=True)
    assert fc_fallback.available is True
    assert fc_fallback.mean_aod is None
    assert fc_fallback.transparency_hint_fr is None

    # Au-delà de J+5 : aucun appel à Air Quality même si include_aerosols=True
    future_date = today + timedelta(days=8)
    future_bounds = compute_night_bounds(site, future_date)
    d_fut = future_date.isoformat()
    main_fut = {
        "timezone": "Europe/Paris",
        "hourly": {"time": [f"{d_fut}T22:00"], "cloud_cover": [10]},
    }
    svc3 = WeatherService(cache_dir=tmp_path / "aq3")
    with respx.mock:
        respx.get(OPEN_METEO_URL, params__contains={"models": MODELS_PARAM}).mock(
            return_value=httpx.Response(200, json={"hourly": {"time": []}})
        )
        respx.get(OPEN_METEO_URL).mock(return_value=httpx.Response(200, json=main_fut))
        fc_fut = await svc3.get_night_weather(site, future_bounds, include_aerosols=True)
    assert fc_fut.available is True
    assert fc_fut.mean_aod is None
