/**
 * Simplification d'un horizon : médiane glissante (efface les pics et creux isolés de 1-2°, dus au
 * tremblement de la main ou au bruit, sans adoucir les vraies marches), puis Ramer-Douglas-Peucker.
 */
import type { HorizonPoint } from "../types/astro";
import { simplifyHorizonRdp } from "./panoramaHorizon";

/** Demi-largeur de la médiane (degrés) : fenêtre de 5°. */
export const MEDIAN_HALF_WIDTH_DEG = 2;

/**
 * Médiane glissante de demi-largeur `half`. En circulaire, la fenêtre fait le tour ; sinon elle se
 * réduit symétriquement aux bords, qui gardent ainsi leur valeur.
 */
export function medianFilter(values: readonly number[], half: number, circular: boolean): number[] {
  const n = values.length;
  return values.map((_, i) => {
    const h = circular ? Math.min(half, Math.floor((n - 1) / 2)) : Math.min(half, i, n - 1 - i);
    const window: number[] = [];
    for (let k = -h; k <= h; k++) window.push(values[(i + k + n) % n]);
    return window.sort((a, b) => a - b)[h];
  });
}

/** Hauteur interpolée linéairement, en boucle sur 360° (comme `horizon_altitude_at` côté moteur). */
function altitudeAt(sorted: readonly HorizonPoint[], az: number): number {
  const last = sorted[sorted.length - 1];
  const ext = [
    { azimuth_deg: last.azimuth_deg - 360, altitude_deg: last.altitude_deg },
    ...sorted,
    { azimuth_deg: sorted[0].azimuth_deg + 360, altitude_deg: sorted[0].altitude_deg },
  ];
  for (let i = 1; i < ext.length; i++) {
    const a = ext[i - 1];
    const b = ext[i];
    if (az <= b.azimuth_deg) {
      const span = b.azimuth_deg - a.azimuth_deg;
      return span > 0 ? a.altitude_deg + ((b.altitude_deg - a.altitude_deg) * (az - a.azimuth_deg)) / span : b.altitude_deg;
    }
  }
  return last.altitude_deg;
}

/**
 * Horizon complet ré-échantillonné degré par degré, filtré, arrondi à 0,5° puis simplifié avec la
 * tolérance `epsilonDeg`. Moins de 3 points : rendu tel quel.
 */
export function simplifyHorizon(points: readonly HorizonPoint[], epsilonDeg: number): HorizonPoint[] {
  if (points.length < 3) return [...points];
  const sorted = [...points]
    .map((p) => ({ azimuth_deg: ((p.azimuth_deg % 360) + 360) % 360, altitude_deg: p.altitude_deg }))
    .sort((a, b) => a.azimuth_deg - b.azimuth_deg);
  const dense: number[] = [];
  for (let az = 0; az < 360; az++) dense.push(altitudeAt(sorted, az));
  const filtered = medianFilter(dense, MEDIAN_HALF_WIDTH_DEG, true).map(
    (alt) => Math.round(Math.min(90, Math.max(0, alt)) * 2) / 2,
  );
  // Boucle fermée à 360° pour que la jonction 359°→0° reste fidèle, puis retrait du doublon.
  const closed = [...filtered, filtered[0]].map((altitude_deg, azimuth_deg) => ({ azimuth_deg, altitude_deg }));
  return simplifyHorizonRdp(closed, epsilonDeg).filter((p) => p.azimuth_deg < 360);
}
