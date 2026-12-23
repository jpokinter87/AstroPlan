import { describe, expect, it } from "vitest";
import type {
  PlannedSlot,
  SavedSession,
  TargetVisibility,
  WeatherForecast,
} from "@shared/types/astro";
import {
  changedOptionCount,
  clearWindow,
  DEFAULT_PLAN_OPTIONS,
  optionsForSession,
  slotHeading,
  withTargetCount,
} from "./plan";

describe("withTargetCount", () => {
  it("propose la durée minimale du PC", () => {
    expect(withTargetCount(DEFAULT_PLAN_OPTIONS, 1).minSlotMinutes).toBe(120);
    expect(withTargetCount(DEFAULT_PLAN_OPTIONS, 2).minSlotMinutes).toBe(90);
    expect(withTargetCount(DEFAULT_PLAN_OPTIONS, 4)).toMatchObject({
      targetCount: 4,
      minSlotMinutes: 60,
    });
  });
});

describe("changedOptionCount", () => {
  it("vaut 0 pour les valeurs par défaut, quel que soit le nombre de cibles", () => {
    expect(changedOptionCount(DEFAULT_PLAN_OPTIONS)).toBe(0);
    expect(changedOptionCount(withTargetCount(DEFAULT_PLAN_OPTIONS, 3))).toBe(0);
  });

  it("compte chaque option modifiée", () => {
    const opts = { ...DEFAULT_PLAN_OPTIONS, minSlotMinutes: 45, allowMosaics: false };
    expect(changedOptionCount(opts)).toBe(2);
    expect(changedOptionCount({ ...DEFAULT_PLAN_OPTIONS, objectTypes: ["RN", "DN"] })).toBe(1);
    const serge = { ...DEFAULT_PLAN_OPTIONS, constellations: ["Cep", "Cas"], farFromMoon: true };
    expect(changedOptionCount(serge)).toBe(2);
    expect(changedOptionCount({ ...DEFAULT_PLAN_OPTIONS, fitExposure: true })).toBe(1);
  });
});

describe("slotHeading", () => {
  const slot = {
    start_utc: "2026-12-19T20:00:00Z",
    end_utc: "2026-12-19T22:00:00Z",
  } as PlannedSlot;
  const vis = (azs: number[]) =>
    ({
      sample_times_utc: azs.map((_, i) => new Date(Date.UTC(2026, 11, 19, 19, i * 30)).toISOString()),
      sample_azimuths_deg: azs,
    }) as unknown as TargetVisibility;

  it("donne le cap au début et à la fin du créneau (marge de 10 min)", () => {
    // Échantillons de 19:00 à 23:00 toutes les 30 min ; créneau 20:00 → 22:00.
    expect(slotHeading(slot, vis([0, 10, 45, 60, 90, 120, 135, 170, 180]))).toBe("NE → SE");
  });

  it("donne un seul cap s'il ne change pas", () => {
    expect(slotHeading(slot, vis([0, 0, 1, 2, 3, 4, 5, 0, 0]))).toBe("N");
  });

  it("renvoie null sans courbe ou sans échantillon dans le créneau", () => {
    expect(slotHeading(slot, undefined)).toBeNull();
    expect(slotHeading(slot, vis([10, 20]))).toBeNull();
  });
});

describe("clearWindow (option « Seulement la fenêtre dégagée »)", () => {
  const forecast = {
    available: true,
    clear_window_start_utc: "2026-12-18T20:00:00Z",
    clear_window_end_utc: "2026-12-18T23:00:00Z",
  } as WeatherForecast;

  it("option inactive : pas de fenêtre", () => {
    expect(clearWindow(false, forecast)).toBeNull();
  });

  it("option active : la fenêtre de la prévision", () => {
    expect(clearWindow(true, forecast)).toEqual({
      start: "2026-12-18T20:00:00Z",
      end: "2026-12-18T23:00:00Z",
    });
  });

  it("prévision indisponible ou sans fenêtre : pas de fenêtre", () => {
    expect(clearWindow(true, null)).toBeNull();
    expect(clearWindow(true, { ...forecast, available: false })).toBeNull();
    expect(clearWindow(true, { ...forecast, clear_window_end_utc: null })).toBeNull();
  });

  it("hors de la feuille Options : ne compte pas comme une option modifiée", () => {
    expect(changedOptionCount({ ...DEFAULT_PLAN_OPTIONS, clearWindowOnly: true })).toBe(0);
  });
});

describe("optionsForSession", () => {
  it("reprend le nombre de cibles et le crépuscule de la session, comme un appui sur les puces", () => {
    const session = {
      twilight_mode: "nautical",
      plan: { slots: [{ target: { id: "M42" } }, { target: { id: "M31" } }] },
    } as unknown as SavedSession;
    const current = { ...withTargetCount(DEFAULT_PLAN_OPTIONS, 3), allowMosaics: false };
    expect(optionsForSession(current, session)).toEqual({
      ...withTargetCount(current, 2),
      twilightMode: "nautical",
    });
  });
});
