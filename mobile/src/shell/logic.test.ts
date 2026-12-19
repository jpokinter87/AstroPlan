import { describe, expect, it } from "vitest";
import type { RigWithOptics, Site } from "@shared/types/astro";
import {
  decideBack,
  fittedFontSize,
  formatNightLabel,
  parentView,
  pickSelection,
  SETTINGS_HOME,
  shiftNight,
  systemBarsFor,
  type TabId,
} from "./logic";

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
  const home = SETTINGS_HOME;
  const base = {
    sheetOpen: false,
    tab: "tonight" as TabId,
    settingsView: home,
    targetOpen: false,
    photoOpen: false,
    sightOpen: false,
  };

  it("ferme d'abord la feuille ouverte", () => {
    expect(decideBack({ ...base, sheetOpen: true, tab: "targets" })).toBe("close-sheet");
    expect(
      decideBack({ ...base, sheetOpen: true, tab: "settings", settingsView: { screen: "sites" } }),
    ).toBe("close-sheet");
  });

  it("remonte d'un niveau dans Réglages avant de quitter l'onglet", () => {
    expect(
      decideBack({ ...base, tab: "settings", settingsView: { screen: "site", siteId: "a" } }),
    ).toBe("settings-up");
    expect(decideBack({ ...base, tab: "settings" })).toBe("go-tonight");
  });

  it("ferme la fiche d'une cible avant de quitter l'onglet Cibles", () => {
    const state = { ...base, tab: "targets" as TabId, targetOpen: true };
    expect(decideBack(state)).toBe("close-target");
    expect(decideBack({ ...state, sheetOpen: true })).toBe("close-sheet");
  });

  it("ferme aussi la fiche ouverte depuis « Ce soir »", () => {
    expect(decideBack({ ...base, targetOpen: true })).toBe("close-target");
  });

  it("quitte le viseur d'horizon avant de remonter de la fiche du site", () => {
    const state = { ...base, tab: "settings" as TabId, settingsView: { screen: "site", siteId: "a" } as const };
    expect(decideBack({ ...state, sightOpen: true })).toBe("close-sight");
    expect(decideBack(state)).toBe("settings-up");
  });

  it("ferme la Photo HD avant la fiche de la cible", () => {
    const state = { ...base, tab: "targets" as TabId, targetOpen: true, photoOpen: true };
    expect(decideBack(state)).toBe("close-photo");
  });

  it("revient à « Ce soir », puis met l'application en arrière-plan", () => {
    expect(decideBack({ ...base, tab: "targets" })).toBe("go-tonight");
    expect(decideBack(base)).toBe("background");
  });
});

describe("écrans de Réglages", () => {
  it("une fiche remonte à sa liste, une liste à l'accueil, l'accueil à rien", () => {
    expect(parentView({ screen: "site", siteId: "" })).toEqual({ screen: "sites" });
    expect(parentView({ screen: "rig", rigId: "x" })).toEqual({ screen: "rigs" });
    expect(parentView({ screen: "config" })).toEqual(SETTINGS_HOME);
    expect(parentView(SETTINGS_HOME)).toBeNull();
  });
});

describe("fittedFontSize", () => {
  it("garde la taille de base quand le titre tient", () => {
    expect(fittedFontSize(21, 200, 300, 14)).toBe(21);
  });
  it("réduit proportionnellement un titre trop long", () => {
    expect(fittedFontSize(21, 600, 400, 10)).toBe(14);
  });
  it("ne descend pas sous le plancher", () => {
    expect(fittedFontSize(21, 2000, 300, 14)).toBe(14);
  });
});
