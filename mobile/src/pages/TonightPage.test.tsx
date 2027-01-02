// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  NightPlan,
  PlanResponse,
  Site,
  TargetVisibility,
  WeatherHour,
} from "@shared/types/astro";
import { TonightPage } from "./TonightPage";
import { DEFAULT_PLAN_OPTIONS } from "./tonight/plan";

const api = vi.hoisted(() => ({
  generatePlan: vi.fn(),
  evaluatePlan: vi.fn(),
}));
vi.mock("@shared/api/client", () => ({ api }));
vi.mock("./targets/Thumb", () => ({ Thumb: () => null }));
vi.mock("./tonight/prefetch", () => ({
  planSkyPaths: () => [],
  prefetchSkyImages: () => Promise.resolve(),
}));

const timelineProps = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@shared/components/NightTimeline", () => ({
  NightTimeline: (p: Record<string, unknown>) => {
    timelineProps.push(p);
    return null;
  },
}));
const chartProps = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("./chart/TouchAltitudeChart", () => ({
  TouchAltitudeChart: (p: Record<string, unknown>) => {
    chartProps.push(p);
    return null;
  },
}));
vi.mock("@shared/components/NightSummaryBanner", () => ({ NightSummaryBanner: () => null }));

const SITE = {
  id: "lyon",
  name: "Lyon",
  timezone: "Europe/Paris",
  bortle_class: 5,
  min_useful_altitude_deg: 20,
  horizon_points: [],
} as unknown as Site;

function makeVis(): TargetVisibility {
  return {
    sample_times_utc: ["2027-01-02T20:00:00Z", "2027-01-02T23:00:00Z", "2027-01-03T02:00:00Z"],
    sample_altitudes_deg: [35, 55, 30],
    sample_azimuths_deg: [120, 180, 230],
    total_visible_minutes: 360,
    max_altitude_deg: 55,
    transit_utc: "2027-01-02T23:00:00Z",
    transit_altitude_deg: 55,
    intervals: [],
  } as unknown as TargetVisibility;
}

function makeSlot(id: string, name: string, start: string, end: string) {
  return {
    target: { id, common_name_fr: name },
    start_utc: start,
    end_utc: end,
    duration_minutes: 180,
    max_altitude_deg: 55,
    min_moon_separation_deg: 95,
    meridian_flip_in_slot: false,
    transit_utc: null,
    framing: { total_panels: 1, rows: 1, cols: 1, camera_pa_deg: 0 },
    score: { total: 82 },
    filters: { moon_warning: null },
    warnings_fr: [],
    exposure: null,
  };
}

function makePlanResponse(slotIds: Array<[string, string]>): PlanResponse {
  const slots = slotIds.map(([id, name], i) =>
    makeSlot(
      id,
      name,
      i === 0 ? "2027-01-02T20:00:00Z" : "2027-01-02T23:10:00Z",
      i === 0 ? "2027-01-02T23:00:00Z" : "2027-01-03T02:00:00Z",
    ),
  );
  const plan = {
    rank: 1,
    total_score: 85,
    coverage_pct: 92,
    slots,
    warnings_fr: [],
  } as unknown as NightPlan;
  const curves_by_target: Record<string, TargetVisibility> = {};
  for (const [id] of slotIds) curves_by_target[id] = makeVis();
  return {
    night_bounds: {
      night_date: "2027-01-02",
      night_start_utc: "2027-01-02T19:00:00Z",
      night_end_utc: "2027-01-03T05:00:00Z",
    },
    night_summary: {},
    moon: { illumination_pct: 12, rise_utc: null, set_utc: null },
    optics: {},
    plans: [plan],
    curves_by_target,
    candidate_count: 20,
    warnings_fr: [],
    next_new_moon_date: "2027-01-07",
  } as unknown as PlanResponse;
}

afterEach(() => {
  cleanup();
  timelineProps.length = 0;
  chartProps.length = 0;
  vi.clearAllMocks();
});

describe("TonightPage (Lot M1)", () => {
  it("transmet excluded_target_ids, remonte next_new_moon_date et affiche le mode En direct + ruban nuageux", async () => {
    api.generatePlan.mockResolvedValue(
      makePlanResponse([
        ["M42", "Nébuleuse d'Orion"],
        ["M31", "Andromède"],
      ]),
    );
    const onNextNewMoon = vi.fn();
    const onUnexclude = vi.fn();
    const onClearExclusions = vi.fn();
    const hours = [{ time_utc: "2027-01-02T21:00:00Z", cloud_cover_pct: 10 }] as WeatherHour[];
    const nowMs = Date.parse("2027-01-02T21:30:00Z");

    render(
      <TonightPage
        site={SITE}
        rigId="r1"
        isSmartTelescope={false}
        nightDate="2027-01-02"
        options={DEFAULT_PLAN_OPTIONS}
        onOptions={() => undefined}
        onMoreOptions={() => undefined}
        weather={{
          forecast: { available: true, hours } as never,
          ready: true,
          week: null,
        }}
        onOpenWeather={() => undefined}
        onOpenSessions={() => undefined}
        onPlanShown={() => undefined}
        session={null}
        onCloseSession={() => undefined}
        onRecalcSession={() => undefined}
        pinnedTargetIds={[]}
        excludedTargetIds={["NGC7000", "IC1805"]}
        onTogglePin={() => undefined}
        onExclude={() => undefined}
        onUnexclude={onUnexclude}
        onClearExclusions={onClearExclusions}
        onNextNewMoon={onNextNewMoon}
        onOpen={() => undefined}
        refresh={0}
        nowMs={nowMs}
      />,
    );

    await screen.findByText(/En cours : M42/);
    expect(api.generatePlan).toHaveBeenCalledWith(
      expect.objectContaining({ excluded_target_ids: ["NGC7000", "IC1805"] }),
    );
    expect(onNextNewMoon).toHaveBeenCalledWith("2027-01-07");
    expect(timelineProps.at(-1)?.nowMs).toBe(nowMs);
    expect(chartProps.at(-1)?.nowMs).toBe(nowMs);
    expect(chartProps.at(-1)?.weatherHours).toEqual(hours);

    fireEvent.click(screen.getByRole("button", { name: "Rétablir NGC7000" }));
    expect(onUnexclude).toHaveBeenCalledWith("NGC7000");

    fireEvent.click(screen.getByRole("button", { name: "Effacer" }));
    expect(onClearExclusions).toHaveBeenCalledOnce();
  });

  it("remplace une cible en figeant les autres cibles du plan affiché", async () => {
    api.generatePlan
      .mockResolvedValueOnce(
        makePlanResponse([
          ["M42", "Nébuleuse d'Orion"],
          ["M31", "Andromède"],
        ]),
      )
      .mockResolvedValueOnce(
        makePlanResponse([
          ["M45", "Pléiades"],
          ["M31", "Andromède"],
        ]),
      );

    const onExclude = vi.fn();
    render(
      <TonightPage
        site={SITE}
        rigId="r1"
        isSmartTelescope={false}
        nightDate="2027-01-02"
        options={DEFAULT_PLAN_OPTIONS}
        onOptions={() => undefined}
        onMoreOptions={() => undefined}
        weather={{ forecast: null, ready: true, week: null }}
        onOpenWeather={() => undefined}
        onOpenSessions={() => undefined}
        onPlanShown={() => undefined}
        session={null}
        onCloseSession={() => undefined}
        onRecalcSession={() => undefined}
        pinnedTargetIds={[]}
        excludedTargetIds={[]}
        onTogglePin={() => undefined}
        onExclude={onExclude}
        onUnexclude={() => undefined}
        onClearExclusions={() => undefined}
        onOpen={() => undefined}
        refresh={0}
      />,
    );

    await screen.findByText("Nébuleuse d'Orion");
    const replaceBtns = screen.getAllByRole("button", { name: /Remplacer/i });
    expect(replaceBtns).toHaveLength(2);
    fireEvent.click(replaceBtns[0]);

    await screen.findByText("Pléiades");
    expect(onExclude).toHaveBeenCalledWith("M42");
    await waitFor(() =>
      expect(api.generatePlan).toHaveBeenLastCalledWith(
        expect.objectContaining({
          pinned_target_ids: ["M31"],
          excluded_target_ids: ["M42"],
          target_count: 2,
        }),
      ),
    );
  });
});
