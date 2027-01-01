import type { MoonSummary, NightBounds, PlannedSlot, WeatherHour } from "../types/astro";
import { formatDuration, formatLocalTime } from "./format";
import { weatherLevel, type WeatherLevel } from "./weather";

/** Décale une date ISO `YYYY-MM-DD` de `deltaDays` jours (sans décalage DST). */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function formatShortDateFr(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate;
  return new Date(Date.UTC(y, m - 1, d, 12, 0)).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export type LiveNightStatus =
  | {
      phase: "before";
      startsInMinutes: number;
      headlineFr: string;
    }
  | {
      phase: "live";
      activeTargetId: string | null;
      statusFr: string;
      nextEventFr: string | null;
    };

export interface DescribeLiveNightInput {
  nowMs: number;
  todayIso: string;
  nightBounds: NightBounds;
  slots: PlannedSlot[];
  moon: MoonSummary;
  isSmartTelescope: boolean;
  timezone: string;
}

/** Décrit l'état temps réel d'une soirée (avant le crépuscule ou pendant la nuit utile). */
export function describeLiveNight({
  nowMs,
  todayIso,
  nightBounds,
  slots,
  moon,
  isSmartTelescope,
  timezone,
}: DescribeLiveNightInput): LiveNightStatus | null {
  const tStart = Date.parse(nightBounds.night_start_utc);
  const tEnd = Date.parse(nightBounds.night_end_utc);
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd) || tEnd <= tStart) return null;

  if (nowMs > tEnd) return null;

  if (nowMs < tStart) {
    if (nightBounds.night_date !== todayIso) return null;
    const mins = Math.max(1, Math.round((tStart - nowMs) / 60_000));
    return {
      phase: "before",
      startsInMinutes: mins,
      headlineFr: `Début de la nuit utile à ${formatLocalTime(nightBounds.night_start_utc, timezone)} (dans ${formatDuration(mins)})`,
    };
  }

  const ordered = [...slots].sort((a, b) => Date.parse(a.start_utc) - Date.parse(b.start_utc));
  const active = ordered.find(
    (s) => Date.parse(s.start_utc) <= nowMs && nowMs < Date.parse(s.end_utc),
  );
  const upcoming = ordered.find((s) => Date.parse(s.start_utc) > nowMs);

  let statusFr: string;
  if (active) {
    statusFr = `En cours : ${active.target.id} (jusqu'à ${formatLocalTime(active.end_utc, timezone)})`;
  } else if (upcoming) {
    statusFr = `Transition vers ${upcoming.target.id} (début à ${formatLocalTime(upcoming.start_utc, timezone)})`;
  } else {
    statusFr = "Hors créneau planifié";
  }

  const events: Array<{ ms: number; label: string }> = [];
  if (active) {
    const endMs = Date.parse(active.end_utc);
    if (endMs > nowMs && endMs <= tEnd) {
      events.push({ ms: endMs, label: `Fin de ${active.target.id}` });
    }
    if (active.transit_utc) {
      const trMs = Date.parse(active.transit_utc);
      if (trMs > nowMs && trMs <= endMs) {
        const word = isSmartTelescope ? "Culmination" : "Méridien";
        const flip = !isSmartTelescope && active.meridian_flip_in_slot ? " (Flip)" : "";
        events.push({ ms: trMs, label: `${word} de ${active.target.id}${flip}` });
      }
    }
  }
  if (upcoming) {
    const upMs = Date.parse(upcoming.start_utc);
    if (upMs > nowMs && upMs <= tEnd) {
      events.push({ ms: upMs, label: `Début de ${upcoming.target.id}` });
    }
  }
  if (moon.rise_utc) {
    const ms = Date.parse(moon.rise_utc);
    if (ms > nowMs && ms <= tEnd) events.push({ ms, label: "Lever de la Lune" });
  }
  if (moon.set_utc) {
    const ms = Date.parse(moon.set_utc);
    if (ms > nowMs && ms <= tEnd) events.push({ ms, label: "Coucher de la Lune" });
  }
  if (tEnd > nowMs) {
    events.push({ ms: tEnd, label: "Fin de nuit utile" });
  }

  events.sort((a, b) => a.ms - b.ms);
  const next = events[0] ?? null;
  const nextEventFr = next
    ? `${next.label} dans ${formatDuration(Math.max(1, Math.round((next.ms - nowMs) / 60_000)))}`
    : null;

  return {
    phase: "live",
    activeTargetId: active?.target.id ?? null,
    statusFr,
    nextEventFr,
  };
}

export interface CloudRibbonSegment {
  startFrac: number;
  endFrac: number;
  cloudPct: number;
  level: WeatherLevel;
}

const ONE_HOUR_MS = 3_600_000;

/** Découpe les tranches horaires de nébulosité recoupant `[nightStartMs, nightEndMs]` en fractions 0..1. */
export function cloudSegmentsForNight(
  hours: WeatherHour[] | undefined,
  nightStartMs: number,
  nightEndMs: number,
): CloudRibbonSegment[] {
  if (!hours?.length || nightEndMs <= nightStartMs) return [];
  const span = nightEndMs - nightStartMs;
  const segments: CloudRibbonSegment[] = [];
  for (const h of hours) {
    if (!h.time_utc || h.cloud_cover_pct === null) continue;
    const hStart = Date.parse(h.time_utc);
    if (!Number.isFinite(hStart)) continue;
    const hEnd = hStart + ONE_HOUR_MS;
    const s = Math.max(nightStartMs, hStart);
    const e = Math.min(nightEndMs, hEnd);
    if (e <= s) continue;
    segments.push({
      startFrac: (s - nightStartMs) / span,
      endFrac: (e - nightStartMs) / span,
      cloudPct: h.cloud_cover_pct,
      level: weatherLevel("cloud", h.cloud_cover_pct),
    });
  }
  return segments;
}

/** Nébulosité horaire (%) couvrant l'instant `ms` (tranche `[h, h + 1h[`), ou `null`. */
export function cloudCoverAt(hours: WeatherHour[] | undefined, ms: number): number | null {
  if (!hours?.length) return null;
  for (const h of hours) {
    if (!h.time_utc || h.cloud_cover_pct === null) continue;
    const hStart = Date.parse(h.time_utc);
    if (Number.isFinite(hStart) && ms >= hStart && ms < hStart + ONE_HOUR_MS) {
      return h.cloud_cover_pct;
    }
  }
  return null;
}
