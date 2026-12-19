/**
 * Positions approchées du Soleil, de la Lune et de la Polaire (azimut depuis le Nord vers l'Est,
 * hauteur au-dessus de l'horizon, en degrés) : thème automatique et calage du viseur d'horizon.
 * Repère local : x vers l'Est, y vers le Nord, z vers le haut.
 */

const RAD = Math.PI / 180;

export interface AltAz {
  azDeg: number;
  altDeg: number;
}

export function normAzDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Direction (x Est, y Nord, z haut, vecteur unitaire) → azimut et hauteur. */
export function altAzFromVector(x: number, y: number, z: number): AltAz {
  return {
    azDeg: normAzDeg(Math.atan2(x, y) / RAD),
    altDeg: Math.asin(Math.max(-1, Math.min(1, z))) / RAD,
  };
}

function daysSinceJ2000(date: Date): number {
  return date.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
}

/** Coordonnées équatoriales de la date (degrés) → hauteur et azimut au lieu donné. */
export function equatorialToHorizontal(
  raDeg: number,
  decDeg: number,
  date: Date,
  latDeg: number,
  lonDeg: number,
): AltAz {
  const lstDeg = (18.697374558 + 24.06570982441908 * daysSinceJ2000(date)) * 15 + lonDeg;
  const h = (lstDeg - raDeg) * RAD;
  const [dec, lat] = [decDeg * RAD, latDeg * RAD];
  const x = -Math.cos(dec) * Math.sin(h);
  const y = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(h);
  const z = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(h);
  return altAzFromVector(x, y, z);
}

/** Polaire, coordonnées de l'équinoxe 2027 (précession comprise, à mieux que 0,1° jusqu'en 2030). */
const POLARIS_RA_DEG = 46.845;
const POLARIS_DEC_DEG = 89.3754;

export function polarisPosition(date: Date, latDeg: number, lonDeg: number): AltAz {
  return equatorialToHorizontal(POLARIS_RA_DEG, POLARIS_DEC_DEG, date, latDeg, lonDeg);
}

/** Soleil (formule courte, ±0,5°). */
export function sunPosition(date: Date, latDeg: number, lonDeg: number): AltAz {
  const d = daysSinceJ2000(date);
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  return equatorialToHorizontal(ra, dec, date, latDeg, lonDeg);
}

/**
 * Lune vue du lieu (formule courte de l'Astronomical Almanac, ±0,3°), parallaxe comprise :
 * vue de la Terre, la Lune paraît jusqu'à 1° plus bas que depuis son centre.
 */
export function moonPosition(date: Date, latDeg: number, lonDeg: number): AltAz {
  const d = daysSinceJ2000(date);
  const t = d / 36525;
  const s = (a: number, b: number) => Math.sin((a + b * t) * RAD);
  const c = (a: number, b: number) => Math.cos((a + b * t) * RAD);
  const lambda =
    218.32 +
    481267.881 * t +
    6.29 * s(135.0, 477198.87) -
    1.27 * s(259.3, -413335.36) +
    0.66 * s(235.7, 890534.22) +
    0.21 * s(269.9, 954397.74) -
    0.19 * s(357.5, 35999.05) -
    0.11 * s(186.5, 966404.03);
  const beta =
    5.13 * s(93.3, 483202.02) +
    0.28 * s(228.2, 960400.89) -
    0.28 * s(318.3, 6003.15) -
    0.17 * s(217.6, -407332.21);
  const parallax =
    0.9508 +
    0.0518 * c(135.0, 477198.87) +
    0.0095 * c(259.3, -413335.36) +
    0.0078 * c(235.7, 890534.22) +
    0.0028 * c(269.9, 954397.74);
  const e = (23.439 - 0.00000036 * d) * RAD;
  const [l, b] = [lambda * RAD, beta * RAD];
  const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)) / RAD;
  const dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l)) / RAD;
  const geo = equatorialToHorizontal(ra, dec, date, latDeg, lonDeg);
  return { azDeg: geo.azDeg, altDeg: geo.altDeg - parallax * Math.cos(geo.altDeg * RAD) };
}
