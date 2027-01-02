/**
 * Géométrie de l'aperçu de cadrage (image du ciel + cadre du capteur + mosaïque), partagée par
 * le PC (`MosaicPreview`) et le téléphone (aperçu et préchargement hors ligne : même chemin
 * d'image, donc même fichier dans le cache du moteur).
 */
import type { FramingAnalysis, OpticsSummary, Target } from "../types/astro";

export const SKY_PREVIEW_SIZE_PX = 768;

/** Champ de l'image du ciel : englobe la mosaïque complète + l'objet avec 45 % de marge. */
export function skyFieldDeg(target: Target, framing: FramingAnalysis, optics: OpticsSummary): number {
  const spanDeg = Math.max(
    framing.effective_fov_width_deg,
    framing.effective_fov_height_deg,
    target.major_axis_arcmin / 60,
    optics.fov_diagonal_deg,
  );
  return Math.min(12, Math.max(0.25, spanDeg * 1.45));
}

/** Chemin de l'image du ciel (DSS2) centrée sur la cible. */
export function skyPreviewPath(target: Target, fieldDeg: number): string {
  return `/api/catalog/sky-preview?ra_deg=${target.ra_deg.toFixed(4)}&dec_deg=${target.dec_deg.toFixed(4)}&fov_deg=${fieldDeg.toFixed(3)}&size_px=${SKY_PREVIEW_SIZE_PX}`;
}

export interface FramingLayout {
  pxPerDeg: number;
  panelW: number;
  panelH: number;
  hasMosaic: boolean;
  mosaicActive: boolean;
  /** Centres des cadres affichés, relatifs au centre, avant rotation par l'angle du capteur. */
  panels: Array<{ label: string; cx: number; cy: number }>;
  objMajPx: number;
  objMinPx: number;
  objPa: number;
}

/** Dimensions en px d'un aperçu carré de `size` px couvrant `fieldDeg` degrés. */
export function framingLayout(
  target: Target,
  framing: FramingAnalysis,
  optics: OpticsSummary,
  fieldDeg: number,
  size: number,
  showMosaic: boolean,
): FramingLayout {
  const pxPerDeg = size / fieldDeg;
  const panelW = optics.fov_width_deg * pxPerDeg;
  const panelH = optics.fov_height_deg * pxPerDeg;
  const stepW = panelW * (1 - framing.overlap_pct / 100);
  const stepH = panelH * (1 - framing.overlap_pct / 100);
  const hasMosaic = framing.total_panels > 1;
  const mosaicActive = hasMosaic && showMosaic;
  const rows = mosaicActive ? framing.rows : 1;
  const cols = mosaicActive ? framing.cols : 1;
  const panels = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      panels.push({
        label: `P${r * cols + c + 1}`,
        cx: (c - (cols - 1) / 2) * stepW,
        cy: (r - (rows - 1) / 2) * stepH,
      });
    }
  }
  return {
    pxPerDeg,
    panelW,
    panelH,
    hasMosaic,
    mosaicActive,
    panels,
    objMajPx: (target.major_axis_arcmin / 60) * pxPerDeg,
    objMinPx: (target.minor_axis_arcmin / 60) * pxPerDeg,
    objPa: target.position_angle_deg ?? 0,
  };
}

/** Angles du capteur : Paysage = grand côté Est–Ouest ; Portrait = grand côté Nord–Sud. */
export function orientationPresets(optics: OpticsSummary): { landscapePa: number; portraitPa: number } {
  const landscapePa = optics.fov_width_deg >= optics.fov_height_deg ? 0 : 90;
  return { landscapePa, portraitPa: 90 - landscapePa };
}

/**
 * Projection gnomonique inverse : convertit `(raDeg, decDeg)` en décalage `(xiDeg, etaDeg)`
 * dans le plan tangent centré sur `(ra0Deg, dec0Deg)` (`xi > 0` Est / +AD, `eta > 0` Nord / +Déc).
 */
export function radecToTangentDeg(
  ra0Deg: number,
  dec0Deg: number,
  raDeg: number,
  decDeg: number,
): { xiDeg: number; etaDeg: number } | null {
  const rad = Math.PI / 180;
  const ra0 = ra0Deg * rad;
  const dec0 = dec0Deg * rad;
  const ra = raDeg * rad;
  const dec = decDeg * rad;
  const dra = ra - ra0;
  const sinD0 = Math.sin(dec0);
  const cosD0 = Math.cos(dec0);
  const sinD = Math.sin(dec);
  const cosD = Math.cos(dec);
  const cosC = sinD0 * sinD + cosD0 * cosD * Math.cos(dra);
  if (cosC <= 0.05) return null;
  const xi = (cosD * Math.sin(dra)) / cosC;
  const eta = (cosD0 * sinD - sinD0 * cosD * Math.cos(dra)) / cosC;
  return { xiDeg: xi / rad, etaDeg: eta / rad };
}

/**
 * Projection gnomonique directe : convertit un décalage `(xiDeg, etaDeg)` dans le plan tangent
 * (`xi > 0` Est / +AD, `eta > 0` Nord / +Déc) vers `(raDeg, decDeg)` J2000.
 */
export function tangentDegToRadec(
  ra0Deg: number,
  dec0Deg: number,
  xiDeg: number,
  etaDeg: number,
): { raDeg: number; decDeg: number } {
  const rad = Math.PI / 180;
  const xi = xiDeg * rad;
  const eta = etaDeg * rad;
  const rho = Math.hypot(xi, eta);
  if (rho < 1e-12) {
    return { raDeg: ((ra0Deg % 360) + 360) % 360, decDeg: dec0Deg };
  }
  const ra0 = ra0Deg * rad;
  const dec0 = dec0Deg * rad;
  const c = Math.atan(rho);
  const sinC = Math.sin(c);
  const cosC = Math.cos(c);
  const sinD0 = Math.sin(dec0);
  const cosD0 = Math.cos(dec0);
  const sinD = Math.max(-1, Math.min(1, cosC * sinD0 + (eta * sinC * cosD0) / rho));
  const dec = Math.asin(sinD);
  const ra = ra0 + Math.atan2(xi * sinC, rho * cosD0 * cosC - eta * sinD0 * sinC);
  return {
    raDeg: Math.round(((((ra / rad) % 360) + 360) % 360) * 1e5) / 1e5,
    decDeg: Math.round((dec / rad) * 1e5) / 1e5,
  };
}

/** Vérifie si un voisin `(xiDeg, etaDeg)` tombe dans le cadre courant (centré en `centerXi/Eta`). */
export function isPointInFrame(
  xiDeg: number,
  etaDeg: number,
  centerXiDeg: number,
  centerEtaDeg: number,
  effW: number,
  effH: number,
  cameraPaDeg: number,
): boolean {
  // Dans l'image : +X = Ouest (-xi), +Y = Sud (-eta)
  const dx = -(xiDeg - centerXiDeg);
  const dy = -(etaDeg - centerEtaDeg);
  // Le cadre est tourné de -cameraPaDeg autour de son centre : on applique la rotation inverse (+pa)
  const pa = (cameraPaDeg * Math.PI) / 180;
  const cosP = Math.cos(pa);
  const sinP = Math.sin(pa);
  const localX = dx * cosP - dy * sinP;
  const localY = dx * sinP + dy * cosP;
  return Math.abs(localX) <= effW / 2 && Math.abs(localY) <= effH / 2;
}
