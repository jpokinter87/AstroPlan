/**
 * Lieu d'où le viseur calcule le Soleil, la Lune et la Polaire : la position GPS du téléphone
 * (on relève l'horizon sur place), sinon celle du site. Un site sans coordonnées ou loin du
 * téléphone (oubli de « Ma position ») reprend la position GPS.
 */

export interface LatLon {
  latDeg: number;
  lonDeg: number;
}

/** Au-delà, la position du site n'est pas celle où l'on se tient. */
export const SITE_MISMATCH_KM = 5;

const RAD = Math.PI / 180;

/** Distance sur la sphère terrestre (km). */
export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = (b.latDeg - a.latDeg) * RAD;
  const dLon = (b.lonDeg - a.lonDeg) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latDeg * RAD) * Math.cos(b.latDeg * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface SightPosition {
  at: LatLon | null;
  source: "gps" | "site" | "none";
  /** Distance du site au téléphone ; `null` si le site n'a pas de coordonnées ou sans GPS. */
  siteOffKm: number | null;
  /** Le site doit reprendre la position GPS. */
  adoptGps: boolean;
}

export function sightPosition(site: LatLon, gps: LatLon | null): SightPosition {
  const siteKnown = Number.isFinite(site.latDeg) && Number.isFinite(site.lonDeg);
  if (gps) {
    const siteOffKm = siteKnown ? distanceKm(site, gps) : null;
    return { at: gps, source: "gps", siteOffKm, adoptGps: siteOffKm === null || siteOffKm > SITE_MISMATCH_KM };
  }
  if (siteKnown) return { at: site, source: "site", siteOffKm: null, adoptGps: false };
  return { at: null, source: "none", siteOffKm: null, adoptGps: false };
}
