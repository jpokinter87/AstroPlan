import type { HorizonPoint } from "../types/astro";

export type ProjectionMode = "equirectangular" | "cylindrical";
export type SkyDetectionMode = "auto" | "blue" | "overcast";

export interface GpanoMetadata {
  poseHeadingDeg: number | null;
  fullPanoWidth: number | null;
  fullPanoHeight: number | null;
  croppedAreaWidth: number | null;
  croppedAreaHeight: number | null;
  croppedAreaLeft: number | null;
  croppedAreaTop: number | null;
}

export interface VerticalCalibration {
  horizonYFrac: number;
  /** Échelle linéaire (Photo Sphère, panorama XMP partiel) : degrés couverts par la hauteur d'image. */
  verticalFovDeg: number;
  /**
   * Panorama smartphone cylindrique : focale du cylindre en fraction de la hauteur d'image.
   * Si présent, la hauteur suit `alt = atan(Δy / focale)` au lieu de l'échelle linéaire.
   */
  cylinderFocalFrac?: number;
}

export interface SkyDetectionOptions {
  horizonYFrac: number;
  sensitivity: number; // 0..100 (50 par défaut)
  mode: SkyDetectionMode;
}

function parseXmpNumber(xmp: string, tag: string): number | null {
  const attrRe = new RegExp(`GPano:${tag}\\s*=\\s*"([^"]+)"`, "i");
  const attrMatch = attrRe.exec(xmp);
  if (attrMatch) {
    const val = Number(attrMatch[1]);
    return Number.isFinite(val) ? val : null;
  }
  const elemRe = new RegExp(`<GPano:${tag}[^>]*>\\s*([^<]+)\\s*</GPano:${tag}>`, "i");
  const elemMatch = elemRe.exec(xmp);
  if (elemMatch) {
    const val = Number(elemMatch[1]);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

/**
 * Extrait les métadonnées XMP Google Photo Sphere (`GPano:*`) présentes dans
 * l'en-tête d'un fichier JPEG/PNG sans dépendance externe.
 */
export function parseGpanoXmp(bytes: Uint8Array): GpanoMetadata | null {
  const scanLen = Math.min(bytes.length, 512 * 1024);
  let text = "";
  const chunkSize = 16384;
  for (let i = 0; i < scanLen; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(scanLen, i + chunkSize));
    text += String.fromCharCode(...slice);
  }
  const start = text.indexOf("<x:xmpmeta");
  const end = start >= 0 ? text.indexOf("</x:xmpmeta>", start) : -1;
  const xmp = start >= 0 && end > start ? text.slice(start, end + 12) : text;
  if (!xmp.includes("GPano:")) return null;

  const meta: GpanoMetadata = {
    poseHeadingDeg: parseXmpNumber(xmp, "PoseHeadingDegrees"),
    fullPanoWidth: parseXmpNumber(xmp, "FullPanoWidthPixels"),
    fullPanoHeight: parseXmpNumber(xmp, "FullPanoHeightPixels"),
    croppedAreaWidth: parseXmpNumber(xmp, "CroppedAreaImageWidthPixels"),
    croppedAreaHeight: parseXmpNumber(xmp, "CroppedAreaImageHeightPixels"),
    croppedAreaLeft: parseXmpNumber(xmp, "CroppedAreaLeftPixels"),
    croppedAreaTop: parseXmpNumber(xmp, "CroppedAreaTopPixels"),
  };

  const hasAny = Object.values(meta).some((v) => v !== null);
  return hasAny ? meta : null;
}

/** Détecte si la photo est une Photo Sphère 360°×180° ou un panorama cylindrique smartphone. */
export function detectProjectionMode(
  width: number,
  height: number,
  xmp: GpanoMetadata | null,
): ProjectionMode {
  if (height <= 0 || width <= 0) return "cylindrical";
  if (xmp?.fullPanoWidth && xmp?.fullPanoHeight) {
    const fullRatio = xmp.fullPanoWidth / xmp.fullPanoHeight;
    const croppedH = xmp.croppedAreaHeight ?? height;
    if (fullRatio >= 1.85 && fullRatio <= 2.15 && croppedH >= xmp.fullPanoHeight * 0.9) {
      return "equirectangular";
    }
  }
  const ratio = width / height;
  return ratio >= 1.85 && ratio <= 2.15 ? "equirectangular" : "cylindrical";
}

/**
 * Focale (en fraction de la hauteur d'image) d'un panorama cylindrique dont la largeur
 * `width` couvre exactement 360° : la focale vaut `width / 2π` pixels.
 */
export function cylinderFocalFracFor360(width: number, height: number): number {
  return width / (2 * Math.PI) / Math.max(1, height);
}

/** Largeur de l'image de travail (px) : la photo est rééchantillonnée à cette largeur. */
export const WORK_WIDTH = 720;

export interface WorkViewGeometry {
  /** Portion de la photo retenue (px source) : début et largeur. */
  sx: number;
  sw: number;
  workWidth: number;
  /** Hauteur de travail, bornée à [80, 540] px : l'image peut y être étirée verticalement. */
  workHeight: number;
  /** Focale (fraction de hauteur) si la portion retenue couvre 360°. */
  cylinderFocalFrac360: number;
}

/** Géométrie de l'image de travail pour la portion `trim` (fractions de largeur) de la photo. */
export function workViewGeometry(
  naturalWidth: number,
  naturalHeight: number,
  trim: { left: number; right: number },
): WorkViewGeometry {
  const sx = trim.left * naturalWidth;
  const sw = Math.max(1, (trim.right - trim.left) * naturalWidth);
  const workHeight = Math.max(80, Math.min(540, Math.round((WORK_WIDTH * naturalHeight) / sw)));
  return {
    sx,
    sw,
    workWidth: WORK_WIDTH,
    workHeight,
    // Dimensions de la photo, pas de l'image de travail (étirée si sa hauteur est bornée)
    cylinderFocalFrac360: cylinderFocalFracFor360(sw, naturalHeight),
  };
}

/**
 * Déduit la calibration verticale initiale depuis le mode et les métadonnées XMP.
 * `width` × `height` : dimensions de l'image dont la largeur couvre 360°.
 */
export function initialVerticalCalibration(
  mode: ProjectionMode,
  width: number,
  height: number,
  xmp: GpanoMetadata | null,
): VerticalCalibration {
  if (mode === "equirectangular") {
    return { horizonYFrac: 0.5, verticalFovDeg: 180 };
  }
  if (xmp?.fullPanoHeight && xmp.fullPanoHeight > 0) {
    const cropH = xmp.croppedAreaHeight ?? height;
    const cropTop = xmp.croppedAreaTop ?? (xmp.fullPanoHeight - cropH) / 2;
    if (cropH > 0) {
      const vfov = Math.max(15, Math.min(180, (cropH / xmp.fullPanoHeight) * 180));
      const horizonYFrac = Math.max(
        0.1,
        Math.min(0.95, (xmp.fullPanoHeight / 2 - cropTop) / cropH),
      );
      return { horizonYFrac, verticalFovDeg: Number(vfov.toFixed(1)) };
    }
  }
  return {
    horizonYFrac: 0.55,
    verticalFovDeg: 0,
    cylinderFocalFrac: cylinderFocalFracFor360(width, height),
  };
}

/** Focale du cylindre (fraction de hauteur) déduite d'un repère de hauteur connue au-dessus de l'horizon. */
export function calibrateCylinderFocalFromReference(
  horizonYFrac: number,
  refYFrac: number,
  refAltitudeDeg: number,
): number | null {
  const dy = horizonYFrac - refYFrac;
  if (dy <= 0.01 || refAltitudeDeg <= 0 || refAltitudeDeg >= 90) return null;
  return dy / Math.tan((refAltitudeDeg * Math.PI) / 180);
}

/** Calcule le champ vertical (°) à partir d'un seul repère de hauteur connue au-dessus de l'horizon. */
export function calibrateVerticalFovFromReference(
  horizonYFrac: number,
  refYFrac: number,
  refAltitudeDeg: number,
): number | null {
  const dy = horizonYFrac - refYFrac;
  if (dy <= 0.01 || refAltitudeDeg <= 0 || refAltitudeDeg > 90) return null;
  const vfov = refAltitudeDeg / dy;
  return Number(Math.max(15, Math.min(220, vfov)).toFixed(1));
}

export function yFracToAltitudeDeg(yFrac: number, cal: VerticalCalibration): number {
  if (cal.cylinderFocalFrac) {
    return (Math.atan((cal.horizonYFrac - yFrac) / cal.cylinderFocalFrac) * 180) / Math.PI;
  }
  return (cal.horizonYFrac - yFrac) * cal.verticalFovDeg;
}

export function altitudeDegToYFrac(altDeg: number, cal: VerticalCalibration): number {
  if (cal.cylinderFocalFrac) {
    return cal.horizonYFrac - Math.tan((altDeg * Math.PI) / 180) * cal.cylinderFocalFrac;
  }
  if (cal.verticalFovDeg <= 0) return cal.horizonYFrac;
  return cal.horizonYFrac - altDeg / cal.verticalFovDeg;
}

/** Position horizontale (0..1) du Nord déduite de `GPano:PoseHeadingDegrees` (azimut au centre). */
export function northXFracFromPoseHeading(poseHeadingDeg: number): number {
  return (((0.5 - poseHeadingDeg / 360) % 1) + 1) % 1;
}

/** Position horizontale (0..1) du Nord lorsqu'un repère d'azimut connu est cliqué à `clickXFrac`. */
export function computeNorthXFracFromLandmark(
  clickXFrac: number,
  landmarkAzimuthDeg: number,
): number {
  return (((clickXFrac - landmarkAzimuthDeg / 360) % 1) + 1) % 1;
}

/** Azimut (0..360°) correspondant à une fraction horizontale `xFrac` de la photo. */
export function azimuthForXFrac(xFrac: number, northXFrac: number): number {
  return ((((xFrac - northXFrac) * 360) % 360) + 360) % 360;
}

/** Fraction horizontale (0..1) dans la photo correspondant à un azimut donné. */
export function xFracForAzimuth(azimuthDeg: number, northXFrac: number): number {
  return (((northXFrac + azimuthDeg / 360) % 1) + 1) % 1;
}

/**
 * Détecte un panorama smartphone qui « boucle » au-delà de 360° (même décor au début et à la fin).
 * Cherche la période `P` (px correspondant à 360°) telle que les colonnes `x` et `x + P` se
 * ressemblent sur toute la bande de recouvrement. Retourne `P / width`, ou `null` si aucun
 * recouvrement convaincant n'est trouvé.
 */
export function detectPanoramaOverlap(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): number | null {
  if (width < 40 || height < 4) return null;
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  const rowStep = Math.max(1, Math.floor(height / 120));
  const minOverlap = Math.max(4, Math.round(width * 0.02));
  const scores: Array<{ p: number; score: number }> = [];
  for (let p = Math.round(width * 0.5); p <= width - minOverlap; p++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y < height; y += rowStep) {
      const row = y * width;
      for (let x = 0; x < width - p; x++) {
        sum += Math.abs(gray[row + x] - gray[row + x + p]);
        count++;
      }
    }
    scores.push({ p, score: sum / count });
  }
  if (scores.length === 0) return null;
  const sorted = scores.map((s) => s.score).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const best = scores.reduce((a, b) => (b.score < a.score ? b : a));
  // Image sans texture, ou meilleur décalage pas nettement meilleur que la moyenne : pas de boucle
  if (median < 4 || best.score > median * 0.6) return null;
  return best.p / width;
}

/**
 * Détecte automatiquement la ligne d'horizon (frontière ciel / obstacles) colonne par colonne
 * en partant du haut de la photo jusqu'à `horizonYFrac`.
 * Retourne un tableau de longueur `width` contenant `yFrac` (0 = haut, 1 = bas).
 */
export function detectSkyHorizon(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: SkyDetectionOptions,
): number[] {
  if (width <= 0 || height <= 0) return [];
  const horizonRow = Math.max(2, Math.min(height - 1, Math.round(options.horizonYFrac * height)));
  const topBandRows = Math.max(2, Math.min(horizonRow - 1, Math.round(horizonRow * 0.22)));

  // 1. Estimer la signature du ciel sur la bande supérieure (75e percentile de luminance
  //    pour rester robuste même si un immeuble monte tout en haut sur un secteur).
  const samples: Array<{ r: number; g: number; b: number; l: number }> = [];
  const xStep = Math.max(1, Math.floor(width / 120));
  for (let y = 0; y < topBandRows; y++) {
    for (let x = 0; x < width; x += xStep) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      samples.push({ r, g, b, l });
    }
  }
  samples.sort((a, b) => a.l - b.l);
  const brightStart = Math.floor(samples.length * 0.55);
  const brightEnd = Math.max(brightStart + 1, Math.floor(samples.length * 0.95));
  let skyR = 140;
  let skyG = 175;
  let skyB = 220;
  if (samples.length > 0) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const count = brightEnd - brightStart;
    for (let i = brightStart; i < brightEnd; i++) {
      sr += samples[i].r;
      sg += samples[i].g;
      sb += samples[i].b;
    }
    skyR = sr / count;
    skyG = sg / count;
    skyB = sb / count;
  }
  const skyL = 0.299 * skyR + 0.587 * skyG + 0.114 * skyB;
  const skyBlueExcess = skyB - skyR;

  const effectiveMode: "blue" | "overcast" =
    options.mode === "auto"
      ? skyBlueExcess >= 14
        ? "blue"
        : "overcast"
      : options.mode;

  // sensibilité 0..100 : plus elle est élevée, plus le seuil de détection d'obstacle est strict.
  const sens = Math.max(0, Math.min(100, options.sensitivity));
  const threshold = 95 - sens * 0.72; // ~95 (tolérant) → ~23 (très sensible), ~59 à 50
  const minSolidRun = Math.max(2, Math.round(height * 0.012));

  const rawRows = new Float64Array(width);

  for (let x = 0; x < width; x++) {
    let solidRun = 0;
    let foundRow = horizonRow;

    for (let y = 0; y <= horizonRow; y++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const dr = r - skyR;
      const dg = g - skyG;
      const db = b - skyB;
      const colorDist = Math.sqrt(dr * dr + dg * dg + db * db) / 1.732;
      const lumDrop = Math.max(0, skyL - l);

      let obstacleScore: number;
      if (effectiveMode === "blue") {
        // Un obstacle terrestre est plus sombre ou moins bleu que le ciel
        const blueDrop = Math.max(0, skyBlueExcess - (b - r));
        obstacleScore = 0.45 * colorDist + 0.45 * lumDrop + 0.55 * blueDrop;
      } else {
        // Ciel couvert / clair : la chute de luminance et la chromaticité séparent les obstacles
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        obstacleScore = 0.65 * lumDrop + 0.35 * colorDist + 0.25 * sat;
      }

      if (obstacleScore >= threshold) {
        solidRun += 1;
        if (solidRun >= minSolidRun) {
          foundRow = y - minSolidRun + 1;
          break;
        }
      } else {
        solidRun = 0;
      }
    }

    rawRows[x] = foundRow / height;
  }

  // Filtre médian circulaire sur 3 colonnes pour éliminer le bruit isolé sans gommer les arêtes.
  const smoothed: number[] = new Array<number>(width);
  for (let x = 0; x < width; x++) {
    const a = rawRows[(x - 1 + width) % width];
    const b = rawRows[x];
    const c = rawRows[(x + 1) % width];
    smoothed[x] = a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
  }
  return smoothed;
}

function perpendicularDistance(
  pt: HorizonPoint,
  lineStart: HorizonPoint,
  lineEnd: HorizonPoint,
): number {
  const dx = lineEnd.azimuth_deg - lineStart.azimuth_deg;
  const dy = lineEnd.altitude_deg - lineStart.altitude_deg;
  if (dx === 0 && dy === 0) {
    return Math.hypot(pt.azimuth_deg - lineStart.azimuth_deg, pt.altitude_deg - lineStart.altitude_deg);
  }
  // Pondération azimut légère (0,25) afin que la tolérance porte avant tout sur l'altitude (°)
  const scaleX = 0.25;
  const sdx = dx * scaleX;
  const num = Math.abs(
    dy * (pt.azimuth_deg - lineStart.azimuth_deg) * scaleX -
      sdx * (pt.altitude_deg - lineStart.altitude_deg),
  );
  return num / Math.hypot(sdx, dy);
}

/** Simplification Ramer–Douglas–Peucker sur une courbe d'horizon (azimut, altitude). */
export function simplifyHorizonRdp(
  points: HorizonPoint[],
  epsilonDeg: number = 1.5,
): HorizonPoint[] {
  if (points.length <= 2 || epsilonDeg <= 0) return points;

  const recurse = (startIdx: number, endIdx: number, keep: boolean[]): void => {
    let maxDist = -1;
    let maxIdx = -1;
    for (let i = startIdx + 1; i < endIdx; i++) {
      const d = perpendicularDistance(points[i], points[startIdx], points[endIdx]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > epsilonDeg && maxIdx !== -1) {
      keep[maxIdx] = true;
      recurse(startIdx, maxIdx, keep);
      recurse(maxIdx, endIdx, keep);
    }
  };

  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  recurse(0, points.length - 1, keep);
  return points.filter((_, i) => keep[i]);
}

export interface BuildHorizonOptions {
  northXFrac: number;
  calibration: VerticalCalibration;
  safetyMarginDeg: number;
  simplifyEpsilonDeg: number;
}

/**
 * Convertit le profil brut par colonne (`yFracs` sur `[0, 1]`) en points d'horizon
 * `(azimuth_deg, altitude_deg)` triés de 0° à 359°, avec marge de sécurité et simplification.
 */
export function buildHorizonPointsFromProfile(
  yFracs: number[],
  options: BuildHorizonOptions,
): HorizonPoint[] {
  const n = yFracs.length;
  if (n === 0) return [];

  const dense: HorizonPoint[] = [];
  for (let az = 0; az < 360; az++) {
    const xFrac = xFracForAzimuth(az, options.northXFrac);
    const col = Math.min(n - 1, Math.max(0, Math.round(xFrac * (n - 1))));
    const rawAlt = yFracToAltitudeDeg(yFracs[col], options.calibration);
    const alt = Math.max(0, Math.min(90, Math.round(rawAlt + options.safetyMarginDeg)));
    dense.push({ azimuth_deg: az, altitude_deg: alt });
  }

  // Boucle virtuelle à 360° pour que la jonction 359°→0° reste fidèle, puis retrait du doublon 360°
  const closed = [...dense, { azimuth_deg: 360, altitude_deg: dense[0].altitude_deg }];
  const simplified = simplifyHorizonRdp(closed, options.simplifyEpsilonDeg);
  return simplified.filter((p) => p.azimuth_deg < 360);
}
