import { describe, expect, it } from "vitest";
import type { MoonSummary, NightBounds, PlannedSlot, WeatherHour } from "../types/astro";
import {
  cloudCoverAt,
  cloudSegmentsForNight,
  describeLiveNight,
  shiftIsoDate,
} from "./liveNight";

const NIGHT: NightBounds = {
  night_date: "2026-12-15",
  twilight_mode: "astronomical",
  effective_twilight_mode: "astronomical",
  sunset_utc: "2026-12-15T16:00:00Z",
  sunrise_utc: "2026-12-16T07:00:00Z",
  night_start_utc: "2026-12-15T18:00:00Z",
  night_end_utc: "2026-12-16T05:00:00Z",
  duration_minutes: 660,
  warning_fr: null,
};

const MOON: MoonSummary = {
  illumination_pct: 40,
  phase_name_fr: "Premier croissant",
  rise_utc: null,
  set_utc: "2026-12-15T22:30:00Z",
  max_altitude_deg: 30,
  sample_times_utc: [],
  sample_altitudes_deg: [],
};

function makeSlot(id: string, start: string, end: string, transit?: string, flip = false): PlannedSlot {
  return {
    target: {
      id,
      catalog_ids: [id],
      common_name_fr: "",
      constellation: "Ori",
      ra_deg: 83.8,
      dec_deg: -5.4,
      major_axis_arcmin: 60,
      minor_axis_arcmin: 40,
      position_angle_deg: 0,
      magnitude: 4,
      surface_brightness: null,
      object_type: "HII",
      description_fr: "",
      difficulty: "facile",
      curated_rank: 1,
      min_sky: "SUBURBAN",
      integration_hours: null,
    },
    start_utc: start,
    end_utc: end,
    duration_minutes: (Date.parse(end) - Date.parse(start)) / 60_000,
    max_altitude_deg: 50,
    mean_altitude_deg: 40,
    transit_utc: transit ?? null,
    meridian_flip_in_slot: flip,
    min_moon_separation_deg: 90,
    framing: {
      status: "OPTIMAL",
      rows: 1,
      cols: 1,
      total_panels: 1,
      camera_pa_deg: 0,
      fill_ratio: 0.5,
      target_pixels_major: 500,
      effective_fov_width_deg: 2,
      effective_fov_height_deg: 2,
      overlap_pct: 15,
      minutes_per_panel: null,
      panels: [],
      note_fr: "",
    },
    filters: {
      strategy_name: "UV/IR",
      ideal_filters: ["UV_IR_CUT"],
      matched_owned_filters: ["UV_IR_CUT"],
      missing_filter_hint: null,
      moon_warning: null,
      rationale_fr: "",
    },
    score: { total: 80, visibility: 80, framing: 100, conditions: 80, interest: 80, journal: 50 },
    warnings_fr: [],
    project_status: null,
    logged_hours: 0,
  };
}

describe("shiftIsoDate", () => {
  it("décale correctement au changement de mois et d'année", () => {
    expect(shiftIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDate("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftIsoDate("2026-03-29", 1)).toBe("2026-03-30");
  });
});

describe("describeLiveNight", () => {
  const slots = [
    makeSlot("M31", "2026-12-15T18:00:00Z", "2026-12-15T23:00:00Z", "2026-12-15T20:30:00Z", true),
    makeSlot("M42", "2026-12-15T23:10:00Z", "2026-12-16T04:30:00Z", "2026-12-16T01:00:00Z", false),
  ];

  it("signale le compte à rebours avant le début de la nuit le jour même", () => {
    const res = describeLiveNight({
      nowMs: Date.parse("2026-12-15T16:30:00Z"),
      todayIso: "2026-12-15",
      nightBounds: NIGHT,
      slots,
      moon: MOON,
      isSmartTelescope: false,
      timezone: "UTC",
    });
    expect(res?.phase).toBe("before");
    if (res?.phase === "before") {
      expect(res.startsInMinutes).toBe(90);
      expect(res.headlineFr).toContain("1 h 30");
    }
  });

  it("renvoie null pour une autre nuit dans le futur ou une nuit passée", () => {
    expect(
      describeLiveNight({
        nowMs: Date.parse("2026-12-14T16:00:00Z"),
        todayIso: "2026-12-14",
        nightBounds: NIGHT,
        slots,
        moon: MOON,
        isSmartTelescope: false,
        timezone: "UTC",
      }),
    ).toBeNull();
    expect(
      describeLiveNight({
        nowMs: Date.parse("2026-12-16T06:00:00Z"),
        todayIso: "2026-12-16",
        nightBounds: NIGHT,
        slots,
        moon: MOON,
        isSmartTelescope: false,
        timezone: "UTC",
      }),
    ).toBeNull();
  });

  it("identifie la cible active et le prochain événement (méridien avec flip vs culmination)", () => {
    const classic = describeLiveNight({
      nowMs: Date.parse("2026-12-15T19:45:00Z"),
      todayIso: "2026-12-15",
      nightBounds: NIGHT,
      slots,
      moon: MOON,
      isSmartTelescope: false,
      timezone: "UTC",
    });
    expect(classic?.phase).toBe("live");
    if (classic?.phase === "live") {
      expect(classic.activeTargetId).toBe("M31");
      expect(classic.nextEventFr).toContain("Méridien de M31 (Flip)");
      expect(classic.nextEventFr).toContain("45 min");
    }

    const smart = describeLiveNight({
      nowMs: Date.parse("2026-12-15T19:45:00Z"),
      todayIso: "2026-12-15",
      nightBounds: NIGHT,
      slots,
      moon: MOON,
      isSmartTelescope: true,
      timezone: "UTC",
    });
    if (smart?.phase === "live") {
      expect(smart.nextEventFr).toContain("Culmination de M31");
      expect(smart.nextEventFr).not.toContain("Flip");
    }
  });

  it("détecte une phase de transition entre deux créneaux", () => {
    const res = describeLiveNight({
      nowMs: Date.parse("2026-12-15T23:05:00Z"),
      todayIso: "2026-12-15",
      nightBounds: NIGHT,
      slots,
      moon: MOON,
      isSmartTelescope: false,
      timezone: "UTC",
    });
    expect(res?.phase).toBe("live");
    if (res?.phase === "live") {
      expect(res.activeTargetId).toBeNull();
      expect(res.statusFr).toContain("Transition vers M42");
      expect(res.nextEventFr).toContain("Début de M42");
    }
  });
});

describe("cloudSegmentsForNight & cloudCoverAt", () => {
  const hours: WeatherHour[] = [
    {
      time_local: "2026-12-15T18:00",
      time_utc: "2026-12-15T18:00:00Z",
      cloud_cover_pct: 10,
      cloud_low_pct: 0,
      cloud_mid_pct: 0,
      cloud_high_pct: 10,
      temperature_c: 5,
      humidity_pct: 70,
      dew_point_c: 0,
      dew_spread_c: 5,
      dew_risk: false,
      wind_kmh: 10,
      gusts_kmh: 15,
      visibility_km: 20,
      rain_probability_pct: 0,
    },
    {
      time_local: "2026-12-15T19:00",
      time_utc: "2026-12-15T19:00:00Z",
      cloud_cover_pct: 85,
      cloud_low_pct: 85,
      cloud_mid_pct: 0,
      cloud_high_pct: 0,
      temperature_c: 4,
      humidity_pct: 85,
      dew_point_c: 2,
      dew_spread_c: 2,
      dew_risk: true,
      wind_kmh: 12,
      gusts_kmh: 20,
      visibility_km: 10,
      rain_probability_pct: 20,
    },
  ];

  it("découpe les tranches horaires bornées à la nuit et associe le niveau", () => {
    const start = Date.parse("2026-12-15T18:30:00Z");
    const end = Date.parse("2026-12-15T20:00:00Z");
    const segs = cloudSegmentsForNight(hours, start, end);
    expect(segs).toHaveLength(2);
    expect(segs[0].startFrac).toBeCloseTo(0);
    expect(segs[0].endFrac).toBeCloseTo(1 / 3);
    expect(segs[0].level).toBe("good");
    expect(segs[1].startFrac).toBeCloseTo(1 / 3);
    expect(segs[1].endFrac).toBeCloseTo(1);
    expect(segs[1].level).toBe("bad");
  });

  it("retourne la couverture nuageuse à un instant donné", () => {
    expect(cloudCoverAt(hours, Date.parse("2026-12-15T18:45:00Z"))).toBe(10);
    expect(cloudCoverAt(hours, Date.parse("2026-12-15T19:15:00Z"))).toBe(85);
    expect(cloudCoverAt(hours, Date.parse("2026-12-15T21:00:00Z"))).toBeNull();
  });
});
