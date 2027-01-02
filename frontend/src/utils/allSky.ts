import type { Site } from "../types/astro";
import { rawHorizonAt } from "../components/AltitudeChart";

export interface PolarXY {
  x: number;
  y: number;
}

/**
 * Projection polaire azimutale équidistante vue vers le ciel :
 * - Zénith (90°) au centre `(cx, cy)`, Horizon (0°) sur le cercle de rayon `radius`.
 * - Nord (0°) en haut, Sud (180°) en bas, Est (90°) à gauche, Ouest (270°) à droite.
 */
export function polarPoint(
  altDeg: number,
  azDeg: number,
  cx: number,
  cy: number,
  radius: number,
): PolarXY {
  const clampedAlt = Math.max(0, Math.min(90, altDeg));
  const r = radius * (1 - clampedAlt / 90);
  const azRad = (azDeg * Math.PI) / 180;
  return {
    x: cx - r * Math.sin(azRad),
    y: cy - r * Math.cos(azRad),
  };
}

/**
 * Construit le chemin SVG (`fillRule="evenodd"`) du masque d'horizon 360° réel :
 * anneau entre le bord extérieur (altitude 0°) et la silhouette d'obstacles `rawHorizonAt`.
 */
export function buildHorizonMaskPath(
  site: Site,
  cx: number,
  cy: number,
  radius: number,
  stepDeg = 2,
): { maskPath: string; outlinePath: string; maxObstacleDeg: number } {
  const outerPts: string[] = [];
  const innerPts: string[] = [];
  let maxObstacleDeg = 0;

  for (let az = 0; az < 360; az += stepDeg) {
    const pOut = polarPoint(0, az, cx, cy, radius);
    outerPts.push(`${pOut.x.toFixed(1)},${pOut.y.toFixed(1)}`);

    const obsAlt = Math.max(0, Math.min(89, rawHorizonAt(site, az)));
    if (obsAlt > maxObstacleDeg) maxObstacleDeg = obsAlt;
    const pIn = polarPoint(obsAlt, az, cx, cy, radius);
    innerPts.push(`${pIn.x.toFixed(1)},${pIn.y.toFixed(1)}`);
  }

  const outerRing = `M ${outerPts[0]} L ${outerPts.slice(1).join(" L ")} Z`;
  const innerRing = `M ${innerPts[0]} L ${innerPts.slice(1).join(" L ")} Z`;
  return {
    maskPath: `${outerRing} ${innerRing}`,
    outlinePath: innerRing,
    maxObstacleDeg,
  };
}

/** Interpolation linéaire d'un angle en degrés [0, 360[ en prenant le chemin le plus court. */
export function interpolateAzimuthDeg(az0: number, az1: number, frac: number): number {
  let delta = ((az1 - az0 + 540) % 360) - 180;
  if (delta < -180) delta += 360;
  return (((az0 + delta * frac) % 360) + 360) % 360;
}

/** Interpole `(altDeg, azDeg)` à l'instant `targetMs` sur une série temporelle échantillonnée. */
export function interpolateAltAz(
  timesIso: string[],
  altsDeg: number[],
  azsDeg: number[] | undefined,
  targetMs: number,
): { altDeg: number; azDeg: number } | null {
  if (!timesIso.length || !azsDeg?.length || timesIso.length !== altsDeg.length) return null;
  const n = Math.min(timesIso.length, azsDeg.length);
  const ts = timesIso.slice(0, n).map((t) => Date.parse(t));
  if (n === 1 || targetMs <= ts[0]) return { altDeg: altsDeg[0], azDeg: azsDeg[0] };
  if (targetMs >= ts[n - 1]) return { altDeg: altsDeg[n - 1], azDeg: azsDeg[n - 1] };

  for (let i = 0; i < n - 1; i++) {
    if (targetMs >= ts[i] && targetMs <= ts[i + 1]) {
      const span = ts[i + 1] - ts[i] || 1;
      const frac = (targetMs - ts[i]) / span;
      return {
        altDeg: altsDeg[i] + frac * (altsDeg[i + 1] - altsDeg[i]),
        azDeg: interpolateAzimuthDeg(azsDeg[i], azsDeg[i + 1], frac),
      };
    }
  }
  return null;
}

/** Découpe une série `(time, alt, az)` en tronçons au-dessus de l'horizon (`alt >= 0`). */
export function aboveHorizonRuns(
  timesIso: string[],
  altsDeg: number[],
  azsDeg: number[] | undefined,
  windowMs?: [number, number],
): Array<Array<{ altDeg: number; azDeg: number }>> {
  if (!timesIso.length || !azsDeg?.length) return [];
  const n = Math.min(timesIso.length, altsDeg.length, azsDeg.length);
  const runs: Array<Array<{ altDeg: number; azDeg: number }>> = [];
  let current: Array<{ altDeg: number; azDeg: number }> = [];

  const pushPoint = (altDeg: number, azDeg: number) => {
    if (altDeg >= 0) {
      current.push({ altDeg, azDeg });
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  };

  if (windowMs) {
    const [wStart, wEnd] = windowMs;
    const pStart = interpolateAltAz(timesIso, altsDeg, azsDeg, wStart);
    if (pStart) pushPoint(pStart.altDeg, pStart.azDeg);
    for (let i = 0; i < n; i++) {
      const ms = Date.parse(timesIso[i]);
      if (ms > wStart && ms < wEnd) pushPoint(altsDeg[i], azsDeg[i]);
    }
    const pEnd = interpolateAltAz(timesIso, altsDeg, azsDeg, wEnd);
    if (pEnd) pushPoint(pEnd.altDeg, pEnd.azDeg);
  } else {
    for (let i = 0; i < n; i++) {
      pushPoint(altsDeg[i], azsDeg[i]);
    }
  }

  if (current.length > 0) runs.push(current);
  return runs.filter((r) => r.length >= 2);
}
