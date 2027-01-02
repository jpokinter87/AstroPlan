import { nearestSampleIndex, rawHorizonAt } from "@shared/components/AltitudeChart";
import type {
  MoonSummary,
  PlannedSlot,
  Site,
  TargetVisibility,
  WeatherHour,
} from "@shared/types/astro";
import { formatCardinal } from "@shared/utils/format";
import { cloudCoverAt } from "@shared/utils/liveNight";

export interface ChartCurve {
  id: string;
  label: string;
  visibility: TargetVisibility;
}

/** Cible suivie à l'instant `ms` : celle du créneau en cours (comme la courbe du PC). */
export function activeCurveAt(
  curves: ChartCurve[],
  slots: PlannedSlot[],
  ms: number,
): ChartCurve | null {
  const ref = curves.find((c) => c.visibility.sample_times_utc.length > 1) ?? null;
  if (!ref || curves.length === 1 || slots.length === 0) return ref;
  const ordered = [...slots].sort((a, b) => Date.parse(a.start_utc) - Date.parse(b.start_utc));
  let chosen = ordered[ordered.length - 1];
  for (let k = 0; k < ordered.length; k++) {
    const nextStart = k + 1 < ordered.length ? Date.parse(ordered[k + 1].start_utc) : Infinity;
    if (ms < nextStart) {
      chosen = ordered[k];
      break;
    }
  }
  return curves.find((c) => c.id === chosen.target.id) ?? ref;
}

/** Ce que l'encart affiche sous le doigt. */
export interface Readout {
  iso: string;
  curve: ChartCurve;
  altDeg: number;
  azDeg: number;
  obstacleDeg: number;
  horizonDeg: number;
  moonAltDeg: number | null;
  cloudPct: number | null;
}

export function readoutAt(
  site: Site,
  moon: MoonSummary,
  curves: ChartCurve[],
  slots: PlannedSlot[],
  ms: number,
  weatherHours?: WeatherHour[],
): Readout | null {
  const curve = activeCurveAt(curves, slots, ms);
  if (!curve) return null;
  const v = curve.visibility;
  const i = nearestSampleIndex(v.sample_times_utc, ms);
  const azDeg = v.sample_azimuths_deg[i] ?? 0;
  const obstacleDeg = rawHorizonAt(site, azDeg);
  const m = moon.sample_times_utc.length > 0 ? nearestSampleIndex(moon.sample_times_utc, ms) : -1;
  const moonAlt = m >= 0 ? (moon.sample_altitudes_deg[m] ?? -10) : -10;
  const iso = v.sample_times_utc[i];
  const sampleMs = Date.parse(iso);
  return {
    iso,
    curve,
    altDeg: v.sample_altitudes_deg[i] ?? -10,
    azDeg,
    obstacleDeg,
    horizonDeg: Math.max(obstacleDeg, site.min_useful_altitude_deg),
    moonAltDeg: moonAlt >= 0 ? moonAlt : null,
    cloudPct: cloudCoverAt(weatherHours, Number.isFinite(sampleMs) ? sampleMs : ms),
  };
}

/** Ligne « obstacle / plancher » de l'encart, mêmes règles que l'infobulle du PC. */
export function horizonText(site: Site, r: Readout): string {
  const card = formatCardinal(r.azDeg);
  const floor = site.min_useful_altitude_deg.toFixed(0);
  if (site.horizon_points.length === 0) return `Plancher ${floor}°`;
  if (r.obstacleDeg > site.min_useful_altitude_deg) {
    const margin = Math.round(r.altDeg - r.obstacleDeg);
    return `Obstacle au ${card} ${r.obstacleDeg.toFixed(0)}° (marge ${margin >= 0 ? "+" : ""}${margin}°)`;
  }
  return `Horizon au ${card} : plancher ${floor}° (obstacle ${r.obstacleDeg.toFixed(0)}°)`;
}
