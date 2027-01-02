import { describe, expect, it } from "vitest";
import type { Site } from "../types/astro";
import {
  aboveHorizonRuns,
  buildHorizonMaskPath,
  interpolateAltAz,
  interpolateAzimuthDeg,
  polarPoint,
} from "./allSky";

describe("polarPoint", () => {
  it("place le Zénith au centre et N/E/S/O selon la convention carte du ciel", () => {
    const cx = 200;
    const cy = 200;
    const r = 150;
    expect(polarPoint(90, 0, cx, cy, r)).toEqual({ x: 200, y: 200 });
    expect(polarPoint(0, 0, cx, cy, r).y).toBeCloseTo(50); // Nord en haut
    expect(polarPoint(0, 90, cx, cy, r).x).toBeCloseTo(50); // Est à gauche
    expect(polarPoint(0, 180, cx, cy, r).y).toBeCloseTo(350); // Sud en bas
    expect(polarPoint(0, 270, cx, cy, r).x).toBeCloseTo(350); // Ouest à droite
  });
});

describe("interpolateAzimuthDeg & interpolateAltAz", () => {
  it("gère proprement le franchissement 359° ↔ 0°", () => {
    expect(interpolateAzimuthDeg(350, 10, 0.5)).toBeCloseTo(0);
    expect(interpolateAzimuthDeg(10, 350, 0.5)).toBeCloseTo(0);
    expect(interpolateAzimuthDeg(170, 190, 0.5)).toBeCloseTo(180);
  });

  it("interpole hauteur et azimut à un instant intermédiaire", () => {
    const times = ["2026-12-15T20:00:00Z", "2026-12-15T21:00:00Z"];
    const res = interpolateAltAz(times, [30, 50], [350, 10], Date.parse("2026-12-15T20:30:00Z"));
    expect(res?.altDeg).toBeCloseTo(40);
    expect(res?.azDeg).toBeCloseTo(0);
  });
});

describe("buildHorizonMaskPath & aboveHorizonRuns", () => {
  it("produit le masque d'horizon 360° et détecte l'obstacle maximal", () => {
    const site = {
      horizon_points: [
        { azimuth_deg: 0, altitude_deg: 10 },
        { azimuth_deg: 180, altitude_deg: 45 },
      ],
    } as Site;
    const { maskPath, outlinePath, maxObstacleDeg } = buildHorizonMaskPath(site, 200, 200, 150, 10);
    expect(maskPath).toContain("Z M ");
    expect(outlinePath.startsWith("M ")).toBe(true);
    expect(maxObstacleDeg).toBeCloseTo(45);
  });

  it("découpe les tronçons visibles sur un créneau donné", () => {
    const times = [
      "2026-12-15T20:00:00Z",
      "2026-12-15T21:00:00Z",
      "2026-12-15T22:00:00Z",
    ];
    const runs = aboveHorizonRuns(
      times,
      [-5, 25, 45],
      [90, 135, 180],
      [Date.parse("2026-12-15T21:00:00Z"), Date.parse("2026-12-15T22:00:00Z")],
    );
    expect(runs).toHaveLength(1);
    expect(runs[0][0].altDeg).toBeCloseTo(25);
    expect(runs[0][runs[0].length - 1].altDeg).toBeCloseTo(45);
  });
});
