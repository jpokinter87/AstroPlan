/**
 * Relevé d'horizon au viseur : références de calage, profil tracé degré par degré, fermeture du
 * tour (dérive répartie selon l'angle parcouru), simplification et fusion avec l'horizon du site.
 */
import type { HorizonPoint } from "@shared/types/astro";
import { MEDIAN_HALF_WIDTH_DEG, medianFilter } from "@shared/utils/horizonSimplify";
import { simplifyHorizonRdp } from "@shared/utils/panoramaHorizon";
import { moonPosition, normAzDeg, polarisPosition, sunPosition, type AltAz } from "@shared/utils/skyPosition";
import { azDiffDeg, type Pointing } from "./pointing";

const MIN_TARGET_ALT_DEG = 2;
const POLARIS_SUN_BELOW_DEG = -6;
const SHADOW_SUN_ABOVE_DEG = 10;
/**
 * Au-delà, le téléphone vise trop haut ou trop bas : l'azimut n'a plus de sens. 85° et non 70° :
 * un arbre ou un toit à quelques mètres dépasse 70° (essais du 19/12, profil tronqué à 70°).
 */
export const TILT_LIMIT_DEG = 85;
/** Tolérance « Équilibrée », comme le panorama et le bouton « Simplifier ». */
const SIMPLIFY_EPSILON_DEG = 1.5;
/** Trou d'un trait comblé au plus (degrés) ; au-delà, le secteur reste non couvert. */
const MAX_FILLED_GAP_DEG = 3;
/** Au-delà (geste brusque), une lecture n'est pas tracée : valeur à régler sur le terrain. */
export const MAX_TRACE_SPEED_DEG_PER_S = 40;

/** Vitesse angulaire entre deux visées (l'écart d'azimut compte pour cos(hauteur)). */
export function angularSpeedDegPerS(a: Pointing, b: Pointing, dtMs: number): number {
  const cosAlt = Math.cos(((a.altDeg + b.altDeg) / 2) * (Math.PI / 180));
  const arc = Math.hypot(azDiffDeg(b.azDeg, a.azDeg) * cosAlt, b.altDeg - a.altDeg);
  return dtMs > 0 ? (arc * 1000) / dtMs : Infinity;
}

export type ReferenceKind = "moon" | "polaris" | "shadow";

export interface Reference {
  kind: ReferenceKind;
  /** Direction à viser au moment du calage. */
  target: AltAz;
}

/**
 * Astres utilisables pour caler l'azimut (le repère connu, saisi à la main, l'est toujours).
 * Ombre : on vise le haut de l'ombre de sa tête, soit la direction opposée au Soleil.
 */
export function usableReferences(latDeg: number, lonDeg: number, date: Date): Reference[] {
  const refs: Reference[] = [];
  const moon = moonPosition(date, latDeg, lonDeg);
  if (moon.altDeg > MIN_TARGET_ALT_DEG) refs.push({ kind: "moon", target: moon });
  const sun = sunPosition(date, latDeg, lonDeg);
  const polaris = polarisPosition(date, latDeg, lonDeg);
  if (sun.altDeg < POLARIS_SUN_BELOW_DEG && polaris.altDeg > MIN_TARGET_ALT_DEG) {
    refs.push({ kind: "polaris", target: polaris });
  }
  if (sun.altDeg > SHADOW_SUN_ABOVE_DEG) {
    refs.push({ kind: "shadow", target: { azDeg: normAzDeg(sun.azDeg + 180), altDeg: -sun.altDeg } });
  }
  return refs;
}

export interface SweepReading extends Pointing {
  /** Numéro du trait (tracé démarré) : un degré retracé dans un nouveau trait remplace l'ancien. */
  stroke: number;
  /** Angle parcouru depuis le calage au moment de la lecture. */
  travelDeg: number;
}

export interface Sweep {
  readings: readonly SweepReading[];
  travelDeg: number;
  lastAzDeg: number | null;
  /** Écart de fermeture, réparti sur l'angle parcouru entre `fromTravelDeg` et `travelDeg`. */
  closure: { errorDeg: number; fromTravelDeg: number; travelDeg: number } | null;
}

export const emptySweep: Sweep = { readings: [], travelDeg: 0, lastAzDeg: null, closure: null };

/**
 * Prend une visée (azimut calé). `stroke` : numéro du trait en cours, `null` hors tracé (la
 * rotation compte quand même dans l'angle parcouru, qui sert à répartir l'écart de fermeture).
 */
export function addReading(sweep: Sweep, p: Pointing, stroke: number | null): Sweep {
  if (Math.abs(p.altDeg) > TILT_LIMIT_DEG) return sweep;
  const travelDeg = sweep.lastAzDeg === null ? sweep.travelDeg : sweep.travelDeg + Math.abs(azDiffDeg(p.azDeg, sweep.lastAzDeg));
  const readings =
    stroke === null ? sweep.readings : [...sweep.readings, { azDeg: p.azDeg, altDeg: p.altDeg, stroke, travelDeg }];
  return { ...sweep, readings, travelDeg, lastAzDeg: p.azDeg };
}

/**
 * Écart en revisant le point de départ du tracé (sa première lecture), sans astre : azimut visé −
 * azimut lu au départ, et de même pour la hauteur. `null` si rien n'a été tracé.
 */
export function startGap(sweep: Sweep, aimed: Pointing): { errorDeg: number; altGapDeg: number } | null {
  const start = sweep.readings[0];
  if (!start) return null;
  return { errorDeg: azDiffDeg(aimed.azDeg, start.azDeg), altGapDeg: aimed.altDeg - start.altDeg };
}

/** Écart mesuré au point de départ du tracé : réparti sur l'angle parcouru depuis ce point. */
export function closeLoop(sweep: Sweep, errorDeg: number): Sweep {
  const fromTravelDeg = sweep.readings[0]?.travelDeg ?? 0;
  return { ...sweep, closure: { errorDeg, fromTravelDeg, travelDeg: sweep.travelDeg } };
}

/** Hauteur par degré d'azimut entier (degré d couvre [d − 0,5 ; d + 0,5[), fermeture appliquée. */
export function sweepProfile(sweep: Sweep): Map<number, number> {
  const bins = new Map<number, { altDeg: number; stroke: number }>();
  const put = (bin: number, altDeg: number, stroke: number) => {
    const cur = bins.get(bin);
    bins.set(bin, cur && cur.stroke === stroke && cur.altDeg > altDeg ? cur : { altDeg, stroke });
  };
  const c = sweep.closure;
  let prev: { bin: number; altDeg: number; stroke: number } | null = null;
  for (const r of sweep.readings) {
    const span = c ? c.travelDeg - c.fromTravelDeg : 0;
    const shift = c && span > 0 ? (c.errorDeg * Math.max(0, r.travelDeg - c.fromTravelDeg)) / span : 0;
    const bin = Math.round(normAzDeg(r.azDeg - shift)) % 360;
    // Petit saut dans un même trait (lectures écartées) : degrés intermédiaires à la plus haute
    // des deux hauteurs, par prudence.
    const step = prev && prev.stroke === r.stroke ? Math.round(azDiffDeg(bin, prev.bin)) : 0;
    if (prev && Math.abs(step) >= 2 && Math.abs(step) <= MAX_FILLED_GAP_DEG + 1) {
      for (let k = 1; k < Math.abs(step); k++) {
        put((prev.bin + Math.sign(step) * k + 360) % 360, Math.max(prev.altDeg, r.altDeg), r.stroke);
      }
    }
    put(bin, r.altDeg, r.stroke);
    prev = { bin, altDeg: r.altDeg, stroke: r.stroke };
  }
  return new Map([...bins].map(([bin, v]) => [bin, v.altDeg]));
}

/**
 * Points d'horizon des degrés couverts : à-coups de tremblement filtrés (médiane sur 5°),
 * arrondis à 0,5°, dans [0, 90], puis simplifiés.
 */
export function finishSweep(sweep: Sweep): { points: HorizonPoint[]; coveredDegrees: number[] } {
  const profile = sweepProfile(sweep);
  const covered = [...profile.keys()].sort((a, b) => a - b);
  const points: HorizonPoint[] = [];
  // Secteurs d'un seul tenant, chacun simplifié à part (ses bords restent exacts).
  const starts = covered.length === 360 ? [0] : covered.filter((d) => !profile.has((d + 359) % 360));
  for (const start of starts) {
    const alts: number[] = [];
    for (let k = 0; k < 360 && profile.has((start + k) % 360); k++) alts.push(profile.get((start + k) % 360)!);
    const run = medianFilter(alts, MEDIAN_HALF_WIDTH_DEG, alts.length === 360).map((alt, k) => ({
      azimuth_deg: start + k,
      altitude_deg: Math.round(Math.min(90, Math.max(0, alt)) * 2) / 2,
    }));
    for (const p of simplifyHorizonRdp(run, SIMPLIFY_EPSILON_DEG)) {
      points.push({ azimuth_deg: p.azimuth_deg % 360, altitude_deg: p.altitude_deg });
    }
  }
  return { points: points.sort((a, b) => a.azimuth_deg - b.azimuth_deg), coveredDegrees: covered };
}

/** Remplace, dans l'horizon du site, les seuls points dont l'azimut a été parcouru. */
export function mergeHorizon(
  old: readonly HorizonPoint[],
  fresh: readonly HorizonPoint[],
  coveredDegrees: readonly number[],
): HorizonPoint[] {
  const covered = new Set(coveredDegrees);
  return [...old.filter((p) => !covered.has(Math.round(normAzDeg(p.azimuth_deg)) % 360)), ...fresh].sort(
    (a, b) => a.azimuth_deg - b.azimuth_deg,
  );
}
