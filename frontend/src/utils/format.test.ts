import { describe, expect, it } from "vitest";
import type { ExposureAdvice, TargetRequirements } from "../types/astro";
import {
  exposureLabel,
  exposureTonight,
  formatExposureHours,
  moonlessHint,
  slotExposureShare,
  ALL_OBJECT_TYPES,
  asiairAngleDeg,
  azimuthSector,
  isFrontendAheadOfServer,
  fitsSky,
  formatHoursRange,
  isStaleFrontend,
  matchesDirection,
  matchesMosaicFilter,
  matchesSeason,
  moonDistanceLabel,
  normalizeMapClick,
  objectTypesLabel,
  paFromAsiairDeg,
  parseNumberInput,
  seasonSentence,
  sectorCrossings,
  SKY_CHOICES,
  skyLevelForBortle,
  sortCatalogItems,
  todayIsoDate,
  toggleObjectType,
  formatRaHms,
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

describe("direction (L6)", () => {
  it("azimuthSector découpe en 8 secteurs de 45° centrés sur les points cardinaux", () => {
    expect(azimuthSector(0)).toBe("N");
    expect(azimuthSector(360)).toBe("N");
    expect(azimuthSector(22.49)).toBe("N");
    expect(azimuthSector(22.5)).toBe("NE");
    expect(azimuthSector(180)).toBe("S");
    expect(azimuthSector(337.49)).toBe("NO");
    expect(azimuthSector(337.5)).toBe("N");
    expect(azimuthSector(-90)).toBe("O");
  });

  it("matchesDirection exclut les cibles jamais visibles", () => {
    expect(matchesDirection(170, "S")).toBe(true);
    expect(matchesDirection(170, "SE")).toBe(false);
    expect(matchesDirection(null, "S")).toBe(false);
    expect(matchesDirection(null, "all")).toBe(true);
  });

  it("sectorCrossings marque le lever puis chaque changement de secteur", () => {
    expect(sectorCrossings([100, 110, 140, 170, 200], [-5, 10, 30, 40, 35])).toEqual([
      { index: 1, label: "E" },
      { index: 2, label: "SE" },
      { index: 3, label: "S" },
    ]);
  });
});

describe("ciel décrit en mots (L7)", () => {
  it("chaque choix règle un Bortle qui retombe sur son propre niveau", () => {
    expect(SKY_CHOICES.map((c) => c.bortle)).toEqual([8, 6, 4, 2]);
    for (const choice of SKY_CHOICES) expect(skyLevelForBortle(choice.bortle)).toBe(choice.level);
  });

  it("skyLevelForBortle suit les plages des exigences (≤2, ≤4, ≤7, sinon ville)", () => {
    expect([1, 2, 3, 4, 5, 7, 8, 9].map(skyLevelForBortle)).toEqual([
      "DARK",
      "DARK",
      "RURAL",
      "RURAL",
      "SUBURBAN",
      "SUBURBAN",
      "CITY",
      "CITY",
    ]);
  });
});

describe("isFrontendAheadOfServer (serveur non redémarré après mise à jour)", () => {
  it("compare les versions numériquement", () => {
    expect(isFrontendAheadOfServer("0.20.5", "0.10.1")).toBe(true);
    expect(isFrontendAheadOfServer("0.10.0", "0.9.2")).toBe(true);
    expect(isFrontendAheadOfServer("1.0.0", "0.99.9")).toBe(true);
  });

  it("faux si versions égales, serveur plus récent ou version inconnue", () => {
    expect(isFrontendAheadOfServer("0.20.5", "0.20.5")).toBe(false);
    expect(isFrontendAheadOfServer("0.9.2", "0.10.0")).toBe(false);
    expect(isFrontendAheadOfServer("", "0.10.0")).toBe(false);
    expect(isFrontendAheadOfServer("0.20.5", "")).toBe(false);
  });
});

describe("matchesSeason (audit croisé m5)", () => {
  const seasons = { M42: { good_months: [11, 12, 1], best_month: 12 } };
  it("filtre les cibles dont la saison est calculée", () => {
    expect(matchesSeason(seasons, "M42", 12)).toBe(true);
    expect(matchesSeason(seasons, "M42", 7)).toBe(false);
    expect(matchesSeason(seasons, "M42", null)).toBe(true);
  });
  it("ne masque ni les cibles sans saison calculée (OpenNGC) ni la liste pendant le chargement", () => {
    expect(matchesSeason(seasons, "NGC7000_OPENNGC", 7)).toBe(true);
    expect(matchesSeason(null, "M42", 7)).toBe(true);
  });
});

describe("normalizeMapClick (audit croisé m7)", () => {
  it("borne la latitude, ramène la longitude dans [-180, 180) et arrondit à 1e-4", () => {
    expect(normalizeMapClick(95.2, 10)).toEqual([90, 10]);
    expect(normalizeMapClick(-97, 190.123456)).toEqual([-90, -169.8765]);
    expect(normalizeMapClick(45.123456, -4.5)).toEqual([45.1235, -4.5]);
  });
});

describe("angle ASIAIR", () => {
  it("vaut le PA du haut du capteur − 90°, modulo 180°", () => {
    // NGC 3432 cadrée par Serge : AstroPlan 125°, ASIAIR 35° (05/12/2026)
    expect(asiairAngleDeg(125)).toBe(35);
    expect(asiairAngleDeg(0)).toBe(90);
    expect(asiairAngleDeg(90)).toBe(0);
    expect(asiairAngleDeg(179)).toBe(89);
  });

  it("se convertit en PA dans l'autre sens", () => {
    for (const pa of [0, 5, 35, 90, 125, 175]) {
      expect(paFromAsiairDeg(asiairAngleDeg(pa))).toBe(pa);
    }
  });
});

describe("toggleObjectType", () => {
  it("ajoute un type puis le retire, dans l'ordre de la liste des types", () => {
    const two = toggleObjectType(toggleObjectType([], "DN"), "RN");
    expect(two).toEqual(["RN", "DN"]);
    expect(toggleObjectType(two, "RN")).toEqual(["DN"]);
  });

  it("revient à « tous » (liste vide) quand tous les types sont cochés", () => {
    const allButOne = ALL_OBJECT_TYPES.filter((t) => t !== "G");
    expect(toggleObjectType(allButOne, "G")).toEqual([]);
  });
});

describe("objectTypesLabel", () => {
  it("résume le choix des types", () => {
    expect(objectTypesLabel([])).toBe("Tous les types");
    expect(objectTypesLabel(["G"])).toBe("Galaxie");
    expect(objectTypesLabel(["RN", "DN"])).toBe("2 types : RN, DN");
  });
});

describe("formatRaHms (m6 : pas de « 60s »)", () => {
  it("reporte l'arrondi des secondes sur les minutes et les heures", () => {
    expect(formatRaHms(14.9999)).toBe("01h 00m 00s");
    expect(formatRaHms(359.9999)).toBe("00h 00m 00s");
    expect(formatRaHms(83.6331)).toBe("05h 34m 32s");
  });
});

describe("tri du catalogue par distance à la Lune", () => {
  const item = (id: string, sep: number | null, minutes = 120) => ({
    id,
    min_moon_separation_deg: sep,
    total_visible_minutes: minutes,
    exposure: { tonight_pct: 0 },
  });
  const items = [item("près", 8.6), item("cachée", null, 0), item("loin", 106.4), item("couchée", null)];

  it("met les plus éloignées d'abord et les non visibles à la fin", () => {
    expect(sortCatalogItems(items, "moon").map((i) => i.id)).toEqual([
      "couchée",
      "loin",
      "près",
      "cachée",
    ]);
    expect(sortCatalogItems(items, "default")).toBe(items);
  });

  it("affiche la distance", () => {
    expect(items.map(moonDistanceLabel)).toEqual(["Lune à 9°", "", "Lune à 106°", "sans Lune"]);
  });
});

describe("temps de pose conseillé", () => {
  const advice: ExposureAdvice = {
    total_hours: 4.5,
    moonless_hours: 4.5,
    remaining_hours: 4.5,
    slot_start_utc: "2026-12-09T20:00:00Z",
    slot_end_utc: "2026-12-10T00:30:00Z",
    slot_minutes: 270,
    tonight_pct: 100,
    nights: 1,
    rationale_fr: "",
  };
  const long = { ...advice, total_hours: 12, remaining_hours: 12, tonight_pct: 37.5, nights: 3 };
  const hidden = { ...advice, nights: null, slot_start_utc: null, slot_end_utc: null };

  it("résume la durée et le nombre de nuits", () => {
    expect(exposureLabel(advice)).toBe("Pose\u00a04\u00a0h\u00a030");
    expect(exposureLabel(long)).toBe("Pose\u00a012\u00a0h\u00a0(3\u00a0nuits)");
    expect(moonlessHint(advice)).toBeNull();
    expect(moonlessHint(long)).toBe("Sans Lune : 4 h 30");
    expect(formatExposureHours(100)).toBe("100 h ou plus");
  });

  it("dit ce que la nuit permet", () => {
    const tz = "Europe/Paris";
    expect(exposureTonight(advice, tz)).toBe(
      "Créneau conseillé : 21:00 → 01:30 (4 h 30). Réalisable cette nuit.",
    );
    expect(exposureTonight(long, tz)).toMatch(/soit 38\u00a0% du temps : compter 3 nuits/);
    expect(exposureTonight(hidden, tz)).toBe("Non visible cette nuit.");
    expect(exposureTonight({ ...hidden, remaining_hours: 0 }, tz)).toMatch(/déjà atteint/);
  });

  it("compare un créneau du programme au temps restant", () => {
    expect(slotExposureShare({ duration_minutes: 260, exposure: advice })).toBe("Ce créneau suffit");
    expect(slotExposureShare({ duration_minutes: 135, exposure: advice })).toBe(
      "Ce créneau en couvre 50\u00a0%",
    );
    expect(slotExposureShare({ duration_minutes: 135 })).toBeNull(); // ancienne session
  });

  it("trie par part réalisable, en gardant l'ordre de la sélection à égalité", () => {
    const item = (id: string, tonight_pct: number) => ({
      id,
      total_visible_minutes: 60,
      min_moon_separation_deg: null,
      exposure: { tonight_pct },
    });
    const items = [item("a", 40), item("b", 100), item("c", 0), item("d", 100), item("e", 70)];
    expect(sortCatalogItems(items, "exposure").map((i) => i.id)).toEqual(["b", "d", "e", "a", "c"]);
  });
});
