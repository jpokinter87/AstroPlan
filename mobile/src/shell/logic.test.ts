import { describe, expect, it } from "vitest";
import type { RigWithOptics, Site } from "@shared/types/astro";
import { decideBack, formatNightLabel, pickSelection, shiftNight, systemBarsFor } from "./logic";

const site = (id: string, is_default = false) => ({ id, name: id, is_default }) as Site;
const rig = (id: string, is_default = false) => ({ rig: { id, name: id, is_default } }) as RigWithOptics;

describe("date de la nuit", () => {
  it("affiche un libellé court en français", () => {
    expect(formatNightLabel("2026-12-19")).toBe("sam. 19 déc.");
  });

  it("passe d'un mois et d'une année à l'autre", () => {
    expect(shiftNight("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftNight("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("sélection site et matériel", () => {
  it("prend les choix par défaut au démarrage", () => {
    expect(pickSelection([site("a"), site("b", true)], [rig("x"), rig("y", true)], {})).toEqual({
      siteId: "b",
      rigId: "y",
    });
  });

  it("garde le choix courant s'il existe encore, sinon revient au défaut", () => {
    const sites = [site("a", true), site("b")];
    const rigs = [rig("x", true)];
    expect(pickSelection(sites, rigs, { siteId: "b", rigId: "x" })).toEqual({ siteId: "b", rigId: "x" });
    expect(pickSelection(sites, rigs, { siteId: "supprimé", rigId: "x" }).siteId).toBe("a");
  });

  it("prend le premier quand aucun n'est marqué par défaut, rien quand la liste est vide", () => {
    expect(pickSelection([site("a"), site("b")], [], {})).toEqual({ siteId: "a", rigId: "" });
  });
});

describe("barres système Android", () => {
  it("masquées en Nuit rouge pour ne laisser aucune icône blanche", () => {
    expect(systemBarsFor("night")).toEqual({ hidden: true, style: "DARK" });
  });

  it("icônes claires sur fond sombre, sombres sur fond clair", () => {
    expect(systemBarsFor("dusk")).toEqual({ hidden: false, style: "DARK" });
    expect(systemBarsFor("day")).toEqual({ hidden: false, style: "LIGHT" });
  });
});

describe("bouton retour Android", () => {
  it("ferme d'abord la feuille ouverte", () => {
    expect(decideBack({ sheetOpen: true, tab: "targets" })).toBe("close-sheet");
  });

  it("revient à « Ce soir », puis met l'application en arrière-plan", () => {
    expect(decideBack({ sheetOpen: false, tab: "settings" })).toBe("go-tonight");
    expect(decideBack({ sheetOpen: false, tab: "tonight" })).toBe("background");
  });
});
