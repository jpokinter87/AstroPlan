import { describe, expect, it } from "vitest";
import type {
  MoonSummary,
  PlannedSlot,
  Site,
  TargetVisibility,
  WeatherHour,
} from "@shared/types/astro";
import { activeCurveAt, horizonText, readoutAt, type ChartCurve } from "./altitude";

const at = (h: number) => Date.UTC(2026, 11, 19, h);
const times = [18, 20, 22, 24, 26].map((h) => new Date(at(h)).toISOString());

const curve = (id: string, alts: number[], azs: number[]): ChartCurve => ({
  id,
  label: id,
  visibility: {
    sample_times_utc: times,
    sample_altitudes_deg: alts,
    sample_azimuths_deg: azs,
  } as unknown as TargetVisibility,
});

const slot = (id: string, startH: number, endH: number) =>
  ({
    target: { id },
    start_utc: new Date(at(startH)).toISOString(),
    end_utc: new Date(at(endH)).toISOString(),
  }) as unknown as PlannedSlot;

const site = (horizon: Array<[number, number]>) =>
  ({
    min_useful_altitude_deg: 20,
    horizon_points: horizon.map(([azimuth_deg, altitude_deg]) => ({ azimuth_deg, altitude_deg })),
  }) as Site;

const moon = {
  sample_times_utc: times,
  sample_altitudes_deg: [-5, 10, 30, 10, -5],
} as MoonSummary;

const a = curve("M31", [30, 50, 60, 40, 20], [45, 60, 90, 180, 270]);
const b = curve("M42", [10, 25, 45, 55, 35], [90, 100, 135, 180, 225]);

describe("activeCurveAt", () => {
  it("suit la cible du créneau en cours, la suivante dès son début", () => {
    const slots = [slot("M42", 22, 26), slot("M31", 18, 22)];
    expect(activeCurveAt([a, b], slots, at(19))?.id).toBe("M31");
    expect(activeCurveAt([a, b], slots, at(22))?.id).toBe("M42");
    expect(activeCurveAt([a, b], slots, at(25))?.id).toBe("M42");
  });

  it("garde la courbe unique (fiche) et renvoie null sans courbe", () => {
    expect(activeCurveAt([b], [], at(25))?.id).toBe("M42");
    expect(activeCurveAt([], [], at(25))).toBeNull();
  });
});

describe("readoutAt", () => {
  it("lit l'échantillon le plus proche : hauteur, cap, obstacle, Lune", () => {
    const r = readoutAt(site([[90, 35]]), moon, [a], [], at(21) + 50 * 60_000)!;
    expect(r.iso).toBe(times[2]);
    expect(r).toMatchObject({ altDeg: 60, azDeg: 90, obstacleDeg: 35, horizonDeg: 35, moonAltDeg: 30 });
  });

  it("ramène le plancher quand l'obstacle est plus bas et masque la Lune couchée", () => {
    const r = readoutAt(site([[45, 5]]), moon, [a], [], at(18))!;
    expect(r.horizonDeg).toBe(20);
    expect(r.moonAltDeg).toBeNull();
    expect(r.cloudPct).toBeNull();
  });

  it("lit la couverture nuageuse horaire à l'instant échantillonné", () => {
    const hours = [
      { time_utc: new Date(at(22)).toISOString(), cloud_cover_pct: 42 },
    ] as WeatherHour[];
    const r = readoutAt(site([[90, 35]]), moon, [a], [], at(22), hours)!;
    expect(r.cloudPct).toBe(42);
  });
});

describe("horizonText", () => {
  const r = (alt: number, obstacle: number) =>
    ({ altDeg: alt, azDeg: 90, obstacleDeg: obstacle, horizonDeg: 0 }) as never;

  it("donne la marge au-dessus d'un obstacle plus haut que le plancher", () => {
    expect(horizonText(site([[90, 35]]), r(60, 35))).toBe("Obstacle au E 35° (marge +25°)");
    expect(horizonText(site([[90, 35]]), r(30, 35))).toBe("Obstacle au E 35° (marge -5°)");
  });

  it("parle du plancher sinon, ou seul quand le site n'a pas d'horizon", () => {
    expect(horizonText(site([[90, 5]]), r(60, 5))).toBe("Horizon au E : plancher 20° (obstacle 5°)");
    expect(horizonText(site([]), r(60, 0))).toBe("Plancher 20°");
  });
});
