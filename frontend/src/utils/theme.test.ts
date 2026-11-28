import { describe, expect, it } from "vitest";
import { resolveThemeChoice, sunAltitudeDeg } from "./theme";

describe("DriftApp theme resolver", () => {
  it("honors explicit theme choices", () => {
    expect(resolveThemeChoice("dusk")).toBe("dusk");
    expect(resolveThemeChoice("night")).toBe("night");
    expect(resolveThemeChoice("day")).toBe("day");
  });

  it("resolves auto theme from solar altitude", () => {
    // Lyon midi UTC en été -> Soleil haut -> day
    const noonSummer = new Date("2026-06-21T12:00:00Z");
    expect(sunAltitudeDeg(noonSummer, 45.764, 4.8357)).toBeGreaterThan(50);
    expect(resolveThemeChoice("auto", { lat: 45.764, lon: 4.8357 }, noonSummer)).toBe("day");

    // Lyon minuit UTC en hiver -> Soleil très bas -> night
    const midnightWinter = new Date("2026-12-15T00:00:00Z");
    expect(sunAltitudeDeg(midnightWinter, 45.764, 4.8357)).toBeLessThan(-40);
    expect(resolveThemeChoice("auto", { lat: 45.764, lon: 4.8357 }, midnightWinter)).toBe("night");
  });
});
