import { describe, expect, it } from "vitest";
import {
  buildSurveyImageUrl,
  frameLegend,
  overlayFovDeg,
  parseStoredRigIds,
  pickInitialImageSource,
  readableFramePaDeg,
  rigFrameColor,
} from "./TargetImageModal";
import type { TargetReferenceImage } from "../types/astro";

const baseRef: TargetReferenceImage = {
  target_id: "NGC660",
  available: true,
  image_url: "/api/catalog/NGC660/reference-image/file",
  original_url: "https://upload.wikimedia.org/wikipedia/commons/9/9d/NGC660.jpg",
  page_url: "https://commons.wikimedia.org/wiki/File:NGC660.jpg",
  title: "NGC 660",
  author: "Gemini Observatory",
  license: "Public domain",
  license_url: null,
  width: 3844,
  height: 2298,
  recommended_fov_deg: 0.304,
  recommended_survey: "panstarrs",
  aladin_url: "https://aladin.cds.unistra.fr/AladinLite/",
  offline: false,
};

describe("TargetImageModal helpers", () => {
  it("privilégie la photo libre Wikimedia quand elle est disponible", () => {
    expect(pickInitialImageSource(baseRef)).toBe("wikimedia");
  });

  it("bascule automatiquement sur le relevé HD recommandé sans photo Wikimedia", () => {
    expect(
      pickInitialImageSource({
        ...baseRef,
        available: false,
        image_url: null,
        recommended_survey: "panstarrs",
      }),
    ).toBe("panstarrs");

    expect(
      pickInitialImageSource({
        ...baseRef,
        available: false,
        image_url: null,
        recommended_survey: "dss2",
      }),
    ).toBe("dss2");
  });

  it("construit une URL sky-preview HD valide avec le relevé choisi", () => {
    const url = buildSurveyImageUrl({ ra_deg: 25.76, dec_deg: 13.645 }, 0.304, "legacy", 1280);
    expect(url).toBe(
      "/api/catalog/sky-preview?ra_deg=25.7600&dec_deg=13.6450&fov_deg=0.304&size_px=1280&survey=legacy",
    );
  });
});

describe("Cadres des rigs sur la Photo HD", () => {
  it("attribue des couleurs distinctes puis recommence la palette", () => {
    const colors = [0, 1, 2, 3, 4, 5].map(rigFrameColor);
    expect(new Set(colors).size).toBe(6);
    expect(rigFrameColor(6)).toBe(rigFrameColor(0));
  });

  it("garde le champ recommandé quand aucun cadre ne le dépasse", () => {
    expect(overlayFovDeg(1.2, [])).toBe(1.2);
    expect(overlayFovDeg(1.2, [{ width_deg: 0.6, height_deg: 0.4 }])).toBe(1.2);
  });

  it("élargit le champ pour contenir la diagonale du plus grand cadre", () => {
    const fov = overlayFovDeg(0.3, [
      { width_deg: 0.7, height_deg: 1.28 },
      { width_deg: 0.3, height_deg: 0.2 },
    ]);
    expect(fov).toBeCloseTo(1.1 * Math.hypot(0.7, 1.28), 6);
  });

  it("plafonne le champ à 15° (limite du relevé)", () => {
    expect(overlayFovDeg(0.5, [{ width_deg: 14, height_deg: 10 }])).toBe(15);
  });

  it("légende le rig et signale une mosaïque nécessaire", () => {
    expect(frameLegend("Seestar S50", { rows: 1, cols: 1 })).toBe("Seestar S50");
    expect(frameLegend("Seestar S50", { rows: 2, cols: 3 })).toBe("Seestar S50 · mosaïque 2×3");
  });

  it("ramène l'angle du cadre dans ]−90°, 90°] pour garder la légende lisible", () => {
    expect(readableFramePaDeg(0)).toBe(0);
    expect(readableFramePaDeg(90)).toBe(90);
    expect(readableFramePaDeg(163)).toBe(-17);
    expect(readableFramePaDeg(270)).toBe(90);
    expect(readableFramePaDeg(-120)).toBe(60);
  });

  it("relit la sélection mémorisée en ignorant les valeurs invalides", () => {
    expect(parseStoredRigIds(null)).toEqual([]);
    expect(parseStoredRigIds("pas du json")).toEqual([]);
    expect(parseStoredRigIds('{"a":1}')).toEqual([]);
    expect(parseStoredRigIds('["r1", 3, "r2"]')).toEqual(["r1", "r2"]);
  });
});
