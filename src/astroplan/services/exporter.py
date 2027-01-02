"""Exports de session planifiée : JSON, CSV (avec panneaux mosaïque) et PDF imprimable."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape as xml_escape
from zoneinfo import ZoneInfo

from reportlab.graphics.shapes import Drawing, Line, PolyLine, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from astroplan.domain.astronomy import compute_targets_visibility
from astroplan.domain.horizon import effective_min_altitude
from astroplan.domain.models import (
    MoonSummary,
    NightBounds,
    NightPlan,
    OpticsSummary,
    Rig,
    Site,
)
from astroplan.domain.optics import asiair_angle_deg
from astroplan.services.weather import WeatherForecast

# DejaVu Sans embarquée (licence dans LICENSE-DejaVu.txt) : même rendu sur Linux, macOS et
# Windows, glyphes α, →, ° et ■ compris (Helvetica standard ne les contient pas).
FONTS_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"


@lru_cache(maxsize=1)
def _get_pdf_fonts() -> tuple[str, str]:
    """Enregistre DejaVu Sans embarquée ; repli sur Helvetica si les fichiers manquent."""
    try:
        pdfmetrics.registerFont(TTFont("AstroSans", str(FONTS_DIR / "DejaVuSans.ttf")))
        pdfmetrics.registerFont(TTFont("AstroSans-Bold", str(FONTS_DIR / "DejaVuSans-Bold.ttf")))
        pdfmetrics.registerFontFamily("AstroSans", normal="AstroSans", bold="AstroSans-Bold")
    except Exception:
        return ("Helvetica", "Helvetica-Bold")
    return ("AstroSans", "AstroSans-Bold")


def format_ra_hms(ra_deg: float) -> str:
    # Arrondi au dixième de seconde AVANT décomposition : jamais « 60.0s » (m6).
    tenths = round((ra_deg % 360.0) * 2400.0) % 864_000
    h, rest = divmod(tenths, 36_000)
    m, t = divmod(rest, 600)
    return f"{h:02d}h {m:02d}m {t // 10:02d}.{t % 10}s"


def format_dec_dms(dec_deg: float) -> str:
    sign = "+" if dec_deg >= 0 else "-"
    tenths = round(abs(dec_deg) * 36_000.0)
    d, rest = divmod(tenths, 36_000)
    m, t = divmod(rest, 600)
    return f"{sign}{d:02d}° {m:02d}' {t // 10:02d}.{t % 10}\""


def _fmt_local_hm(dt_utc: datetime | None, tz_name: str) -> str:
    if dt_utc is None:
        return "—"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")
    return dt_utc.astimezone(tz).strftime("%H:%M")


def export_session_json(
    site: Site,
    rig: Rig,
    optics: OpticsSummary,
    night_bounds: NightBounds,
    moon: MoonSummary,
    plan: NightPlan,
) -> str:
    """Sérialise le plan complet en JSON normalisé."""
    payload: dict[str, Any] = {
        "schema": "astroplan.session.v1",
        "night_date": night_bounds.night_date.isoformat(),
        "site": site.model_dump(mode="json"),
        "rig": rig.model_dump(mode="json"),
        "optics": optics.model_dump(mode="json"),
        "night_bounds": night_bounds.model_dump(mode="json"),
        "moon": {
            "illumination_pct": moon.illumination_pct,
            "phase_name_fr": moon.phase_name_fr,
            "rise_utc": moon.rise_utc.isoformat() if moon.rise_utc else None,
            "set_utc": moon.set_utc.isoformat() if moon.set_utc else None,
            "max_altitude_deg": moon.max_altitude_deg,
        },
        "plan": plan.model_dump(mode="json"),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _csv_safe(text: str) -> str:
    """Neutralise un texte libre qu'un tableur lirait comme formule (audit v0.26.0 m3)."""
    return f"'{text}" if text.startswith(_CSV_FORMULA_PREFIXES) else text


def export_session_csv(
    site: Site,
    plan: NightPlan,
) -> str:
    """Exporte la session en CSV (1 ligne par cible ou par panneau de mosaïque)."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "slot",
            "target_id",
            "panel",
            "common_name_fr",
            "type",
            "ra_deg",
            "dec_deg",
            "ra_hms",
            "dec_dms",
            "camera_pa_deg",
            "asiair_angle_deg",
            "start_local",
            "end_local",
            "start_utc",
            "end_utc",
            "duration_min",
            "minutes_per_panel",
            "mosaic_grid",
            "recommended_filters",
            "transit_local",
            "max_altitude_deg",
        ]
    )

    for idx, slot in enumerate(plan.slots, start=1):
        panels = slot.framing.panels or []
        grid_str = f"{slot.framing.rows}x{slot.framing.cols}"
        if len(panels) <= 1:
            ra_val = (
                slot.framing.center_ra_deg
                if slot.framing.center_ra_deg is not None
                else slot.target.ra_deg
            )
            dec_val = (
                slot.framing.center_dec_deg
                if slot.framing.center_dec_deg is not None
                else slot.target.dec_deg
            )
            writer.writerow(
                [
                    idx,
                    _csv_safe(slot.target.id),
                    "P1",
                    _csv_safe(slot.target.common_name_fr),
                    slot.target.object_type.value,
                    f"{ra_val:.5f}",
                    f"{dec_val:.5f}",
                    format_ra_hms(ra_val),
                    format_dec_dms(dec_val),
                    f"{slot.framing.camera_pa_deg:.1f}",
                    f"{asiair_angle_deg(slot.framing.camera_pa_deg):.1f}",
                    _fmt_local_hm(slot.start_utc, site.timezone),
                    _fmt_local_hm(slot.end_utc, site.timezone),
                    slot.start_utc.isoformat(),
                    slot.end_utc.isoformat(),
                    f"{slot.duration_minutes:.0f}",
                    f"{slot.duration_minutes:.0f}",
                    grid_str,
                    slot.filters.strategy_name,
                    _fmt_local_hm(slot.transit_utc, site.timezone),
                    f"{slot.max_altitude_deg:.1f}",
                ]
            )
        else:
            for panel in panels:
                writer.writerow(
                    [
                        idx,
                        _csv_safe(slot.target.id),
                        panel.label,
                        _csv_safe(slot.target.common_name_fr),
                        slot.target.object_type.value,
                        f"{panel.ra_deg:.5f}",
                        f"{panel.dec_deg:.5f}",
                        format_ra_hms(panel.ra_deg),
                        format_dec_dms(panel.dec_deg),
                        f"{slot.framing.camera_pa_deg:.1f}",
                        f"{asiair_angle_deg(slot.framing.camera_pa_deg):.1f}",
                        _fmt_local_hm(slot.start_utc, site.timezone),
                        _fmt_local_hm(slot.end_utc, site.timezone),
                        slot.start_utc.isoformat(),
                        slot.end_utc.isoformat(),
                        f"{slot.duration_minutes:.0f}",
                        f"{(slot.framing.minutes_per_panel or 0.0):.0f}",
                        grid_str,
                        slot.filters.strategy_name,
                        _fmt_local_hm(slot.transit_utc, site.timezone),
                        f"{slot.max_altitude_deg:.1f}",
                    ]
                )
    return buf.getvalue()


def _build_altitude_chart_drawing(
    site: Site,
    night_bounds: NightBounds,
    moon: MoonSummary,
    plan: NightPlan,
    width: float = 175 * mm,
    height: float = 72 * mm,
) -> Drawing:
    """Construit un graphique vectoriel ReportLab des courbes d'altitude + seuil d'horizon."""
    font_regular, font_bold = _get_pdf_fonts()
    drawing = Drawing(width, height)
    legend_rows = 2 if len(plan.slots) > 2 else 1
    ml, mr, mb, mt = 28.0, 12.0, 22.0, 14.0 + (legend_rows - 1) * 11.0
    pw = width - ml - mr
    ph = height - mb - mt

    drawing.add(Rect(ml, mb, pw, ph, fillColor=colors.HexColor("#f8fafc"), strokeColor=colors.grey))

    total_sec = max(
        60.0, (night_bounds.night_end_utc - night_bounds.night_start_utc).total_seconds()
    )

    def x_of(dt: datetime) -> float:
        frac = (dt - night_bounds.night_start_utc).total_seconds() / total_sec
        return ml + max(0.0, min(1.0, frac)) * pw

    def y_of(alt: float) -> float:
        clamped = max(0.0, min(90.0, alt))
        return mb + (clamped / 90.0) * ph

    # Grille horizontale d'altitude (0, 30, 60, 90°)
    for alt_tick in (0, 30, 60, 90):
        yy = y_of(float(alt_tick))
        drawing.add(
            Line(ml, yy, ml + pw, yy, strokeColor=colors.HexColor("#cbd5e1"), strokeWidth=0.5)
        )
        drawing.add(
            String(
                4,
                yy - 3,
                f"{alt_tick}°",
                fontName="Helvetica",
                fontSize=7,
                fillColor=colors.HexColor("#475569"),
            )
        )

    # Plancher d'altitude minimale utile
    min_y = y_of(site.min_useful_altitude_deg)
    drawing.add(
        Rect(
            ml,
            mb,
            pw,
            min_y - mb,
            fillColor=colors.HexColor("#e2e8f0"),
            strokeColor=None,
        )
    )
    drawing.add(
        Line(
            ml,
            min_y,
            ml + pw,
            min_y,
            strokeColor=colors.HexColor("#94a3b8"),
            strokeWidth=0.8,
            strokeDashArray=[3, 2],
        )
    )

    # Graduations horaires (5 repères sur la nuit)
    for k in range(5):
        frac = k / 4.0
        xx = ml + frac * pw
        ts = night_bounds.night_start_utc + (
            (night_bounds.night_end_utc - night_bounds.night_start_utc) * frac
        )
        drawing.add(
            Line(xx, mb, xx, mb + ph, strokeColor=colors.HexColor("#e2e8f0"), strokeWidth=0.4)
        )
        drawing.add(
            String(
                xx - 10,
                mb - 11,
                _fmt_local_hm(ts, site.timezone),
                fontName="Helvetica",
                fontSize=7,
                fillColor=colors.HexColor("#475569"),
            )
        )

    # Courbe lunaire en gris pointillé
    if moon.sample_times_utc and moon.sample_altitudes_deg:
        moon_pts: list[float] = []
        for dt, alt in zip(moon.sample_times_utc, moon.sample_altitudes_deg, strict=True):
            if alt >= 0.0:
                moon_pts.extend([x_of(dt), y_of(alt)])
        if len(moon_pts) >= 4:
            drawing.add(
                PolyLine(
                    moon_pts,
                    strokeColor=colors.HexColor("#94a3b8"),
                    strokeWidth=1.0,
                    strokeDashArray=[2, 2],
                )
            )

    # Courbes des cibles planifiées + bandes des créneaux
    palette = [
        colors.HexColor("#2563eb"),
        colors.HexColor("#059669"),
        colors.HexColor("#d97706"),
        colors.HexColor("#9333ea"),
    ]
    targets = [sl.target for sl in plan.slots]
    vis_map = compute_targets_visibility(site, targets, night_bounds, step_minutes=10)

    ordered_slots = sorted(plan.slots, key=lambda sl: sl.start_utc)
    ref_vis = next((v for v in vis_map.values() if v.sample_times_utc), None)
    if ref_vis and ordered_slots:
        horizon_pts: list[float] = []
        for i, dt in enumerate(ref_vis.sample_times_utc):
            chosen_slot = ordered_slots[-1]
            for k, sl in enumerate(ordered_slots):
                if k + 1 < len(ordered_slots):
                    if dt < ordered_slots[k + 1].start_utc:
                        chosen_slot = sl
                        break
                else:
                    chosen_slot = sl
            slot_vis = vis_map.get(chosen_slot.target.id) or ref_vis
            az = slot_vis.sample_azimuths_deg[i] if i < len(slot_vis.sample_azimuths_deg) else 0.0
            h_alt = effective_min_altitude(site, az)
            horizon_pts.extend([x_of(dt), y_of(h_alt)])
        if len(horizon_pts) >= 4:
            drawing.add(
                PolyLine(
                    horizon_pts,
                    strokeColor=colors.HexColor("#475569"),
                    strokeWidth=1.1,
                )
            )

    for idx, slot in enumerate(plan.slots):
        col = palette[idx % len(palette)]
        # Bande semi-claire du créneau attribué
        sx0 = x_of(slot.start_utc)
        sx1 = x_of(slot.end_utc)
        drawing.add(
            Rect(
                sx0,
                mb + ph - 5,
                max(2.0, sx1 - sx0),
                5,
                fillColor=col,
                strokeColor=None,
            )
        )

        vis = vis_map.get(slot.target.id)
        if vis and vis.sample_times_utc:
            pts: list[float] = []
            for dt, alt in zip(
                vis.sample_times_utc,
                vis.sample_altitudes_deg,
                strict=True,
            ):
                if alt >= 0.0:
                    pts.extend([x_of(dt), y_of(alt)])
            if len(pts) >= 4:
                drawing.add(PolyLine(pts, strokeColor=col, strokeWidth=1.6))

        # Légende en 2 colonnes × N lignes (ne déborde pas même à 4 cibles) + pastille vectorielle
        col_idx = idx % 2
        row_idx = idx // 2
        lx = ml + 4 + col_idx * (pw / 2.0)
        ly = mb + ph + 4 + (legend_rows - 1 - row_idx) * 10.5
        drawing.add(Rect(lx, ly + 0.5, 6.0, 6.0, fillColor=col, strokeColor=None))
        drawing.add(
            String(
                lx + 9.0,
                ly,
                f"{slot.target.id} ({_fmt_local_hm(slot.start_utc, site.timezone)}-"
                f"{_fmt_local_hm(slot.end_utc, site.timezone)})",
                fontName=font_bold,
                fontSize=7.3,
                fillColor=col,
            )
        )

    _ = font_regular
    return drawing


def export_session_pdf(
    site: Site,
    rig: Rig,
    optics: OpticsSummary,
    night_bounds: NightBounds,
    moon: MoonSummary,
    plan: NightPlan,
    weather: WeatherForecast | None = None,
) -> bytes:
    """Génère une fiche de soirée imprimable au format PDF (ReportLab)."""
    font_regular, font_bold = _get_pdf_fonts()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"AstroPlan — Session {night_bounds.night_date.isoformat()}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "AstroTitle",
        parent=styles["Heading1"],
        fontName=font_bold,
        fontSize=15,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    h2_style = ParagraphStyle(
        "AstroH2",
        parent=styles["Heading2"],
        fontName=font_bold,
        fontSize=11,
        textColor=colors.HexColor("#1e3a8a"),
        spaceBefore=8,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "AstroBody",
        parent=styles["Normal"],
        fontName=font_regular,
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#1e293b"),
    )

    story: list[Any] = []
    story.append(
        Paragraph(
            f"AstroPlan — Fiche de session du {night_bounds.night_date.strftime('%d/%m/%Y')}",
            title_style,
        )
    )

    meta_rows = [
        [
            "Site d'observation",
            f"{site.name} ({site.latitude_deg:.4f}°, {site.longitude_deg:.4f}°) — "
            f"Bortle {site.bortle_class} — Alt. min utile {site.min_useful_altitude_deg:.0f}°",
        ],
        [
            "Matériel (Rig)",
            f"{rig.name} — {optics.effective_focal_length_mm:.0f} mm (f/{optics.f_ratio:.1f}) — "
            f"FOV {optics.fov_width_deg:.2f}° × {optics.fov_height_deg:.2f}° "
            f'({optics.pixel_scale_arcsec:.2f}"/px, {rig.sensor_type.value})',
        ],
        [
            "Fenêtre de nuit",
            f"{_fmt_local_hm(night_bounds.night_start_utc, site.timezone)} → "
            f"{_fmt_local_hm(night_bounds.night_end_utc, site.timezone)} ({site.timezone}, "
            f"{night_bounds.duration_minutes / 60.0:.1f} h, crépuscule "
            f"{night_bounds.effective_twilight_mode.value})",
        ],
        [
            "Lune",
            f"{moon.phase_name_fr} ({moon.illumination_pct:.0f} %) — "
            f"Lever : {_fmt_local_hm(moon.rise_utc, site.timezone)} / "
            f"Coucher : {_fmt_local_hm(moon.set_utc, site.timezone)} — "
            f"Alt. max {moon.max_altitude_deg:.0f}°",
        ],
    ]
    if weather is not None and weather.available:
        dew_txt = " — Risque de buée !" if weather.dew_risk_any else ""
        cloud_txt = (
            f"{weather.mean_cloud_cover_pct:.0f} %"
            if weather.mean_cloud_cover_pct is not None
            else "n/d"
        )
        wind_txt = f"{weather.max_wind_kmh:.0f} km/h" if weather.max_wind_kmh is not None else "n/d"
        extras: list[str] = []
        if weather.max_gusts_kmh is not None:
            extras.append(f"Rafales {weather.max_gusts_kmh:.0f} km/h")
        if rig.max_wind_kmh is not None:
            peak_wind = max(weather.max_gusts_kmh or 0.0, weather.max_wind_kmh or 0.0)
            if peak_wind > rig.max_wind_kmh:
                extras.append(f"Vent > limite rig ({rig.max_wind_kmh:.0f} km/h) !")
        if weather.seeing_hint_fr and weather.mean_jet_stream_kmh is not None:
            extras.append(
                f"Seeing {weather.seeing_hint_fr} (jet {weather.mean_jet_stream_kmh:.0f} km/h)"
            )
        if weather.focus_drift_risk and weather.temp_delta_c is not None:
            extras.append(f"ΔT {weather.temp_delta_c:.1f} °C (MAP à surveiller)")
        extra_txt = ("\n" + " — ".join(extras)) if extras else ""
        meta_rows.append(
            [
                "Météo nocturne",
                f"{weather.rating_fr} — Nuages moy. {cloud_txt} — Vent max {wind_txt}"
                f"{dew_txt}{extra_txt}",
            ]
        )
    meta_table = Table(meta_rows, colWidths=[38 * mm, 138 * mm])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
                ("FONTNAME", (0, 0), (-1, -1), font_regular),
                ("FONTNAME", (0, 0), (0, -1), font_bold),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 5 * mm))

    story.append(Paragraph("Courbes d'altitude & créneaux attribués", h2_style))
    story.append(_build_altitude_chart_drawing(site, night_bounds, moon, plan))
    story.append(Spacer(1, 4 * mm))

    story.append(
        Paragraph(
            f"Programme de la soirée ({len(plan.slots)} objet(s) — "
            f"couverture {plan.coverage_pct:.0f} % — score moyen {plan.total_score:.0f}/100)",
            h2_style,
        )
    )

    for idx, slot in enumerate(plan.slots, start=1):
        t = slot.target
        title_txt = f"{idx}. {t.id}"
        if t.common_name_fr:
            title_txt += f" — {t.common_name_fr}"
        kind = ", ".join(v for v in (t.object_type.value, t.constellation) if v)
        story.append(Paragraph(f"<b>{xml_escape(title_txt)}</b> ({xml_escape(kind)})", body_style))
        if t.description_fr:
            story.append(Paragraph(xml_escape(t.description_fr), body_style))

        has_custom_center = (
            slot.framing.center_ra_deg is not None and slot.framing.center_dec_deg is not None
        )
        coord_ra = (
            slot.framing.center_ra_deg
            if has_custom_center and slot.framing.center_ra_deg is not None
            else t.ra_deg
        )
        coord_dec = (
            slot.framing.center_dec_deg
            if has_custom_center and slot.framing.center_dec_deg is not None
            else t.dec_deg
        )
        slot_rows = [
            [
                "Créneau local",
                f"{_fmt_local_hm(slot.start_utc, site.timezone)} → "
                f"{_fmt_local_hm(slot.end_utc, site.timezone)} ({slot.duration_minutes:.0f} min)",
                "Altitude max / moy",
                f"{slot.max_altitude_deg:.0f}° / {slot.mean_altitude_deg:.0f}°",
            ],
            [
                "Centre cadrage J2000" if has_custom_center else "Coordonnées J2000",
                f"AD {format_ra_hms(coord_ra)} | Déc {format_dec_dms(coord_dec)}",
                "Culmination" if rig.category.value == "smart_telescope" else "Méridien (transit)",
                f"{_fmt_local_hm(slot.transit_utc, site.timezone)}"
                + (" (Flip dans le créneau)" if slot.meridian_flip_in_slot else ""),
            ],
            [
                "Cadrage / Mosaïque",
                f"{slot.framing.rows}×{slot.framing.cols} ({slot.framing.total_panels} pan., "
                f"angle ASIAIR {asiair_angle_deg(slot.framing.camera_pa_deg):.0f}°)",
                "Filtres conseillés",
                slot.filters.strategy_name,
            ],
        ]
        if slot.exposure is not None:
            slot_rows.append(
                [
                    "Pose conseillée",
                    f"{slot.exposure.total_hours:g} h au total".replace(".", ","),
                    "Déjà posé",
                    f"{slot.logged_hours:.1f} h".replace(".", ","),
                ]
            )
        stbl = Table(slot_rows, colWidths=[32 * mm, 64 * mm, 32 * mm, 48 * mm])
        stbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f8fafc")),
                    ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#f8fafc")),
                    ("FONTNAME", (0, 0), (-1, -1), font_regular),
                    ("FONTNAME", (0, 0), (0, -1), font_bold),
                    ("FONTNAME", (2, 0), (2, -1), font_bold),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5e1")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 2.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
                ]
            )
        )
        story.append(Spacer(1, 1.5 * mm))
        story.append(stbl)

        if slot.framing.total_panels > 1:
            p_rows = [["Panneau", "AD (J2000)", "Déc (J2000)", "Temps estimé"]]
            for panel in slot.framing.panels:
                p_rows.append(
                    [
                        panel.label,
                        format_ra_hms(panel.ra_deg),
                        format_dec_dms(panel.dec_deg),
                        f"{(slot.framing.minutes_per_panel or 0.0):.0f} min",
                    ]
                )
            ptbl = Table(p_rows, colWidths=[25 * mm, 55 * mm, 55 * mm, 41 * mm])
            ptbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                        ("FONTNAME", (0, 0), (-1, -1), font_regular),
                        ("FONTNAME", (0, 0), (-1, 0), font_bold),
                        ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5e1")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ]
                )
            )
            story.append(Spacer(1, 1.5 * mm))
            story.append(ptbl)

        if slot.warnings_fr:
            story.append(
                Paragraph(
                    "<i>Alertes : " + " | ".join(xml_escape(w) for w in slot.warnings_fr) + "</i>",
                    body_style,
                )
            )
        story.append(Spacer(1, 3.5 * mm))

    doc.build(story)
    return buf.getvalue()
