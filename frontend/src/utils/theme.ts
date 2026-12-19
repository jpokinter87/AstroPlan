/**
 * Résolution de thème alignée sur DriftApp (Auto / Nuit / Crépuscule / Jour).
 * En mode Auto : Soleil >= 6° -> Jour, < -6° -> Nuit (rouge), sinon Crépuscule (bois sombre).
 */

import { sunPosition } from "./skyPosition";

export type ThemeChoice = "auto" | "night" | "dusk" | "day";
export type ResolvedTheme = "night" | "dusk" | "day";

const DAY_ABOVE_DEG = 6;
const NIGHT_BELOW_DEG = -6;

export function sunAltitudeDeg(date: Date, latDeg: number, lonDeg: number): number {
  return sunPosition(date, latDeg, lonDeg).altDeg;
}

export function resolveThemeChoice(
  choice: ThemeChoice,
  siteCoords?: { lat: number; lon: number } | null,
  now: Date = new Date(),
): ResolvedTheme {
  if (choice === "night" || choice === "dusk" || choice === "day") {
    return choice;
  }
  if (!siteCoords || Number.isNaN(siteCoords.lat) || Number.isNaN(siteCoords.lon)) {
    return "dusk";
  }
  const alt = sunAltitudeDeg(now, siteCoords.lat, siteCoords.lon);
  if (alt >= DAY_ABOVE_DEG) return "day";
  return alt < NIGHT_BELOW_DEG ? "night" : "dusk";
}

export const THEME_STORAGE_KEY = "astroplan-theme";

/** Thème mémorisé sur cet appareil ; Crépuscule (bois sombre DriftApp) par défaut. */
export function loadStoredThemeChoice(): ThemeChoice {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "auto" || saved === "night" || saved === "dusk" || saved === "day") {
    return saved;
  }
  return "dusk";
}

export function storeThemeChoice(choice: ThemeChoice): void {
  localStorage.setItem(THEME_STORAGE_KEY, choice);
}
