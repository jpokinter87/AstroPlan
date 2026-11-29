import { describe, expect, it } from "vitest";
import { parseNumberInput, todayIsoDate } from "./format";

describe("todayIsoDate (I8)", () => {
  it("retourne la date de la veille entre 00:00 et 05:59 (nuit astronomique en cours)", () => {
    expect(todayIsoDate(new Date(2026, 10, 29, 1, 30, 0))).toBe("2026-11-28");
    expect(todayIsoDate(new Date(2026, 0, 1, 0, 15, 0))).toBe("2025-12-31");
  });

  it("retourne la date du jour à partir de 06:00", () => {
    expect(todayIsoDate(new Date(2026, 10, 29, 6, 0, 0))).toBe("2026-11-29");
    expect(todayIsoDate(new Date(2026, 10, 29, 21, 0, 0))).toBe("2026-11-29");
  });
});

describe("parseNumberInput (saisie manuelle des champs numériques)", () => {
  it("accepte entiers, décimales au point ou à la virgule", () => {
    expect(parseNumberInput("356")).toBe(356);
    expect(parseNumberInput("355.6")).toBe(355.6);
    expect(parseNumberInput("355,6")).toBe(355.6);
    expect(parseNumberInput(" -12.5 ")).toBe(-12.5);
  });

  it("ignore les états transitoires vides ou invalides au lieu de les convertir en 0", () => {
    expect(parseNumberInput("")).toBeNull();
    expect(parseNumberInput("   ")).toBeNull();
    expect(parseNumberInput("-")).toBeNull();
    expect(parseNumberInput("abc")).toBeNull();
  });
});
