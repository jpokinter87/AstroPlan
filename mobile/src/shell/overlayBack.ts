/**
 * Plein écran qui traite lui-même le retour Android (viseur d'horizon : confirmation avant
 * d'abandonner un tracé). Ouvert depuis la fiche d'un site, il se déclare ici plutôt que de
 * remonter son état jusqu'à `App`.
 */
let handler: (() => void) | null = null;

export function setOverlayBack(fn: (() => void) | null): void {
  handler = fn;
}

export function overlayBack(): (() => void) | null {
  return handler;
}
