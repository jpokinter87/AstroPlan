"""Vérification indépendante de la précision astronomique (backend + frontend skyPosition.ts) vs Astropy.

Exécution depuis la racine du dépôt :
    uv run --extra dev python docs/audits/2026-12-19-preuves/04_astro_accuracy_vs_astropy.py
"""

from __future__ import annotations

import json
import math
import subprocess
from datetime import UTC, date, datetime, timedelta

import astropy.units as u
import numpy as np
from astropy.coordinates import AltAz, EarthLocation, SkyCoord, get_body
from astropy.time import Time

from astroplan.domain.astronomy import compute_night_bounds, compute_targets_visibility
from astroplan.domain.models import ObjectType, Site, Target


def angular_sep_deg(alt1: float, az1: float, alt2: float, az2: float) -> float:
    a1, a2 = math.radians(alt1), math.radians(alt2)
    dz = math.radians(az1 - az2)
    c = math.sin(a1) * math.sin(a2) + math.cos(a1) * math.cos(a2) * math.cos(dz)
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def check_backend() -> None:
    print("=== 1. Backend compute_targets_visibility vs Astropy AltAz ===")
    site = Site(
        id="lyon",
        name="Lyon",
        latitude_deg=45.75,
        longitude_deg=4.85,
        elevation_m=200.0,
        bortle_class=4,
    )
    loc = EarthLocation(lat=45.75 * u.deg, lon=4.85 * u.deg, height=200 * u.m)
    targets = [
        Target(
            id=f"T_{ra}_{dec}",
            common_name_fr="",
            object_type=ObjectType.G,
            ra_deg=float(ra),
            dec_deg=float(dec),
            major_axis_arcmin=10.0,
            minor_axis_arcmin=10.0,
        )
        for ra in range(0, 360, 30)
        for dec in (-30, 0, 30, 60)
    ]

    d_alt_no, d_az_no, d_alt_std_20 = [], [], []
    for dt in (date(2026, 3, 20), date(2026, 6, 21), date(2026, 9, 22), date(2026, 12, 21)):
        bounds = compute_night_bounds(site, dt)
        vis_map = compute_targets_visibility(site, targets, bounds, step_minutes=60.0)
        sample_dts = next(iter(vis_map.values())).sample_times_utc
        times = Time(sample_dts, scale="utc")
        coords = SkyCoord(
            ra=[t.ra_deg for t in targets] * u.deg,
            dec=[t.dec_deg for t in targets] * u.deg,
            frame="icrs",
        )
        for t_idx in range(len(times)):
            aa_no = coords.transform_to(AltAz(obstime=times[t_idx], location=loc, pressure=0 * u.hPa))
            aa_std = coords.transform_to(
                AltAz(obstime=times[t_idx], location=loc, pressure=1013.25 * u.hPa, temperature=10 * u.deg_C)
            )
            for i, tgt in enumerate(targets):
                v = vis_map[tgt.id]
                alt_got = v.sample_altitudes_deg[t_idx]
                az_got = v.sample_azimuths_deg[t_idx]
                alt_ref = float(aa_no.alt.deg[i])
                az_ref = float(aa_no.az.deg[i])
                d_alt_no.append(abs(alt_got - alt_ref))
                if alt_ref < 85.0:
                    d_az_no.append(abs((az_got - az_ref + 180.0) % 360.0 - 180.0))
                if alt_ref >= 20.0:
                    d_alt_std_20.append(abs(alt_got - float(aa_std.alt.deg[i])))

    print(
        f"  Sans réfraction ({len(d_alt_no)} pts, arrondi API 0.01° inclus) : "
        f"Δalt méd={np.median(d_alt_no):.4f}° ({np.median(d_alt_no)*3600:.1f}\") "
        f"max={np.max(d_alt_no):.4f}° ({np.max(d_alt_no)*3600:.1f}\") | "
        f"Δaz méd={np.median(d_az_no):.4f}° max={np.max(d_az_no):.4f}°"
    )
    print(
        f"  Avec réfraction standard (alt >= 20°, {len(d_alt_std_20)} pts) : "
        f"Δalt méd={np.median(d_alt_std_20)*60:.2f}′ max={np.max(d_alt_std_20)*60:.2f}′"
    )


def check_client_sky_position() -> None:
    print("\n=== 2. Client skyPosition.ts (Soleil, Lune, Polaire) vs Astropy ===")
    sites = [
        ("Lyon 45.75°N", 45.75, 4.85),
        ("Oslo 59.9°N", 59.91, 10.75),
        ("Sydney 33.9°S", -33.87, 151.21),
    ]
    base = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    samples = [
        {
            "site": name,
            "lat": lat,
            "lon": lon,
            "iso": (base + timedelta(days=day, hours=(day * 7) % 24)).isoformat(),
        }
        for day in range(0, 365, 5)
        for name, lat, lon in sites
    ]

    js_driver = r"""
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { transformSync } = await import(
  pathToFileURL(path.resolve('frontend/node_modules/esbuild/lib/main.js')).href
);

const tsSrc = fs.readFileSync(path.resolve('frontend/src/utils/skyPosition.ts'), 'utf8');
const { code } = transformSync(tsSrc, { loader: 'ts', format: 'esm' });
const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const samples = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = samples.map((s) => {
  const d = new Date(s.iso);
  return {
    sun: mod.sunPosition(d, s.lat, s.lon),
    moon: mod.moonPosition(d, s.lat, s.lon),
    polaris: mod.polarisPosition(d, s.lat, s.lon),
  };
});
process.stdout.write(JSON.stringify(out));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_driver],
        input=json.dumps(samples),
        text=True,
        capture_output=True,
        check=True,
    )
    js_results = json.loads(proc.stdout)
    polaris = SkyCoord(ra=37.95456 * u.deg, dec=89.26411 * u.deg, frame="icrs")

    errs: dict[str, list[float]] = {
        k: []
        for k in (
            "sun_alt", "sun_az", "sun_sep",
            "moon_alt", "moon_az", "moon_sep",
            "polaris_alt", "polaris_az", "polaris_sep",
        )
    }
    for s, js_r in zip(samples, js_results, strict=True):
        loc = EarthLocation(lat=s["lat"] * u.deg, lon=s["lon"] * u.deg, height=0 * u.m)
        t = Time(datetime.fromisoformat(s["iso"]), scale="utc")
        frame = AltAz(obstime=t, location=loc, pressure=0 * u.hPa)
        for key, ref, got in (
            ("sun", get_body("sun", t, loc).transform_to(frame), js_r["sun"]),
            ("moon", get_body("moon", t, loc).transform_to(frame), js_r["moon"]),
            ("polaris", polaris.transform_to(frame), js_r["polaris"]),
        ):
            if float(ref.alt.deg) < 5.0:
                continue
            errs[f"{key}_alt"].append(abs(got["altDeg"] - float(ref.alt.deg)))
            errs[f"{key}_az"].append(abs((got["azDeg"] - float(ref.az.deg) + 180.0) % 360.0 - 180.0))
            errs[f"{key}_sep"].append(
                angular_sep_deg(got["altDeg"], got["azDeg"], float(ref.alt.deg), float(ref.az.deg))
            )

    for key, label in (("sun", "Soleil"), ("moon", "Lune"), ("polaris", "Polaire")):
        n = len(errs[f"{key}_sep"])
        print(
            f"  {label:7s} (n={n:3d}, alt>=5°) : "
            f"Δalt méd={np.median(errs[f'{key}_alt']):.3f}° max={np.max(errs[f'{key}_alt']):.3f}° | "
            f"Δaz méd={np.median(errs[f'{key}_az']):.3f}° max={np.max(errs[f'{key}_az']):.3f}° | "
            f"sep méd={np.median(errs[f'{key}_sep']):.3f}° max={np.max(errs[f'{key}_sep']):.3f}°"
        )


if __name__ == "__main__":
    check_backend()
    check_client_sky_position()
