import type {
  ObjectType,
  PlannedSlot,
  SavedSession,
  TargetVisibility,
  TwilightMode,
  WeatherForecast,
} from "@shared/types/astro";
import { formatCardinal } from "@shared/utils/format";

export type TargetCount = 1 | 2 | 3 | 4;

/** Options du programme de la nuit (valeurs par défaut du PC). */
export interface PlanOptions {
  targetCount: TargetCount;
  minSlotMinutes: number;
  transitionMinutes: number;
  twilightMode: TwilightMode;
  allowMosaics: boolean;
  excludeCompleted: boolean;
  /** Types cumulables ; liste vide = tous. */
  objectTypes: ObjectType[];
  /** Constellations cumulables (abréviations IAU) ; liste vide = toutes. */
  constellations: string[];
  /** Privilégier les cibles les plus éloignées de la Lune. */
  farFromMoon: boolean;
  /** Privilégier les cibles dont le temps de pose conseillé tient dans leur créneau. */
  fitExposure: boolean;
  /** Programme limité à la fenêtre la plus dégagée de la prévision (comme sur le PC). */
  clearWindowOnly: boolean;
}

export const DEFAULT_PLAN_OPTIONS: PlanOptions = {
  targetCount: 2,
  minSlotMinutes: 90,
  transitionMinutes: 5,
  twilightMode: "astronomical",
  allowMosaics: true,
  excludeCompleted: false,
  objectTypes: [],
  constellations: [],
  farFromMoon: false,
  fitExposure: false,
  clearWindowOnly: false,
};

/** Comme sur le PC : changer le nombre de cibles propose une durée minimale adaptée. */
export function withTargetCount(options: PlanOptions, count: TargetCount): PlanOptions {
  const minSlotMinutes = count >= 3 ? 60 : count === 2 ? 90 : 120;
  return { ...options, targetCount: count, minSlotMinutes };
}

/** Options à la réouverture d'une session : son nombre de cibles et son crépuscule. */
export function optionsForSession(options: PlanOptions, session: SavedSession): PlanOptions {
  const count = Math.min(4, Math.max(1, session.plan.slots.length)) as TargetCount;
  return { ...withTargetCount(options, count), twilightMode: session.twilight_mode };
}

/** Nombre d'options de la feuille qui s'écartent des valeurs par défaut (hors fenêtre dégagée). */
export function changedOptionCount(options: PlanOptions): number {
  const keys = [
    "transitionMinutes",
    "twilightMode",
    "allowMosaics",
    "excludeCompleted",
    "farFromMoon",
    "fitExposure",
  ] as const;
  const suggested = withTargetCount(DEFAULT_PLAN_OPTIONS, options.targetCount).minSlotMinutes;
  return (
    keys.filter((k) => options[k] !== DEFAULT_PLAN_OPTIONS[k]).length +
    (options.objectTypes.length > 0 ? 1 : 0) +
    (options.constellations.length > 0 ? 1 : 0) +
    (options.minSlotMinutes !== suggested ? 1 : 0)
  );
}

/** Fenêtre à imposer au calcul : celle de la prévision si l'option est active et qu'elle existe. */
export function clearWindow(
  clearWindowOnly: boolean,
  forecast: WeatherForecast | null,
): { start: string; end: string } | null {
  if (!clearWindowOnly || !forecast?.available) return null;
  const { clear_window_start_utc: start, clear_window_end_utc: end } = forecast;
  return start && end ? { start, end } : null;
}

/** Cap parcouru pendant le créneau, par ex. « NE → N » (marge de 10 min comme sur le PC). */
export function slotHeading(slot: PlannedSlot, vis: TargetVisibility | undefined): string | null {
  if (!vis) return null;
  const startMs = Date.parse(slot.start_utc) - 600_000;
  const endMs = Date.parse(slot.end_utc) + 600_000;
  let first: number | null = null;
  let last: number | null = null;
  vis.sample_times_utc.forEach((t, i) => {
    const ms = Date.parse(t);
    const az = vis.sample_azimuths_deg[i];
    if (ms >= startMs && ms <= endMs && az !== undefined) {
      if (first === null) first = az;
      last = az;
    }
  });
  if (first === null || last === null) return null;
  const a = formatCardinal(first);
  const b = formatCardinal(last);
  return a === b ? a : `${a} → ${b}`;
}
