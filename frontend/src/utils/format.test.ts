import { describe, expect, it } from "vitest";
import type { TargetRequirements } from "../types/astro";
import {
  fitsSky,
  formatHoursRange,
  isStaleFrontend,
  matchesMosaicFilter,
  parseNumberInput,
  seasonSentence,
  todayIsoDate,
} from "./format";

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

describe("matchesMosaicFilter (tri du catalogue avec / sans mosaïque)", () => {
  it("« sans mosaïque » ne garde que les cibles tenant dans un seul champ", () => {
    expect(matchesMosaicFilter(1, "single")).toBe(true);
    expect(matchesMosaicFilter(4, "single")).toBe(false);
  });

  it("« mosaïque » ne garde que les cibles à plusieurs panneaux ; « tous » garde tout", () => {
    expect(matchesMosaicFilter(4, "mosaic")).toBe(true);
    expect(matchesMosaicFilter(1, "mosaic")).toBe(false);
    expect(matchesMosaicFilter(1, "all")).toBe(true);
    expect(matchesMosaicFilter(9, "all")).toBe(true);
  });
});

describe("isStaleFrontend (interface ouverte avant une mise à jour)", () => {
  it("signale une interface plus ancienne que le serveur en cours d'exécution", () => {
    expect(isStaleFrontend("0.11.1", "0.12.0")).toBe(true);
  });

  it("ne signale rien si les versions concordent ou si l'une est inconnue", () => {
    expect(isStaleFrontend("0.12.0", "0.12.0")).toBe(false);
    expect(isStaleFrontend("", "0.12.0")).toBe(false);
    expect(isStaleFrontend("0.12.0", "")).toBe(false);
  });
});

describe("exigences par cible (L4)", () => {
  const rural: TargetRequirements = {
    min_sky: "RURAL",
    max_bortle: 4,
    integration_hours: [3, 6],
    source: "estimate",
  };

  it("fitsSky compare le Bortle du site au Bortle maximal de la cible", () => {
    expect(fitsSky(rural, 4)).toBe(true);
    expect(fitsSky(rural, 2)).toBe(true);
    expect(fitsSky(rural, 5)).toBe(false);
  });

  it("formatHoursRange affiche une fourchette avec virgule décimale", () => {
    expect(formatHoursRange([3, 6])).toBe("3–6 h");
    expect(formatHoursRange([6, 22.5])).toBe("6–22,5 h");
  });
});

describe("seasonSentence (L5)", () => {
  const winter = { good_months: [10, 11, 12, 1, 2], best_month: 12 };

  it("distingue mois idéal, mois favorable et hors saison", () => {
    expect(seasonSentence(winter, 12)).toBe("Meilleure période : maintenant.");
    expect(seasonSentence(winter, 1)).toBe("Bonne période : maintenant (idéal en décembre).");
    expect(seasonSentence(winter, 6)).toBe("Revenir en décembre.");
  });

  it("signale une cible jamais favorable", () => {
    expect(seasonSentence({ good_months: [], best_month: null }, 3)).toBe(
      "Jamais bien placée depuis ce site.",
    );
  });
});
