import { describe, expect, it } from "vitest";
import {
  buildHorizonSegments,
  sessionRuns,
  summarizeUnseenHorizon,
  type HorizonSample,
} from "./AltitudeChart";

describe("buildHorizonSegments", () => {
  it("produit un seul segment continu pour une cible unique", () => {
    const samples: HorizonSample[] = [
      { targetId: "M31", x: 50, rawAltDeg: 18, effAltDeg: 20, y: 180 },
      { targetId: "M31", x: 150, rawAltDeg: 28, effAltDeg: 28, y: 160 },
      { targetId: "M31", x: 250, rawAltDeg: 22, effAltDeg: 22, y: 175 },
    ];
    const { segments, plottedMaxRawDeg } = buildHorizonSegments(samples, 230, 42, 742);
    expect(segments).toHaveLength(1);
    expect(segments[0].boundaryX).toBeNull();
    expect(plottedMaxRawDeg).toBe(28);
  });

  it("sépare nettement la silhouette d'horizon au changement de cible/direction", () => {
    const samples: HorizonSample[] = [
      { targetId: "NGC7380", x: 100, rawAltDeg: 25, effAltDeg: 25, y: 170 },
      { targetId: "NGC7380", x: 200, rawAltDeg: 23, effAltDeg: 23, y: 174 },
      { targetId: "MELOTTE15", x: 220, rawAltDeg: 37, effAltDeg: 37, y: 140 },
      { targetId: "MELOTTE15", x: 400, rawAltDeg: 20, effAltDeg: 20, y: 180 },
    ];
    const { segments, plottedMaxRawDeg } = buildHorizonSegments(samples, 230, 42, 742);
    expect(segments).toHaveLength(2);
    expect(segments[0].targetId).toBe("NGC7380");
    expect(segments[0].boundaryX).toBeNull();
    expect(segments[1].targetId).toBe("MELOTTE15");
    expect(segments[1].boundaryX).toBe(210);
    expect(plottedMaxRawDeg).toBe(37);
  });
});

describe("summarizeUnseenHorizon", () => {
  it("retourne null sans points d'horizon", () => {
    expect(
      summarizeUnseenHorizon({ horizon_points: [], min_useful_altitude_deg: 20 }, 20),
    ).toBeNull();
  });

  it("signale le mur Sud-OSO de Vauréal (65°) lorsque les cibles restent au Nord (<= 37°)", () => {
    const site = {
      min_useful_altitude_deg: 20,
      horizon_points: [
        { azimuth_deg: 25, altitude_deg: 37 },
        { azimuth_deg: 175, altitude_deg: 65 },
        { azimuth_deg: 200, altitude_deg: 65 },
        { azimuth_deg: 248, altitude_deg: 65 },
        { azimuth_deg: 310, altitude_deg: 26 },
      ],
    };
    expect(summarizeUnseenHorizon(site, 37)).toEqual({
      maxAltDeg: 65,
      sectorLabel: "secteur S–OSO",
    });
  });

  it("gère correctement un mur qui chevauche le Nord (350° → 10°)", () => {
    const site = {
      min_useful_altitude_deg: 20,
      horizon_points: [
        { azimuth_deg: 345, altitude_deg: 55 },
        { azimuth_deg: 358, altitude_deg: 58 },
        { azimuth_deg: 8, altitude_deg: 56 },
        { azimuth_deg: 180, altitude_deg: 20 },
      ],
    };
    expect(summarizeUnseenHorizon(site, 22)).toEqual({
      maxAltDeg: 58,
      sectorLabel: "secteur NNO–N",
    });
  });

  it("retourne null quand les cibles affichées frôlent déjà le plus haut obstacle", () => {
    const site = {
      min_useful_altitude_deg: 20,
      horizon_points: [
        { azimuth_deg: 180, altitude_deg: 65 },
        { azimuth_deg: 200, altitude_deg: 65 },
      ],
    };
    expect(summarizeUnseenHorizon(site, 60)).toBeNull();
  });
});

describe("sessionRuns", () => {
  const times = [0, 10, 20, 30, 40];
  const alts = [10, 20, 30, 40, 50];

  it("isole la portion du créneau avec des bornes interpolées", () => {
    expect(sessionRuns(times, alts, [[15, 25]])).toEqual([
      [
        [15, 25],
        [20, 30],
        [25, 35],
      ],
    ]);
  });

  it("produit un tronçon par créneau de la même cible", () => {
    const runs = sessionRuns(times, alts, [
      [0, 10],
      [30, 40],
    ]);
    expect(runs).toHaveLength(2);
    expect(runs[1]).toEqual([
      [30, 40],
      [40, 50],
    ]);
  });

  it("ignore les points sous l'horizon", () => {
    expect(sessionRuns(times, [-5, -1, 30, 40, 50], [[0, 20]])).toEqual([[[20, 30]]]);
  });
});
