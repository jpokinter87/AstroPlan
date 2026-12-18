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
