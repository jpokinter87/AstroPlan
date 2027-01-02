// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type {
  MoonSummary,
  NightBounds,
  Site,
  TargetVisibility,
  WeatherHour,
} from "@shared/types/astro";
import { TouchAltitudeChart } from "./TouchAltitudeChart";

const SITE = {
  id: "lyon",
  name: "Lyon",
  timezone: "Europe/Paris",
  min_useful_altitude_deg: 20,
  horizon_points: [],
} as unknown as Site;

const NIGHT = {
  night_date: "2027-01-02",
  night_start_utc: "2027-01-02T19:00:00Z",
  night_end_utc: "2027-01-03T05:00:00Z",
} as NightBounds;

const TIMES = [
  "2027-01-02T19:00:00Z",
  "2027-01-02T22:00:00Z",
  "2027-01-03T01:00:00Z",
  "2027-01-03T05:00:00Z",
];

const MOON = {
  illumination_pct: 12,
  sample_times_utc: TIMES,
  sample_altitudes_deg: [-10, -5, 10, 20],
} as unknown as MoonSummary;

const CURVES = [
  {
    id: "M42",
    label: "M42",
    visibility: {
      sample_times_utc: TIMES,
      sample_altitudes_deg: [25, 45, 35, 15],
      sample_azimuths_deg: [120, 180, 220, 250],
      transit_utc: "2027-01-02T22:00:00Z",
      transit_altitude_deg: 45,
    } as unknown as TargetVisibility,
  },
];

afterEach(cleanup);

describe("TouchAltitudeChart (Lot M1)", () => {
  it("trace le ruban nuageux horaire et le curseur Maintenant pendant la nuit", () => {
    const hours = [
      { time_utc: "2027-01-02T20:00:00Z", cloud_cover_pct: 15 },
      { time_utc: "2027-01-02T21:00:00Z", cloud_cover_pct: 75 },
    ] as WeatherHour[];

    const { container } = render(
      <TouchAltitudeChart
        site={SITE}
        nightBounds={NIGHT}
        moon={MOON}
        curves={CURVES}
        nowMs={Date.parse("2027-01-02T22:30:00Z")}
        weatherHours={hours}
      />,
    );

    const ribbon = container.querySelector('[aria-label="Couverture nuageuse horaire"]');
    expect(ribbon).not.toBeNull();
    expect(ribbon?.querySelectorAll("rect")).toHaveLength(2);
    expect(screen.getByText("Ruban nuageux")).toBeTruthy();
    expect(screen.getByText("Maintenant")).toBeTruthy();
  });

  it("n'affiche ni ruban nuageux ni Maintenant hors nuit et sans météo", () => {
    const { container } = render(
      <TouchAltitudeChart
        site={SITE}
        nightBounds={NIGHT}
        moon={MOON}
        curves={CURVES}
        nowMs={Date.parse("2027-01-02T15:00:00Z")}
      />,
    );

    expect(container.querySelector('[aria-label="Couverture nuageuse horaire"]')).toBeNull();
    expect(screen.queryByText("Ruban nuageux")).toBeNull();
    expect(screen.queryByText("Maintenant")).toBeNull();
  });
});
