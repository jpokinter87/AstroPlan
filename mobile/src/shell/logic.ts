/** Logique de la coquille mobile (sans React), testée par vitest. */
import type { RigWithOptics, Site } from "@shared/types/astro";
import type { ResolvedTheme } from "@shared/utils/theme";

export type TabId = "tonight" | "targets" | "settings";

const NIGHT_LABEL = new Intl.DateTimeFormat("fr-FR", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** « ven. 19 déc. » pour la nuit commençant le 2026-12-19. */
export function formatNightLabel(isoDate: string): string {
  return NIGHT_LABEL.format(new Date(`${isoDate}T12:00:00Z`));
}

export function shiftNight(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface Selection {
  siteId: string;
  rigId: string;
}

/** Garde le site et le rig choisis s'ils existent encore ; sinon ceux par défaut, sinon le premier. */
export function pickSelection(
  sites: Site[],
  rigs: RigWithOptics[],
  current: Partial<Selection>,
): Selection {
  const siteId = sites.some((s) => s.id === current.siteId)
    ? current.siteId!
    : (sites.find((s) => s.is_default) ?? sites[0])?.id ?? "";
  const rigId = rigs.some((r) => r.rig.id === current.rigId)
    ? current.rigId!
    : (rigs.find((r) => r.rig.is_default) ?? rigs[0])?.rig.id ?? "";
  return { siteId, rigId };
}

/**
 * Nuit rouge : barres masquées (aucune icône système blanche dans l'application).
 * Sinon `DARK` = icônes claires sur fond sombre, `LIGHT` = icônes sombres sur fond clair.
 */
export function systemBarsFor(theme: ResolvedTheme): { hidden: boolean; style: "DARK" | "LIGHT" } {
  return { hidden: theme === "night", style: theme === "day" ? "LIGHT" : "DARK" };
}

/** Écrans de Réglages : accueil, listes, puis fiche d'un site ou d'un rig (id vide = création). */
export type SettingsView =
  | { screen: "home" }
  | { screen: "sites" }
  | { screen: "site"; siteId: string }
  | { screen: "rigs" }
  | { screen: "rig"; rigId: string }
  | { screen: "config" };

export const SETTINGS_HOME: SettingsView = { screen: "home" };

/** Écran parent (retour d'un niveau) ; `null` à l'accueil de Réglages. */
export function parentView(view: SettingsView): SettingsView | null {
  switch (view.screen) {
    case "home":
      return null;
    case "site":
      return { screen: "sites" };
    case "rig":
      return { screen: "rigs" };
    default:
      return SETTINGS_HOME;
  }
}

export type BackAction =
  | "close-sight"
  | "close-photo"
  | "close-sheet"
  | "close-target"
  | "settings-up"
  | "go-tonight"
  | "background";

/** Retour Android : viseur d'horizon ouvert -> le quitter ; Photo HD ouverte -> la fermer ; feuille ouverte -> la fermer ; fiche d'une cible (dans l'onglet courant) -> revenir à la liste ou au programme ;
 * sous-écran de Réglages -> remonter d'un niveau ; autre onglet -> Ce soir ; sinon arrière-plan
 * (le moteur reste chargé, la réouverture est immédiate). */
export function decideBack(state: {
  sheetOpen: boolean;
  tab: TabId;
  settingsView: SettingsView;
  targetOpen: boolean;
  photoOpen: boolean;
  sightOpen: boolean;
}): BackAction {
  if (state.sightOpen) return "close-sight";
  if (state.photoOpen) return "close-photo";
  if (state.sheetOpen) return "close-sheet";
  if (state.targetOpen) return "close-target";
  if (state.tab === "settings" && parentView(state.settingsView)) return "settings-up";
  return state.tab === "tonight" ? "background" : "go-tonight";
}

/**
 * Taille (px) qui fait tenir un titre d'une ligne dans sa place : la largeur du texte est
 * proportionnelle à la taille de police ; jamais plus grande que `base`, ni sous `min`.
 */
export function fittedFontSize(base: number, textWidth: number, available: number, min: number): number {
  if (textWidth <= available || textWidth <= 0) return base;
  return Math.max(min, Math.floor((base * available) / textWidth));
}
