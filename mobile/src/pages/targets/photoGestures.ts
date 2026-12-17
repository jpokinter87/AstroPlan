/**
 * Zoom et déplacement de la Photo HD au doigt. Coordonnées en px écran, relatives au centre
 * de la zone d'affichage ; l'image est dessinée par `translate(x, y) scale(z)`.
 */
export interface View {
  z: number;
  x: number;
  y: number;
}
export interface Point {
  x: number;
  y: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
export const IDENTITY: View = { z: 1, x: 0, y: 0 };

/** Zoom borné ; l'image agrandie ne peut pas sortir de la zone (w × h). */
export function clampView(v: View, w: number, h: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.z));
  const limX = ((z - 1) * w) / 2;
  const limY = ((z - 1) * h) / 2;
  return {
    z,
    x: Math.min(limX, Math.max(-limX, v.x)),
    y: Math.min(limY, Math.max(-limY, v.y)),
  };
}

/** Zoom de `start.z × factor` en gardant fixe le point de l'image qui était sous `from`. */
function zoomAround(start: View, factor: number, from: Point, to: Point): View {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, start.z * factor));
  const qx = (from.x - start.x) / start.z;
  const qy = (from.y - start.y) / start.z;
  return { z, x: to.x - z * qx, y: to.y - z * qy };
}

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Deux doigts : écartement = zoom, déplacement du milieu = glissement. */
export function pinchView(start: View, a0: Point, b0: Point, a: Point, b: Point): View {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return zoomAround(start, d / d0, mid(a0, b0), mid(a, b));
}

/** Un doigt : glissement de l'image agrandie. */
export function panView(start: View, p0: Point, p: Point): View {
  return { z: start.z, x: start.x + p.x - p0.x, y: start.y + p.y - p0.y };
}

/** Double toucher : zoom ×2,5 sur le point touché, ou retour à l'image entière. */
export function doubleTapView(current: View, p: Point): View {
  return current.z > 1.01 ? IDENTITY : zoomAround(current, 2.5 / current.z, p, p);
}
