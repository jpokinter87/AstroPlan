/** Géométrie du profil d'horizon tactile (sans React), testée par vitest. */
import { sortHorizon } from "@shared/components/HorizonEditor";
import type { HorizonPoint } from "@shared/types/astro";

const W = 360;
const H = 210;
const ml = 30;
const mr = 8;
const mt = 8;
const mb = 22;

/** Taille du graphique en unités SVG, marges comprises (pw × ph : zone tracée). */
export const CHART = { W, H, ml, mr, mt, mb, pw: W - ml - mr, ph: H - mt - mb } as const;

/** Rayon de prise d'un point sous le doigt, en pixels d'écran (cible tactile de 44 px). */
export const TOUCH_RADIUS_PX = 22;

/** Appui long qui arme l'ajout ou le déplacement d'un point (un défilement ne modifie rien). */
export const LONG_PRESS_MS = 400;
/** Déplacement du doigt (px) au-delà duquel l'appui devient un défilement. */
export const PRESS_SLOP_PX = 10;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function toChart(az: number, alt: number): { x: number; y: number } {
  return {
    x: CHART.ml + (clamp(az, 0, 360) / 360) * CHART.pw,
    y: CHART.mt + (1 - clamp(alt, 0, 90) / 90) * CHART.ph,
  };
}

/** Position du doigt (unités SVG) -> azimut et hauteur entiers, bornés au tracé. */
export function fromChart(x: number, y: number): { az: number; alt: number } {
  return {
    az: clamp(Math.round(((x - CHART.ml) / CHART.pw) * 360), 0, 359),
    alt: clamp(Math.round((1 - (y - CHART.mt) / CHART.ph) * 90), 0, 90),
  };
}

/** Indice du point le plus proche de (x, y) à moins de `radius`, sinon `null`. */
export function nearestWithin(
  pts: ReadonlyArray<{ x: number; y: number }>,
  x: number,
  y: number,
  radius: number,
): number | null {
  let best: number | null = null;
  let bestDist = radius;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** Ajoute un obstacle (comme sur le PC : remplace les points à moins de 2° d'azimut). */
export function withPointAt(pts: HorizonPoint[], az: number, alt: number): HorizonPoint[] {
  return sortHorizon([
    ...pts.filter((p) => Math.abs(p.azimuth_deg - az) >= 2),
    { azimuth_deg: az, altitude_deg: alt },
  ]);
}
