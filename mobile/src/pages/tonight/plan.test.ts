import { describe, expect, it } from "vitest";
import type { PlannedSlot, TargetVisibility } from "@shared/types/astro";
import { changedOptionCount, DEFAULT_PLAN_OPTIONS, slotHeading, withTargetCount } from "./plan";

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
