import { describe, expect, it } from "vitest";
import type { ImportReport } from "../types/astro";
import { describeImportReport } from "./configExchange";

const EMPTY: ImportReport = {
  dry_run: true,
  sites_new: [],
  sites_updated: [],
  sites_unchanged: [],
  rigs_new: [],
  rigs_updated: [],
  rigs_unchanged: [],
  orientations_new: 0,
  orientations_updated: 0,
  default_site_name: null,
  default_rig_name: null,
};

describe("describeImportReport", () => {
  it("ne dit rien quand tout est identique", () => {
    expect(describeImportReport({ ...EMPTY, sites_unchanged: ["Jardin"] })).toEqual([]);
  });

  it("résume les sites, le matériel, les orientations et les choix par défaut", () => {
    const lines = describeImportReport({
      ...EMPTY,
      sites_new: ["Jardin", "Montagne"],
      sites_updated: ["Plage"],
      rigs_updated: ["S50"],
      orientations_new: 1,
      default_site_name: "Montagne",
    });
    expect(lines).toEqual([
      "Sites : 2 nouveaux (Jardin, Montagne), 1 modifié (Plage)",
      "Matériel : 1 modifié (S50)",
      "Orientations du capteur : 1 nouvelle",
      "Site par défaut : Montagne",
    ]);
  });

  it("abrège les longues listes de noms", () => {
    const [line] = describeImportReport({ ...EMPTY, sites_new: ["A", "B", "C", "D"] });
    expect(line).toBe("Sites : 4 nouveaux (A, B, C…)");
  });
});
