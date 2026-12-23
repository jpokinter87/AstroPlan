import { describe, expect, it } from "vitest";
import type { CatalogTonightItem } from "@shared/types/astro";
import { DEFAULT_TARGET_FILTERS, extraFilterCount, filterItems, seasonMonth } from "./filters";

const item = (
  id: string,
  opts: { az?: number | null; difficulty?: string; maxBortle?: number } = {},
) =>
  ({
    target: { id, difficulty: opts.difficulty ?? "facile" },
    best_azimuth_deg: opts.az === undefined ? 180 : opts.az,
    requirements: { max_bortle: opts.maxBortle ?? 9 },
  }) as unknown as CatalogTonightItem;

const ctx = { seasons: null, bortle: 5, nightDate: "2026-12-19" };
const ids = (list: CatalogTonightItem[]) => list.map((i) => i.target.id);

describe("filtres des cibles", () => {
  const items = [
    item("M31", { az: 10 }),
    item("M42", { az: 180, difficulty: "intermediaire" }),
    item("NGC 3718", { az: null, maxBortle: 3 }),
  ];

  it("ne retire rien avec les réglages par défaut", () => {
    expect(ids(filterItems(items, DEFAULT_TARGET_FILTERS, ctx))).toEqual(["M31", "M42", "NGC 3718"]);
  });

  it("Débutant, Mon ciel et direction se cumulent", () => {
    const f = { ...DEFAULT_TARGET_FILTERS, beginnerOnly: true };
    expect(ids(filterItems(items, f, ctx))).toEqual(["M31", "NGC 3718"]);
    expect(ids(filterItems(items, { ...f, skyFitOnly: true }, ctx))).toEqual(["M31"]);
    expect(ids(filterItems(items, { ...DEFAULT_TARGET_FILTERS, direction: "S" }, ctx))).toEqual(["M42"]);
  });

  it("Saison : mois de la nuit ou mois choisi", () => {
    const seasons = {
      M31: { good_months: [10, 11, 12], best_month: 11 },
      M42: { good_months: [1, 2], best_month: 1 },
    };
    const f = { ...DEFAULT_TARGET_FILTERS, season: "current" as const };
    // NGC 3718 sans saison calculée reste visible (comme sur PC)
    expect(ids(filterItems(items, f, { ...ctx, seasons }))).toEqual(["M31", "NGC 3718"]);
    expect(ids(filterItems(items, { ...f, season: 2 }, { ...ctx, seasons }))).toEqual([
      "M42",
      "NGC 3718",
    ]);
    expect(seasonMonth("all", "2026-12-19")).toBeNull();
  });

  it("compte les réglages actifs de « Plus de filtres »", () => {
    expect(extraFilterCount(DEFAULT_TARGET_FILTERS)).toBe(0);
    expect(
      extraFilterCount({
        ...DEFAULT_TARGET_FILTERS,
        objectTypes: ["PN", "RN"], // compte pour un seul réglage
        direction: "N",
        season: 3,
        curatedOnly: false,
        constellations: ["Cep", "Cas"],
        sort: "moon",
        beginnerOnly: true, // puce rapide : non comptée
      }),
    ).toBe(6);
    expect(extraFilterCount({ ...DEFAULT_TARGET_FILTERS, season: "current" })).toBe(0);
  });
});
