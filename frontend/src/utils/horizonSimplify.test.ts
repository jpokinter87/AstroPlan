import { describe, expect, it } from "vitest";
import { medianFilter, simplifyHorizon } from "./horizonSimplify";

describe("médiane glissante", () => {
  it("efface un pic isolé de 2° de large et garde une marche", () => {
    const v = [10, 10, 10, 30, 30, 10, 10, 10, 40, 40, 40, 40, 40];
    expect(medianFilter(v, 2, false)).toEqual([10, 10, 10, 10, 10, 10, 10, 10, 40, 40, 40, 40, 40]);
  });
  it("réduit la fenêtre aux bords : les extrémités restent les leurs", () => {
    expect(medianFilter([5, 20, 20, 20], 2, false)[0]).toBe(5);
  });
  it("en circulaire, la jonction de fin et de début est filtrée", () => {
    const v = [30, 10, 10, 10, 10, 10, 10];
    expect(medianFilter(v, 2, true)[0]).toBe(10);
  });
});

describe("simplifyHorizon", () => {
  it("moins de 3 points : rendu tel quel", () => {
    const pts = [
      { azimuth_deg: 0, altitude_deg: 10 },
      { azimuth_deg: 180, altitude_deg: 20 },
    ];
    expect(simplifyHorizon(pts, 1.5)).toEqual(pts);
  });
  it("efface des pics isolés de 2° de large et garde le mur", () => {
    const pts = [];
    for (let az = 0; az < 360; az++) {
      const wall = az >= 100 && az < 200 ? 40 : 15;
      pts.push({ azimuth_deg: az, altitude_deg: wall + (az % 10 === 5 || az % 10 === 6 ? 6 : 0) });
    }
    const out = simplifyHorizon(pts, 1.5);
    expect(out.length).toBeLessThanOrEqual(8);
    expect(out.every((p) => p.azimuth_deg >= 0 && p.azimuth_deg < 360)).toBe(true);
    const alt = (az: number) => out.find((p) => p.azimuth_deg === az)?.altitude_deg;
    // Les arêtes du mur restent à leur place.
    expect(out.some((p) => p.azimuth_deg >= 98 && p.azimuth_deg <= 101 && p.altitude_deg >= 38)).toBe(true);
    expect(out.some((p) => p.azimuth_deg >= 198 && p.azimuth_deg <= 201 && p.altitude_deg <= 17)).toBe(true);
    expect(alt(0)).toBeDefined();
  });
  it("interpole l'horizon d'origine par-delà le Nord", () => {
    const out = simplifyHorizon(
      [
        { azimuth_deg: 10, altitude_deg: 20 },
        { azimuth_deg: 180, altitude_deg: 20 },
        { azimuth_deg: 350, altitude_deg: 20 },
      ],
      1.5,
    );
    expect(out.every((p) => p.altitude_deg === 20)).toBe(true);
    expect(out.length).toBeLessThanOrEqual(2);
  });
});
