import { describe, expect, it } from "vitest";
import { buildSurveyImageUrl, pickInitialImageSource } from "./TargetImageModal";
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
