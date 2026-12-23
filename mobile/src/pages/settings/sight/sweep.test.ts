import { describe, expect, it } from "vitest";
import { sunPosition } from "@shared/utils/skyPosition";
import {
  addReading,
  angularSpeedDegPerS,
  closeLoop,
  emptySweep,
  startGap,
  finishSweep,
  mergeHorizon,
  sweepProfile,
  usableReferences,
  type Sweep,
} from "./sweep";

const kinds = (date: string, lat: number, lon: number) =>
  usableReferences(lat, lon, new Date(date)).map((r) => r.kind);

/** Lectures successives (azimut, hauteur) d'un même trait. */
function trace(sweep: Sweep, stroke: number | null, points: [number, number][]): Sweep {
  return points.reduce((s, [azDeg, altDeg]) => addReading(s, { azDeg, altDeg }, stroke), sweep);
}

describe("références de calage utilisables", () => {
  it("de nuit, Lune levée : Lune et Polaire, pas d'ombre", () => {
    expect(kinds("2026-12-18T19:45:00Z", 45.764, 4.8357)).toEqual(["moon", "polaris"]);
  });
  it("de jour, Soleil haut : l'ombre vise l'opposé du Soleil, vers le bas", () => {
    const date = new Date("2026-12-21T12:00:00Z");
    const refs = usableReferences(48.85, 2.35, date);
    expect(refs.map((r) => r.kind)).toContain("shadow");
    expect(refs.map((r) => r.kind)).not.toContain("polaris");
    const sun = sunPosition(date, 48.85, 2.35);
    const shadow = refs.find((r) => r.kind === "shadow")!;
    expect(shadow.target.azDeg).toBeCloseTo((sun.azDeg + 180) % 360, 6);
    expect(shadow.target.altDeg).toBeCloseTo(-sun.altDeg, 6);
  });
  it("hémisphère Sud : pas de Polaire", () => {
    expect(kinds("2026-12-18T19:45:00Z", -33.9, 18.4)).not.toContain("polaris");
  });
});

describe("tracé", () => {
  it("cumule l'angle parcouru, jonction 359° → 0° comprise, même hors tracé", () => {
    const s = trace(emptySweep, null, [
      [350, 5],
      [0, 5],
      [10, 5],
    ]);
    expect(s.travelDeg).toBeCloseTo(20, 6);
    expect(s.readings).toHaveLength(0);
    const t = trace(s, 1, [[5, 5]]);
    expect(t.travelDeg).toBeCloseTo(25, 6);
    expect(t.readings[0].travelDeg).toBeCloseTo(25, 6);
  });
  it("ignore les lectures du téléphone trop incliné", () => {
    const s = trace(emptySweep, 1, [
      [10, 5],
      [200, 88],
      [12, 5],
    ]);
    expect(s.readings).toHaveLength(2);
    expect(s.travelDeg).toBeCloseTo(2, 6);
  });

  it("garde un obstacle très proche, haut de 80° (toit, arbre à quelques mètres)", () => {
    const s = trace(emptySweep, 1, [
      [240, 70],
      [241, 80],
      [242, 84],
    ]);
    expect(s.readings.map((r) => r.altDeg)).toEqual([70, 80, 84]);
  });
  it("garde la hauteur maximale d'un degré dans un trait ; un nouveau trait la remplace", () => {
    let s = trace(emptySweep, 1, [
      [20.1, 8],
      [19.8, 12],
      [20.3, 9],
    ]);
    expect(sweepProfile(s).get(20)).toBe(12);
    s = trace(s, 2, [[20, 6]]);
    expect(sweepProfile(s).get(20)).toBe(6);
  });
});

describe("trous d'un trait", () => {
  it("comble un petit saut avec la plus haute des deux hauteurs, pas un grand", () => {
    const s = trace(emptySweep, 1, [
      [358, 4],
      [1, 6],
      [10, 2],
    ]);
    const profile = sweepProfile(s);
    expect(profile.get(359)).toBe(6);
    expect(profile.get(0)).toBe(6);
    expect(profile.has(5)).toBe(false);
  });
  it("ne relie pas deux traits différents", () => {
    const s = trace(trace(emptySweep, 1, [[20, 4]]), 2, [[22, 4]]);
    expect(sweepProfile(s).has(21)).toBe(false);
  });
});

describe("vitesse de rotation", () => {
  it("compte l'azimut à sa vraie valeur d'arc selon la hauteur", () => {
    expect(angularSpeedDegPerS({ azDeg: 359, altDeg: 0 }, { azDeg: 1, altDeg: 0 }, 100)).toBeCloseTo(20, 6);
    expect(angularSpeedDegPerS({ azDeg: 0, altDeg: 60 }, { azDeg: 2, altDeg: 60 }, 1000)).toBeCloseTo(1, 6);
    expect(angularSpeedDegPerS({ azDeg: 0, altDeg: 0 }, { azDeg: 0, altDeg: 3 }, 500)).toBeCloseTo(6, 6);
  });
});

describe("fermeture du tour", () => {
  it("répartit l'écart final selon l'angle parcouru", () => {
    const points: [number, number][] = [];
    for (let k = 0; k <= 360; k++) points.push([k % 360, 10 + k / 100]);
    const closed = closeLoop(trace(emptySweep, 1, points), 4);
    const profile = sweepProfile(closed);
    // La lecture faite à 180° (après la moitié du tour) est ramenée à 178°.
    expect(profile.get(178)).toBeCloseTo(11.8, 6);
    // La première lecture n'est pas déplacée ; la dernière (revenue au Nord) recule de 4°.
    expect(profile.get(0)).toBe(10);
    expect(profile.get(356)).toBeCloseTo(13.6, 6);
    expect(closed.closure).toEqual({ errorDeg: 4, fromTravelDeg: 0, travelDeg: 360 });
  });

  it("referme sur le point de départ du tracé : écart mesuré et réparti depuis ce point", () => {
    // 20° parcourus hors tracé depuis le calage, puis un tour tracé de 20° à 20° (380°).
    let s = trace(emptySweep, null, [[0, 30], [10, 30], [20, 32]]);
    const points: [number, number][] = [];
    for (let k = 0; k <= 360; k++) points.push([(20 + k) % 360, 32]);
    s = trace(s, 1, points);
    expect(startGap(emptySweep, { azDeg: 0, altDeg: 0 })).toBeNull();
    // Point de départ revisé : le capteur lit 22,5° au lieu de 20°.
    const gap = startGap(s, { azDeg: 22.5, altDeg: 31 });
    expect(gap?.errorDeg).toBeCloseTo(2.5, 6);
    expect(gap?.altGapDeg).toBeCloseTo(-1, 6);
    const closed = closeLoop(s, gap!.errorDeg);
    expect(closed.closure).toEqual({ errorDeg: 2.5, fromTravelDeg: 20, travelDeg: 380 });
    const profile = sweepProfile(closed);
    // Le point de départ n'est pas déplacé ; la lecture faite à mi-tour (200°) recule de 1,25°.
    expect(profile.get(20)).toBe(32);
    expect(profile.has(199)).toBe(true);
  });
});

describe("fin du relevé", () => {
  it("simplifie un secteur, arrondit à 0,5° et ramène les hauteurs négatives à 0", () => {
    const points: [number, number][] = [];
    for (let az = 100; az <= 120; az++) points.push([az, 5.2]);
    points.push([121, -3]);
    const r = finishSweep(trace(emptySweep, 1, points));
    expect(r.coveredDegrees).toHaveLength(22);
    expect(r.points).toEqual([
      { azimuth_deg: 100, altitude_deg: 5 },
      { azimuth_deg: 120, altitude_deg: 5 },
      { azimuth_deg: 121, altitude_deg: 0 },
    ]);
  });
  it("efface les à-coups de tremblement (pics isolés de 1 à 2°) et garde la marche", () => {
    const points: [number, number][] = [];
    for (let az = 0; az <= 60; az++) {
      const alt = az < 30 ? 20 : 45;
      points.push([az, az === 10 || az === 41 || az === 42 ? alt - 6 : alt]);
    }
    const r = finishSweep(trace(emptySweep, 1, points));
    expect(r.points).toEqual([
      { azimuth_deg: 0, altitude_deg: 20 },
      { azimuth_deg: 29, altitude_deg: 20 },
      { azimuth_deg: 30, altitude_deg: 45 },
      { azimuth_deg: 60, altitude_deg: 45 },
    ]);
  });
  it("un secteur à cheval sur le Nord reste d'un seul tenant", () => {
    const points: [number, number][] = [];
    for (let az = 350; az <= 370; az++) points.push([az % 360, 3]);
    const r = finishSweep(trace(emptySweep, 1, points));
    expect(r.points).toEqual([
      { azimuth_deg: 10, altitude_deg: 3 },
      { azimuth_deg: 350, altitude_deg: 3 },
    ]);
  });
});

describe("fusion avec l'horizon de la fiche", () => {
  const old = [
    { azimuth_deg: 0, altitude_deg: 10 },
    { azimuth_deg: 90, altitude_deg: 20 },
    { azimuth_deg: 180, altitude_deg: 30 },
    { azimuth_deg: 355, altitude_deg: 5 },
  ];
  it("ne remplace que les azimuts parcourus", () => {
    const covered = [350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const merged = mergeHorizon(
      old,
      [
        { azimuth_deg: 10, altitude_deg: 3 },
        { azimuth_deg: 350, altitude_deg: 2 },
      ],
      covered,
    );
    expect(merged).toEqual([
      { azimuth_deg: 10, altitude_deg: 3 },
      { azimuth_deg: 90, altitude_deg: 20 },
      { azimuth_deg: 180, altitude_deg: 30 },
      { azimuth_deg: 350, altitude_deg: 2 },
    ]);
  });
  it("un tour complet remplace tout", () => {
    const all = Array.from({ length: 360 }, (_, i) => i);
    const fresh = [{ azimuth_deg: 45, altitude_deg: 7 }];
    expect(mergeHorizon(old, fresh, all)).toEqual(fresh);
  });
});
