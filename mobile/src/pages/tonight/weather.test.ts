import { describe, expect, it } from "vitest";
import { forecastAgeLabel } from "./weather";

const NOW = new Date("2026-12-18T18:00:00Z"); // 19:00 à Paris
const TZ = "Europe/Paris";

describe("forecastAgeLabel", () => {
  it("heure locale et âge en heures, « hors ligne » si périmée", () => {
    expect(forecastAgeLabel("2026-12-18T13:10:00Z", true, TZ, NOW)).toBe(
      "Prévision de 14:10, il y a 4 h · hors ligne",
    );
  });

  it("âge en minutes sous une heure, rien de plus si fraîche", () => {
    expect(forecastAgeLabel("2026-12-18T17:40:00Z", false, TZ, NOW)).toBe(
      "Prévision de 18:40, il y a 20 min",
    );
    expect(forecastAgeLabel("2026-12-18T17:59:40Z", false, TZ, NOW)).toBe(
      "Prévision de 18:59, à l'instant",
    );
  });

  it("au-delà de 24 h : le jour du téléchargement", () => {
    expect(forecastAgeLabel("2026-12-16T13:10:00Z", true, TZ, NOW)).toBe(
      "Prévision du mer. 16 déc. à 14:10 · hors ligne",
    );
  });

  it("sans heure de téléchargement : rien", () => {
    expect(forecastAgeLabel(null, false, TZ, NOW)).toBeNull();
  });
});
