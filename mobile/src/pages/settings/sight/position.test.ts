import { describe, expect, it } from "vitest";
import { distanceKm, sightPosition } from "./position";

const VAUREAL = { latDeg: 49.04, lonDeg: 2.03 };
const LYON = { latDeg: 45.764, lonDeg: 4.8357 };

describe("distance entre deux lieux", () => {
  it("nulle pour un même lieu", () => {
    expect(distanceKm(VAUREAL, VAUREAL)).toBeCloseTo(0, 6);
  });
  it("Vauréal – Lyon : environ 420 km", () => {
    expect(distanceKm(VAUREAL, LYON)).toBeGreaterThan(400);
    expect(distanceKm(VAUREAL, LYON)).toBeLessThan(440);
  });
});

describe("position utilisée par le viseur pour les astres", () => {
  it("le GPS du téléphone l'emporte ; site proche : rien à reprendre", () => {
    const p = sightPosition({ latDeg: 49.041, lonDeg: 2.031 }, VAUREAL);
    expect(p.at).toEqual(VAUREAL);
    expect(p.source).toBe("gps");
    expect(p.adoptGps).toBe(false);
  });
  it("site loin du téléphone (coordonnées oubliées) : astres depuis le GPS, position à reprendre", () => {
    const p = sightPosition(LYON, VAUREAL);
    expect(p.at).toEqual(VAUREAL);
    expect(p.siteOffKm).toBeGreaterThan(400);
    expect(p.adoptGps).toBe(true);
  });
  it("site sans coordonnées : astres depuis le GPS, position à reprendre", () => {
    const p = sightPosition({ latDeg: Number.NaN, lonDeg: Number.NaN }, VAUREAL);
    expect(p.at).toEqual(VAUREAL);
    expect(p.siteOffKm).toBeNull();
    expect(p.adoptGps).toBe(true);
  });
  it("sans GPS : position du site", () => {
    const p = sightPosition(VAUREAL, null);
    expect(p.at).toEqual(VAUREAL);
    expect(p.source).toBe("site");
    expect(p.adoptGps).toBe(false);
  });
  it("ni GPS ni coordonnées : aucun astre utilisable", () => {
    const p = sightPosition({ latDeg: Number.NaN, lonDeg: Number.NaN }, null);
    expect(p.at).toBeNull();
    expect(p.source).toBe("none");
  });
});
