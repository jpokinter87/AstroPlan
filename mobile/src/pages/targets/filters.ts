/** Filtres de l'onglet Cibles (sans React), testés par vitest. */
import type { CatalogTonightItem, ObjectType, TargetSeason } from "@shared/types/astro";
import { type Direction, fitsSky, matchesDirection, matchesSeason } from "@shared/utils/format";

export interface TargetFilters {
  query: string;
  /** Passés au serveur : changer l'un d'eux relance le calcul. */
  visibleOnly: boolean;
  curatedOnly: boolean;
  /** Types cumulables ; liste vide = tous. */
  objectTypes: ObjectType[];
  /** Appliqués sur le téléphone à la liste reçue. */
  beginnerOnly: boolean;
  skyFitOnly: boolean;
  direction: Direction | "all";
  /** Mois favorable : « current » = celui de la nuit choisie. */
  season: "all" | "current" | number;
}

export const DEFAULT_TARGET_FILTERS: TargetFilters = {
  query: "",
  visibleOnly: true,
  curatedOnly: true,
  objectTypes: [],
  beginnerOnly: false,
  skyFitOnly: false,
  direction: "all",
  season: "all",
};

export function seasonMonth(season: TargetFilters["season"], nightDate: string): number | null {
  if (season === "all") return null;
  return season === "current" ? Number(nightDate.slice(5, 7)) : season;
}

/** Mêmes règles que le catalogue du PC (`CatalogPage`). */
export function filterItems(
  items: CatalogTonightItem[],
  filters: TargetFilters,
  ctx: { seasons: Record<string, TargetSeason> | null; bortle: number; nightDate: string },
): CatalogTonightItem[] {
  const month = seasonMonth(filters.season, ctx.nightDate);
  return items.filter(
    (i) =>
      matchesDirection(i.best_azimuth_deg, filters.direction) &&
      (!filters.beginnerOnly || i.target.difficulty === "facile") &&
      matchesSeason(ctx.seasons, i.target.id, month) &&
      (!filters.skyFitOnly || fitsSky(i.requirements, ctx.bortle)),
  );
}

/** Nombre de réglages actifs de la feuille « Plus de filtres » (type, direction, mois, catalogue). */
export function extraFilterCount(filters: TargetFilters): number {
  return (
    Number(filters.objectTypes.length > 0) +
    Number(filters.direction !== "all") +
    Number(typeof filters.season === "number") +
    Number(!filters.curatedOnly)
  );
}
