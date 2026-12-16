import { describe, expect, it } from "vitest";
import { thumbnailUrl } from "./TargetThumbnail";

describe("thumbnailUrl", () => {
  it("encode l'identifiant de la cible dans l'URL de la miniature", () => {
    expect(thumbnailUrl("M31")).toBe("/api/catalog/M31/thumbnail");
    expect(thumbnailUrl("SH2-101 A")).toBe("/api/catalog/SH2-101%20A/thumbnail");
  });
});
