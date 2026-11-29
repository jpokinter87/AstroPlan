import { describe, expect, it } from "vitest";
import { todayIsoDate } from "./format";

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
