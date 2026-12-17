import { describe, expect, it } from "vitest";
import { CHART, fromChart, nearestWithin, toChart, withPointAt } from "./horizonChart";

describe("profil d'horizon tactile", () => {
  it("convertit azimut et hauteur en coordonnées du graphique, et inversement", () => {
    const p = toChart(180, 45);
    expect(fromChart(p.x, p.y)).toEqual({ az: 180, alt: 45 });
    expect(toChart(0, 0)).toEqual({ x: CHART.ml, y: CHART.mt + CHART.ph });
  });

  it("borne un doigt posé hors du tracé", () => {
    expect(fromChart(-50, -50)).toEqual({ az: 0, alt: 90 });
    expect(fromChart(CHART.W + 50, CHART.H + 50)).toEqual({ az: 359, alt: 0 });
  });

  it("trouve le point le plus proche du doigt dans le rayon, sinon aucun", () => {
    const pts = [
      { x: 100, y: 100 },
      { x: 120, y: 100 },
    ];
    expect(nearestWithin(pts, 112, 101, 20)).toBe(1);
    expect(nearestWithin(pts, 300, 100, 20)).toBeNull();
  });

  it("ajoute un point en remplaçant ceux à moins de 2° d'azimut, liste triée", () => {
    const pts = [
      { azimuth_deg: 10, altitude_deg: 5 },
      { azimuth_deg: 91, altitude_deg: 30 },
      { azimuth_deg: 200, altitude_deg: 8 },
    ];
    expect(withPointAt(pts, 90, 12)).toEqual([
      { azimuth_deg: 10, altitude_deg: 5 },
      { azimuth_deg: 90, altitude_deg: 12 },
      { azimuth_deg: 200, altitude_deg: 8 },
    ]);
  });
});
