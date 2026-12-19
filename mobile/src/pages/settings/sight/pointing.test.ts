import { describe, expect, it } from "vitest";
import { azDiffDeg, pointingFromEuler, pointingFromQuaternion, summarize } from "./pointing";

const S = Math.SQRT1_2;

describe("direction visée par la caméra arrière", () => {
  it("téléphone debout face au Nord : azimut 0°, hauteur 0°", () => {
    const p = pointingFromEuler(0, 90, 0);
    expect(p.azDeg).toBeCloseTo(0, 6);
    expect(p.altDeg).toBeCloseTo(0, 6);
  });
  it("alpha tourne dans le sens inverse des aiguilles : 270° → Est", () => {
    expect(pointingFromEuler(270, 90, 0).azDeg).toBeCloseTo(90, 6);
    expect(pointingFromEuler(90, 90, 0).azDeg).toBeCloseTo(270, 6);
  });
  it("téléphone basculé en arrière de 45° : vise 45° de hauteur", () => {
    expect(pointingFromEuler(0, 135, 0).altDeg).toBeCloseTo(45, 6);
  });
  it("téléphone à plat, écran vers le ciel : vise le sol", () => {
    expect(pointingFromEuler(0, 0, 0).altDeg).toBeCloseTo(-90, 6);
  });
  it("le quaternion donne la même visée que les angles", () => {
    // Rotation de 90° autour de X (beta = 90°), puis de −90° autour de Z (alpha = 270°).
    const q = pointingFromQuaternion([0.5, -0.5, -0.5, 0.5]);
    expect(q.azDeg).toBeCloseTo(90, 6);
    expect(q.altDeg).toBeCloseTo(0, 6);
    expect(pointingFromQuaternion([S, 0, 0, S]).azDeg).toBeCloseTo(0, 6);
  });
});

describe("moyenne et dispersion", () => {
  it("moyenne l'azimut autour du Nord sans saut à 360°", () => {
    const s = summarize([
      { azDeg: 359, altDeg: 10 },
      { azDeg: 1, altDeg: 12 },
    ]);
    expect(azDiffDeg(s.azDeg, 0)).toBeCloseTo(0, 6);
    expect(s.altDeg).toBeCloseTo(11, 6);
    expect(s.azSpreadDeg).toBeCloseTo(1, 2);
    expect(s.altSpreadDeg).toBeCloseTo(1, 6);
  });
  it("écart d'azimut signé", () => {
    expect(azDiffDeg(2, 358)).toBeCloseTo(4, 6);
    expect(azDiffDeg(358, 2)).toBeCloseTo(-4, 6);
  });
});
