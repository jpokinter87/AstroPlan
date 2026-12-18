import { describe, expect, it } from "vitest";
import type { NightPlan, SavedSession } from "../types/astro";
import {
  defaultSessionName,
  missingSessionContext,
  sessionEvaluateRequest,
  sessionTargetIds,
} from "./sessions";

const plan = (ids: string[]) =>
  ({ slots: ids.map((id) => ({ target: { id } })) }) as unknown as NightPlan;

const session = (siteId: string, rigId: string) =>
  ({ site_id: siteId, rig_id: rigId }) as SavedSession;

describe("defaultSessionName", () => {
  it("reprend la date et les cibles, comme sur le PC", () => {
    expect(defaultSessionName("2026-12-18", plan(["M42", "M31"]))).toBe("2026-12-18 — M42 + M31");
  });
});

describe("missingSessionContext", () => {
  const sites = [{ id: "s1" }];
  const rigs = [{ rig: { id: "r1" } }];

  it("ne signale rien quand site et matériel existent", () => {
    expect(missingSessionContext(session("s1", "r1"), sites, rigs)).toBeNull();
  });

  it("signale le site supprimé en premier", () => {
    expect(missingSessionContext(session("x", "x"), sites, rigs)).toBe("site");
  });

  it("signale le matériel supprimé", () => {
    expect(missingSessionContext(session("s1", "x"), sites, rigs)).toBe("rig");
  });
});

describe("sessionEvaluateRequest", () => {
  it("reprend le contexte et les créneaux sauvegardés, orientation comprise", () => {
    const s = {
      site_id: "s1",
      rig_id: "r1",
      night_date: "2026-12-18",
      twilight_mode: "nautical",
      plan: {
        slots: [
          {
            target: { id: "M42" },
            start_utc: "2026-12-18T19:00:00Z",
            end_utc: "2026-12-18T22:00:00Z",
            framing: { camera_pa_deg: 90 },
          },
        ],
      },
    } as unknown as SavedSession;
    expect(sessionEvaluateRequest(s, 10)).toEqual({
      site_id: "s1",
      rig_id: "r1",
      night_date: "2026-12-18",
      twilight_mode: "nautical",
      transition_minutes: 10,
      slots: [
        {
          target_id: "M42",
          start_utc: "2026-12-18T19:00:00Z",
          end_utc: "2026-12-18T22:00:00Z",
          camera_pa_deg: 90,
        },
      ],
    });
  });
});

describe("sessionTargetIds", () => {
  it("donne les cibles dans l'ordre du programme, sans doublon", () => {
    const s = { plan: plan(["M42", "M31", "M42"]) } as SavedSession;
    expect(sessionTargetIds(s)).toEqual(["M42", "M31"]);
  });
});
