import { describe, expect, it } from "vitest";
import type { FramingAnalysis, OpticsSummary, Target } from "../types/astro";
import {
  framingLayout,
  isPointInFrame,
  orientationPresets,
  radecToTangentDeg,
  skyFieldDeg,
  skyPreviewPath,
  tangentDegToRadec,
} from "./framing";

const target = {
  id: "M31",
  ra_deg: 10.684708,
  dec_deg: 41.26875,
  major_axis_arcmin: 190,
  minor_axis_arcmin: 60,
  position_angle_deg: 35,
} as Target;

const optics = {
  fov_width_deg: 2,
  fov_height_deg: 1,
  fov_diagonal_deg: Math.hypot(2, 1),
} as OpticsSummary;

const framing = (over: Partial<FramingAnalysis> = {}) =>
  ({
    rows: 2,
    cols: 3,
    total_panels: 6,
    camera_pa_deg: 90,
    effective_fov_width_deg: 5,
    effective_fov_height_deg: 1.8,
    overlap_pct: 10,
    ...over,
  }) as FramingAnalysis;

describe("skyFieldDeg", () => {
  it("englobe la mosaïque avec 45 % de marge", () => {
    expect(skyFieldDeg(target, framing(), optics)).toBeCloseTo(5 * 1.45);
  });

  it("est borné entre 0,25° et 12°", () => {
    const tiny = { ...target, major_axis_arcmin: 1 };
    const small = { fov_width_deg: 0.1, fov_height_deg: 0.1, fov_diagonal_deg: 0.14 } as OpticsSummary;
    const f = framing({ effective_fov_width_deg: 0.1, effective_fov_height_deg: 0.1 });
    expect(skyFieldDeg(tiny, f, small)).toBe(0.25);
    expect(skyFieldDeg(target, framing({ effective_fov_width_deg: 20 }), optics)).toBe(12);
  });
});

describe("skyPreviewPath", () => {
  it("donne le chemin du PC (arrondis et taille 768)", () => {
    expect(skyPreviewPath(target, 7.25)).toBe(
      "/api/catalog/sky-preview?ra_deg=10.6847&dec_deg=41.2687&fov_deg=7.250&size_px=768",
    );
  });
});

describe("framingLayout", () => {
  it("place les panneaux de la mosaïque autour du centre", () => {
    const l = framingLayout(target, framing(), optics, 10, 440, true);
    expect(l.pxPerDeg).toBe(44);
    expect(l.panelW).toBe(88);
    expect(l.panelH).toBe(44);
    expect(l.panels).toHaveLength(6);
    expect(l.panels[0]).toEqual({ label: "P1", cx: -79.2, cy: -19.8 });
    expect(l.panels[5].label).toBe("P6");
    expect(l.mosaicActive).toBe(true);
  });

  it("champ natif : un seul cadre centré, sans numéro", () => {
    const l = framingLayout(target, framing(), optics, 10, 440, false);
    expect(l.mosaicActive).toBe(false);
    expect(l.hasMosaic).toBe(true);
    expect(l.panels).toEqual([{ label: "P1", cx: 0, cy: 0 }]);
  });

  it("ellipse de l'objet à l'échelle", () => {
    const l = framingLayout(target, framing(), optics, 10, 440, true);
    expect(l.objMajPx).toBeCloseTo((190 / 60) * 44);
    expect(l.objMinPx).toBeCloseTo((60 / 60) * 44);
    expect(l.objPa).toBe(35);
  });
});

describe("orientationPresets", () => {
  it("paysage : grand côté Est–Ouest, selon le sens du capteur", () => {
    expect(orientationPresets(optics)).toEqual({ landscapePa: 0, portraitPa: 90 });
    const tall = { ...optics, fov_width_deg: 1, fov_height_deg: 2 };
    expect(orientationPresets(tall)).toEqual({ landscapePa: 90, portraitPa: 0 });
  });
});

describe("projection gnomonique & inclusion dans le cadre", () => {
  it("aller-retour AD/Déc ⇄ plan tangent précis y compris à haute déclinaison (M81/M82)", () => {
    const tan = radecToTangentDeg(148.888, 69.065, 148.968, 69.68);
    expect(tan).not.toBeNull();
    expect(tan!.etaDeg).toBeCloseTo(0.615, 2);
    const back = tangentDegToRadec(148.888, 69.065, tan!.xiDeg, tan!.etaDeg);
    expect(back.raDeg).toBeCloseTo(148.968, 3);
    expect(back.decDeg).toBeCloseTo(69.68, 3);
  });

  it("détecte si un voisin tombe dans le cadre selon le décentrage et la rotation", () => {
    // Cadre 2°×1° à PA 0° centré en (0, 0) : un point à (0, 0.7°) est hors champ en hauteur
    expect(isPointInFrame(0, 0.7, 0, 0, 2, 1, 0)).toBe(false);
    // Décentré de +0.35° au Nord : le point à 0.7° entre dans le champ
    expect(isPointInFrame(0, 0.7, 0, 0.35, 2, 1, 0)).toBe(true);
    // Ou cadre tourné de 90° (grand côté Nord–Sud) : entre même sans décentrer
    expect(isPointInFrame(0, 0.7, 0, 0, 2, 1, 90)).toBe(true);
  });
});
