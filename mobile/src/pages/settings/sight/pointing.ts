/**
 * Direction visée par la caméra arrière (axe −Z de l'appareil) : azimut depuis le Nord vers l'Est,
 * hauteur au-dessus de l'horizontale. Repère terrestre des capteurs : X Est, Y Nord, Z haut.
 */
import { altAzFromVector, normAzDeg, type AltAz } from "@shared/utils/skyPosition";

const RAD = Math.PI / 180;

export type Pointing = AltAz;

/** D'après les angles W3C de `deviceorientationabsolute` (rotation intrinsèque Z-X'-Y''). */
export function pointingFromEuler(alphaDeg: number, betaDeg: number, gammaDeg: number): Pointing {
  const [ca, sa] = [Math.cos(alphaDeg * RAD), Math.sin(alphaDeg * RAD)];
  const [cb, sb] = [Math.cos(betaDeg * RAD), Math.sin(betaDeg * RAD)];
  const [cg, sg] = [Math.cos(gammaDeg * RAD), Math.sin(gammaDeg * RAD)];
  return altAzFromVector(-ca * sg - sa * sb * cg, -sa * sg + ca * sb * cg, -cb * cg);
}

/** D'après le quaternion [x, y, z, w] d'`AbsoluteOrientationSensor` ou `RelativeOrientationSensor`. */
export function pointingFromQuaternion([x, y, z, w]: readonly number[]): Pointing {
  return altAzFromVector(-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y)));
}

/** Moyenne d'une série de visées (azimut moyenné sur le cercle) et dispersion en degrés. */
export function summarize(samples: readonly Pointing[]): Pointing & { azSpreadDeg: number; altSpreadDeg: number } {
  const n = samples.length;
  let sx = 0;
  let sy = 0;
  let alt = 0;
  for (const s of samples) {
    sx += Math.sin(s.azDeg * RAD);
    sy += Math.cos(s.azDeg * RAD);
    alt += s.altDeg;
  }
  const meanAlt = alt / n;
  const r = Math.min(1, Math.hypot(sx, sy) / n);
  const altVar = samples.reduce((acc, s) => acc + (s.altDeg - meanAlt) ** 2, 0) / n;
  return {
    azDeg: normAzDeg(Math.atan2(sx, sy) / RAD),
    altDeg: meanAlt,
    azSpreadDeg: Math.sqrt(-2 * Math.log(Math.max(r, 1e-12))) / RAD,
    altSpreadDeg: Math.sqrt(altVar),
  };
}

/** Écart d'azimut signé dans ]−180, 180]. */
export function azDiffDeg(measured: number, reference: number): number {
  const d = normAzDeg(measured - reference);
  return d > 180 ? d - 360 : d;
}
