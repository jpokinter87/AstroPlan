/**
 * Résolution de thème alignée sur DriftApp (Auto / Nuit / Crépuscule / Jour).
 * En mode Auto : Soleil >= 6° -> Jour, < -6° -> Nuit (rouge), sinon Crépuscule (bois sombre).
 */

export type ThemeChoice = "auto" | "night" | "dusk" | "day";
export type ResolvedTheme = "night" | "dusk" | "day";

const DAY_ABOVE_DEG = 6;
const NIGHT_BELOW_DEG = -6;
const RAD = Math.PI / 180;

export function sunAltitudeDeg(date: Date, latDeg: number, lonDeg: number): number {
  const d = date.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmstDeg = (18.697374558 + 24.06570982441908 * d) * 15;
  const ha = (gmstDeg + lonDeg) * RAD - ra;
  const lat = latDeg * RAD;
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) / RAD;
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
