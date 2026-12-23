import { describe, expect, it } from "vitest";
import {
  ALL_CONSTELLATIONS,
  constellationName,
  constellationsLabel,
  toggleConstellation,
} from "./constellations";

describe("constellations", () => {
  it("couvre les 88 constellations, triées par nom français", () => {
    expect(ALL_CONSTELLATIONS).toHaveLength(88);
    expect(ALL_CONSTELLATIONS[0]).toBe("Aql"); // Aigle
    // « Écu » et « Éridan » se rangent à E, pas après Z
    expect(ALL_CONSTELLATIONS.at(-1)).toBe("Vel"); // Voiles
  });

  it("choix cumulable et libellé", () => {
    expect(constellationsLabel([])).toBe("Toutes");
    const both = toggleConstellation(toggleConstellation([], "Cep"), "Cas");
    expect(constellationsLabel(both)).toBe("Céphée, Cassiopée");
    expect(toggleConstellation(both, "Cep")).toEqual(["Cas"]);
    expect(constellationName("Xyz")).toBe("Xyz");
  });
});
