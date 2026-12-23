import { describe, expect, it } from "vitest";
import { moonPosition, polarisPosition, sunPosition } from "./skyPosition";

/** Écart d'azimut absolu, jonction 359° → 0° comprise. */
function azGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe("positions célestes (comparées à astropy)", () => {
  it("Polaire à Paris le 21/12/2026 à 22 h UTC", () => {
    const p = polarisPosition(new Date("2026-12-21T22:00:00Z"), 48.85, 2.35);
    expect(p.altDeg).toBeCloseTo(49.445, 1);
    expect(azGap(p.azDeg, 359.743)).toBeLessThan(0.2);
  });
  it("Soleil à Paris le 21/12/2026 à midi UTC", () => {
    const p = sunPosition(new Date("2026-12-21T12:00:00Z"), 48.85, 2.35);
    expect(Math.abs(p.altDeg - 17.666)).toBeLessThan(0.5);
    expect(azGap(p.azDeg, 182.728)).toBeLessThan(0.5);
  });
  it("Lune à Lyon le 18/12/2026 à 19 h 45 et 21 h UTC", () => {
    const a = moonPosition(new Date("2026-12-18T19:45:00Z"), 45.764, 4.8357);
    expect(Math.abs(a.altDeg - 51.34)).toBeLessThan(0.5);
    expect(azGap(a.azDeg, 205.19)).toBeLessThan(0.5);
    const b = moonPosition(new Date("2026-12-18T21:00:00Z"), 45.764, 4.8357);
    expect(Math.abs(b.altDeg - 43.77)).toBeLessThan(0.5);
    expect(azGap(b.azDeg, 229.75)).toBeLessThan(0.5);
  });
});
