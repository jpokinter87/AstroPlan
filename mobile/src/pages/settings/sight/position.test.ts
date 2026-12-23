import { describe, expect, it } from "vitest";
import { distanceKm, sightPosition } from "./position";

const LYON = { latDeg: 45.764, lonDeg: 4.8357 };
const PARIS = { latDeg: 48.85, lonDeg: 2.35 };

describe("distance entre deux lieux", () => {
  it("nulle pour un même lieu", () => {
    expect(distanceKm(LYON, LYON)).toBeCloseTo(0, 6);
  });
  it("Lyon – Paris : environ 390 km", () => {
    expect(distanceKm(LYON, PARIS)).toBeGreaterThan(380);
    expect(distanceKm(LYON, PARIS)).toBeLessThan(400);
  });
});

describe("position utilisée par le viseur pour les astres", () => {
  it("le GPS du téléphone l'emporte ; site proche : rien à reprendre", () => {
    const p = sightPosition({ latDeg: 45.765, lonDeg: 4.8367 }, LYON);
    expect(p.at).toEqual(LYON);
    expect(p.source).toBe("gps");
    expect(p.adoptGps).toBe(false);
  });
  it("site loin du téléphone (coordonnées oubliées) : astres depuis le GPS, position à reprendre", () => {
    const p = sightPosition(PARIS, LYON);
    expect(p.at).toEqual(LYON);
    expect(p.siteOffKm).toBeGreaterThan(380);
    expect(p.adoptGps).toBe(true);
  });
  it("site sans coordonnées : astres depuis le GPS, position à reprendre", () => {
    const p = sightPosition({ latDeg: Number.NaN, lonDeg: Number.NaN }, LYON);
    expect(p.at).toEqual(LYON);
    expect(p.siteOffKm).toBeNull();
    expect(p.adoptGps).toBe(true);
  });
  it("sans GPS : position du site", () => {
    const p = sightPosition(LYON, null);
    expect(p.at).toEqual(LYON);
    expect(p.source).toBe("site");
    expect(p.adoptGps).toBe(false);
  });
  it("ni GPS ni coordonnées : aucun astre utilisable", () => {
    const p = sightPosition({ latDeg: Number.NaN, lonDeg: Number.NaN }, null);
    expect(p.at).toBeNull();
    expect(p.source).toBe("none");
  });
});
