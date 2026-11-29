"""Scripts de preuve — Audit croisé AstroPlan (Claude Opus 5.5, lots L1–L7 & v0.10.2–v0.20.6) par Gemini.

Lecture seule : aucune modification du dépôt ni aucun appel réseau réel.
Usage : uv run python docs/audits/2026-11-29-preuves-claude/verify_backend_constats.py
"""

from __future__ import annotations

import asyncio
import io
import json
import tempfile
import zipfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import httpx
import numpy as np
import respx
from fastapi.testclient import TestClient

from astroplan.api.app import create_app
from astroplan.catalog.repository import get_default_catalog
from astroplan.cli import build_allowed_hosts
from astroplan.config import AppConfig
from astroplan.domain.astronomy import (
    compute_moon_ephemeris,
    compute_night_bounds,
    compute_targets_visibility,
)
from astroplan.domain.models import NightBounds, ObjectType, Site, TwilightMode
from astroplan.domain.night_summary import NightCategory, summarize_night
from astroplan.domain.requirements import estimate_requirements
from astroplan.domain.season import _month_visibility, compute_season
from astroplan.services.geocoding import GEOCODING_URL
from astroplan.services.weather import WeatherService
from astroplan.services.week_ahead import compute_week_ahead


def prove_m2_gps_leak() -> None:
    print("=== M2 : Fuite des coordonnées GPS dans backend.jsonl et logs.zip ===")
    with tempfile.TemporaryDirectory() as tmp:
        cfg = AppConfig.from_env(data_dir=Path(tmp))
        app = create_app(cfg, seed_starter=False)
        client = TestClient(app)

        horizon_120 = [{"azimuth_deg": float(i * 3), "altitude_deg": 18.5} for i in range(120)]
        site_payload = {
            "name": "Maison",
            "latitude_deg": 48.856614,
            "longitude_deg": 2.352222,
            "elevation_m": 42.0,
            "bortle_class": 6,
            "min_useful_altitude_deg": 20.0,
            "horizon_points": horizon_120,
        }
        assert client.post("/api/sites", json=site_payload).status_code == 201
        assert (
            client.post(
                "/api/sites",
                json={"name": "Chalet", "latitude_deg": "45.123456", "longitude_deg": "6.789123"},
            ).status_code
            == 201
        )

        zip_bytes = client.get("/api/system/logs/export").content
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            backend_log = zf.read("logs/backend.jsonl").decode("utf-8")
        app.state.container.diagnostics.close()

        print(f"Taille JSON horizon 120 pts : {len(json.dumps(site_payload))} car. (> 4000)")
        print(f"48.856614 présent en clair dans logs.zip : {'48.856614' in backend_log}")
        print(f"2.352222  présent en clair dans logs.zip : {'2.352222' in backend_log}")
        print(f"45.123456 (chaîne JSON) en clair dans logs.zip : {'45.123456' in backend_log}")
        print(f"6.789123  (chaîne JSON) en clair dans logs.zip : {'6.789123' in backend_log}")


def prove_m3_and_m1_planner_window() -> None:
    print("\n=== M3 (côté API) & m1 : Fenêtre dégagée périmée, datetime naïf, coverage_pct ===")
    with tempfile.TemporaryDirectory() as tmp:
        cfg = AppConfig.from_env(data_dir=Path(tmp))
        client = TestClient(create_app(cfg, seed_starter=True), raise_server_exceptions=False)
        site_id = client.get("/api/sites").json()[0]["id"]
        rig_id = client.get("/api/rigs").json()[0]["rig"]["id"]

        # M3 : clearWindow de la veille (24/12) envoyée avec night_date=25/12
        res_stale = client.post(
            "/api/planner/plan",
            json={
                "site_id": site_id,
                "rig_id": rig_id,
                "night_date": "2026-12-25",
                "target_count": 2,
                "window_start_utc": "2026-12-24T22:00:00Z",
                "window_end_utc": "2026-12-25T02:00:00Z",
            },
        )
        stale_data = res_stale.json()
        print(
            f"M3 fenêtre veille sur 25/12 -> plans={len(stale_data['plans'])}, "
            f"warnings={stale_data['warnings_fr']}"
        )

        # m1a : datetime naïf -> 500
        res_naive = client.post(
            "/api/planner/plan",
            json={
                "site_id": site_id,
                "rig_id": rig_id,
                "night_date": "2026-12-24",
                "target_count": 1,
                "window_start_utc": "2026-12-24T22:00:00",
                "window_end_utc": "2026-12-25T01:00:00",
            },
        )
        print(f"m1 window naïf -> HTTP {res_naive.status_code} ({res_naive.text[:40]})")

        # m1b : coverage_pct sur fenêtre 2h d'une nuit de 11h43
        res_win = client.post(
            "/api/planner/plan",
            json={
                "site_id": site_id,
                "rig_id": rig_id,
                "night_date": "2026-12-24",
                "target_count": 1,
                "min_slot_minutes": 60,
                "window_start_utc": "2026-12-24T22:00:00Z",
                "window_end_utc": "2026-12-25T00:00:00Z",
            },
        )
        d = res_win.json()
        nb_dur = d["night_bounds"]["duration_minutes"]
        slot_dur = d["plans"][0]["slots"][0]["duration_minutes"]
        cov = d["plans"][0]["coverage_pct"]
        print(
            f"m1 fenêtre 2h sur nuit {nb_dur:.1f} min -> slot={slot_dur:.1f} min, "
            f"coverage_pct={cov}% (ratio réel sur nuit={slot_dur / nb_dur * 100:.1f}%)"
        )


async def prove_m4_m3_i1_weather() -> None:
    print("\n=== M4, m3 & I1 : Fenêtre dégagée, DST automne, jour polaire, J+9 ===")
    with tempfile.TemporaryDirectory() as tmp:
        svc = WeatherService(cache_dir=Path(tmp))

        # M4a : nuit débutant à 18:31 UTC -> tranche 18:00 exclue -> 29 min perdues
        nb_short = NightBounds(
            night_date=date(2026, 11, 29),
            twilight_mode=TwilightMode.ASTRONOMICAL,
            effective_twilight_mode=TwilightMode.ASTRONOMICAL,
            night_start_utc=datetime(2026, 11, 29, 18, 31, tzinfo=UTC),
            night_end_utc=datetime(2026, 11, 29, 19, 35, tzinfo=UTC),
            duration_minutes=64.0,
        )
        fc_short = svc.parse_hourly(
            {
                "timezone": "UTC",
                "hourly": {
                    "time": ["2026-11-29T18:00", "2026-11-29T19:00", "2026-11-29T20:00"],
                    "cloud_cover": [0, 0, 100],
                },
            },
            nb_short,
            False,
            timezone="UTC",
        )
        print(
            f"M4a nuit claire 18:31->19:35 (64 min) -> hours={[h.time_local for h in fc_short.hours]}, "
            f"clear_window=({fc_short.clear_window_start_utc}, {fc_short.clear_window_end_utc})"
        )

        # M4b : nuit DST automne 24->25/10/2026 Europe/Paris (deux '02:00')
        paris = Site(name="Paris", latitude_deg=48.8566, longitude_deg=2.3522, timezone="Europe/Paris")
        nb_dst = compute_night_bounds(paris, date(2026, 10, 24), TwilightMode.ASTRONOMICAL)
        dst_times = [
            "2026-10-24T18:00", "2026-10-24T19:00", "2026-10-24T20:00", "2026-10-24T21:00",
            "2026-10-24T22:00", "2026-10-24T23:00", "2026-10-25T00:00", "2026-10-25T01:00",
            "2026-10-25T02:00", "2026-10-25T02:00",
            "2026-10-25T03:00", "2026-10-25T04:00", "2026-10-25T05:00", "2026-10-25T06:00",
            "2026-10-25T07:00",
        ]
        fc_dst = svc.parse_hourly(
            {"timezone": "Europe/Paris", "hourly": {"time": dst_times, "cloud_cover": [0] * len(dst_times)}},
            nb_dst,
            False,
            timezone="Europe/Paris",
        )
        assert fc_dst.clear_window_start_utc and fc_dst.clear_window_end_utc
        win_dur = (fc_dst.clear_window_end_utc - fc_dst.clear_window_start_utc).total_seconds() / 60.0
        print(
            f"M4b nuit DST 24/10/2026 (100% clair, {nb_dst.duration_minutes:.1f} min) -> "
            f"fenêtre trouvée={win_dur:.1f} min ({fc_dst.clear_window_start_utc.strftime('%H:%M')}->"
            f"{fc_dst.clear_window_end_utc.strftime('%H:%M')} UTC)"
        )

        # m3 : jour polaire Tromsø -> météo "Excellente" + élu best_night_date
        tromso = Site(name="Tromsø", latitude_deg=69.6492, longitude_deg=18.9553, timezone="Europe/Oslo")
        start = date(2026, 5, 19)
        times, clouds = [], []
        t0 = datetime(start.year, start.month, start.day)
        for h in range(8 * 24):
            cur = t0 + timedelta(hours=h)
            times.append(cur.strftime("%Y-%m-%dT%H:%M"))
            clouds.append(25 if cur.day <= 21 else 0)
        payload = {"timezone": "Europe/Oslo", "hourly": {"time": times, "cloud_cover": clouds}}

        async def fake_range(*_a: object, **_kw: object) -> tuple[dict[str, object], bool]:
            return payload, False

        svc_week = WeatherService(cache_dir=Path(tmp) / "w")
        svc_week.get_range_payload = fake_range  # type: ignore[method-assign]
        week = await compute_week_ahead(svc_week, tromso, start, TwilightMode.ASTRONOMICAL)
        best = next(n for n in week.nights if n.night_date == week.best_night_date)
        print(
            f"m3 Tromsø 19–25/05/2026 -> best_night_date={best.night_date} "
            f"(dark={best.night_bounds.duration_minutes} min, rating={best.rating_fr!r})"
        )

        # I1 : get_range_payload à J+9
        res_j9, _ = await svc.get_range_payload(paris, date.today() + timedelta(days=9), 8)
        print(f"I1 get_range_payload(J+9, days=8) -> payload={res_j9}")


def prove_m2_season() -> None:
    print("\n=== m2 : Saison favorable (surestimation minutes & biais décembre) ===")
    site = Site(name="Lyon", latitude_deg=45.764, longitude_deg=4.8357, min_useful_altitude_deg=20.0)
    cat = get_default_catalog()
    curated = cat.list_curated()

    m_vis, _, dur = _month_visibility(site, curated, 2026, 6, TwilightMode.ASTRONOMICAL)
    over_dur = int(np.sum(m_vis > dur + 1e-6))
    print(
        f"Juin 45.8°N (durée nuit={dur:.1f} min) : {over_dur}/{len(curated)} cibles ont "
        f"minutes > durée de la nuit (max={float(np.max(m_vis)):.1f} min, +{float(np.max(m_vis) - dur):.1f} min)"
    )

    nb_mar = compute_night_bounds(site, date(2026, 3, 15), TwilightMode.ASTRONOMICAL)
    oracle = compute_targets_visibility(site, curated[:100], nb_mar, step_minutes=1, include_samples=False)
    s_min, _, _ = _month_visibility(site, curated[:100], 2026, 3, TwilightMode.ASTRONOMICAL)
    diffs = [
        float(s_min[i]) - oracle[t.id].total_visible_minutes
        for i, t in enumerate(curated[:100])
        if oracle[t.id].total_visible_minutes > 0
    ]
    print(
        f"Mars (100 cibles vs oracle 1 min) : biais médian={np.median(diffs):+.1f} min, "
        f"max={np.max(diffs):+.1f} min"
    )

    seasons = compute_season(site, curated, 2026, TwilightMode.ASTRONOMICAL)
    t_cat = cat.get("NGC6543")
    assert t_cat is not None
    best_m = seasons["NGC6543"].best_month
    assert best_m is not None
    _, alt_best, _ = _month_visibility(site, [t_cat], 2026, best_m, TwilightMode.ASTRONOMICAL)
    _, alt_jul, _ = _month_visibility(site, [t_cat], 2026, 7, TwilightMode.ASTRONOMICAL)
    dec_n = sum(1 for s in seasons.values() if s.best_month == 12)
    jun_n = sum(1 for s in seasons.values() if s.best_month == 6)
    print(
        f"NGC6543 (Œil de Chat) -> best_month={best_m} (alt_max={alt_best[0]:.1f}°) "
        f"vs juillet (alt_max={alt_jul[0]:.1f}°)"
    )
    print(f"Distribution best_month sur {len(seasons)} curées : décembre={dec_n}, juin={jun_n}")


def prove_m4_night_summary() -> None:
    print("\n=== m4 : Synthèse lunaire (PARTIAL à 0 min sans Lune & absence de MIX) ===")
    site = Site(name="Paris", latitude_deg=48.8566, longitude_deg=2.3522, timezone="Europe/Paris")
    for d in (date(2026, 7, 6), date(2026, 7, 7)):
        nb = compute_night_bounds(site, d, TwilightMode.ASTRONOMICAL)
        s = summarize_night(nb, compute_moon_ephemeris(site, nb))
        print(
            f"Paris {d} : category={s.category.value}, illum={s.illumination_pct}%, "
            f"moon_free={s.moon_free_dark_minutes} min, headline={s.headline_fr!r}"
        )
    nb_nl = compute_night_bounds(site, date(2026, 12, 9), TwilightMode.ASTRONOMICAL)
    s_nl = summarize_night(nb_nl, compute_moon_ephemeris(site, nb_nl))
    print(
        f"Nouvelle Lune {nb_nl.night_date} : MIX dans favored={ObjectType.MIX in s_nl.favored_types}, "
        f"discouraged={ObjectType.MIX in s_nl.discouraged_types}"
    )


def prove_m6_m8_i4() -> None:
    print("\n=== m6 (géocodage 500), m8 (CLI .local.local), I4 (M31 min_sky) ===")
    with tempfile.TemporaryDirectory() as tmp:
        cfg = AppConfig.from_env(data_dir=Path(tmp))
        client = TestClient(create_app(cfg, seed_starter=False), raise_server_exceptions=False)
        with respx.mock:
            respx.get(GEOCODING_URL).mock(return_value=httpx.Response(200, json=["invalide"]))
            r1 = client.get("/api/sites/geocode", params={"q": "Lyon"})
        with respx.mock:
            respx.get(GEOCODING_URL).mock(
                return_value=httpx.Response(
                    200, json={"results": [{"name": "X", "latitude": "bad", "longitude": 4.0}]}
                )
            )
            r2 = client.get("/api/sites/geocode", params={"q": "Lyon"})
        print(f"m6 géocodage JSON liste -> HTTP {r1.status_code} | latitude texte -> HTTP {r2.status_code}")

    hosts_mac = build_allowed_hosts(
        "0.0.0.0", [], detect_lan_ip=lambda: "192.168.1.10", hostname="MacBook-Pro.local"
    )
    print(f"m8 macOS hostname .local -> {hosts_mac}")

    m31 = get_default_catalog().get("M31")
    m51 = get_default_catalog().get("M51")
    assert m31 and m51
    print(
        f"I4 M31 (mag={m31.magnitude}, sb={m31.surface_brightness}) -> {estimate_requirements(m31).min_sky.value} "
        f"(Bortle <= {estimate_requirements(m31).max_bortle}) | "
        f"M51 (mag={m51.magnitude}, sb={m51.surface_brightness}) -> {estimate_requirements(m51).min_sky.value}"
    )


if __name__ == "__main__":
    prove_m2_gps_leak()
    prove_m3_and_m1_planner_window()
    asyncio.run(prove_m4_m3_i1_weather())
    prove_m2_season()
    prove_m4_night_summary()
    prove_m6_m8_i4()
