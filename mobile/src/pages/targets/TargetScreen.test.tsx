// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Site, TargetNightDetail } from "@shared/types/astro";
import { TargetScreen } from "./TargetScreen";

const api = vi.hoisted(() => ({ getTargetDetail: vi.fn(), getSeason: vi.fn() }));
vi.mock("@shared/api/client", () => ({ api }));
const chartProps = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("../chart/TouchAltitudeChart", () => ({
  TouchAltitudeChart: (p: Record<string, unknown>) => {
    chartProps.push(p);
    return null;
  },
}));
vi.mock("./Thumb", () => ({ Thumb: () => null }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

const SITE = { id: "jardin", name: "Jardin", timezone: "Europe/Paris" } as Site;

const DETAIL = {
  target: {
    id: "M31",
    common_name_fr: "Galaxie d'Andromède",
    object_type: "galaxy",
    constellation: "And",
    major_axis_arcmin: 190,
    minor_axis_arcmin: 60,
    magnitude: 3.4,
    difficulty: "facile",
    extended: false,
    description_fr: null,
  },
  visibility: {
    total_visible_minutes: 300,
    max_altitude_deg: 80,
    transit_utc: "2026-10-01T23:00:00Z",
    intervals: [],
  },
  moon: { illumination_pct: 10, phase_name_fr: "Nouvelle lune" },
  filters: {
    moon_warning: null,
    ideal_filters: [],
    matched_owned_filters: [],
    missing_filter_hint: null,
    strategy_name: "RGB",
  },
  requirements: { integration_hours: [3, 6], max_bortle: 6, min_sky: "suburban", source: "catalog" },
  exposure: {
    total_hours: 12,
    moonless_hours: 12,
    remaining_hours: 12,
    slot_start_utc: "2026-10-01T20:00:00Z",
    slot_end_utc: "2026-10-02T01:00:00Z",
    slot_minutes: 300,
    tonight_pct: 41.7,
    nights: 3,
    rationale_fr: "Référence 3,9 h",
  },
  night_bounds: {},
  framing: {},
  optics: {},
  project_status: null,
  logged_hours: 0,
} as unknown as TargetNightDetail;

/** Ligne « Visible … · max … · méridien|culmination HH:MM » (texte réparti sur plusieurs nœuds). */
const visibleLine = () =>
  screen.findByText((_, el) => el?.tagName === "P" && /^Visible/.test(el.textContent ?? ""));

function show(props: { isSmartTelescope: boolean }) {
  api.getTargetDetail.mockResolvedValue(DETAIL);
  api.getSeason.mockResolvedValue({});
  return render(
    <TargetScreen
      targetId="M31"
      site={SITE}
      rigId="r1"
      nightDate="2026-10-01"
      twilightMode="nautical"
      isSmartTelescope={props.isSmartTelescope}
      pinned={false}
      onTogglePin={() => undefined}
      onPhoto={() => undefined}
      onFraming={() => undefined}
      refresh={0}
      onBack={() => undefined}
    />,
  );
}

afterEach(() => {
  cleanup();
  chartProps.length = 0;
  vi.clearAllMocks();
});

describe("TargetScreen (m9)", () => {
  it("calcule la fiche et les saisons avec le crépuscule choisi", async () => {
    show({ isSmartTelescope: false });
    await visibleLine();
    expect(api.getTargetDetail).toHaveBeenCalledWith("M31", "jardin", "r1", "2026-10-01", "nautical");
    expect(api.getSeason).toHaveBeenCalledWith("jardin", 2026, "nautical");
  });

  it("parle de culmination, pas de méridien, pour un smartscope", async () => {
    show({ isSmartTelescope: true });
    const line = await visibleLine();
    expect(line.textContent).toMatch(/culmination/);
    expect(line.textContent).not.toMatch(/méridien/);
    await waitFor(() => expect(chartProps.at(-1)?.isSmartTelescope).toBe(true));
  });

  it("donne le temps de pose conseillé et le créneau de la nuit", async () => {
    show({ isSmartTelescope: false });
    await visibleLine();
    expect(screen.getByText("12 h")).toBeTruthy();
    expect(screen.getByText(/22:00 → 03:00 \(5 h\).*compter 3 nuits/)).toBeTruthy();
  });

  it("garde « méridien » pour une monture équatoriale", async () => {
    show({ isSmartTelescope: false });
    const line = await visibleLine();
    expect(line.textContent).toMatch(/méridien/);
    expect(chartProps.at(-1)?.isSmartTelescope).toBe(false);
  });
});
