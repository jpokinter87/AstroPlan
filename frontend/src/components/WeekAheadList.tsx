import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { NightCategory, TwilightMode, WeekAhead } from "../types/astro";
import { formatDuration, todayIsoDate } from "../utils/format";
import { checkRigWindLimit, cloudIcon } from "../utils/weather";

interface WeekAheadListProps {
  siteId: string;
  twilightMode: TwilightMode;
  selectedDate: string;
  onSelectDate: (d: string) => void;
  embedded?: boolean;
  rigMaxWindKmh?: number | null;
}

const MOON_ICONS: Record<NightCategory, string> = { DARK: "●", PARTIAL: "◐", MOONLIT: "○" };

function dayLabel(iso: string, today: string): string {
  if (iso === today) return "Ce soir";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** Les 7 prochaines nuits : météo (si disponible), Lune et heures sans Lune ; clic = choisir la nuit. */
export function WeekAheadList({
  siteId,
  twilightMode,
  selectedDate,
  onSelectDate,
  embedded = false,
  rigMaxWindKmh,
}: WeekAheadListProps) {
  const [week, setWeek] = useState<WeekAhead | null>(null);
  const today = todayIsoDate();

  useEffect(() => {
    if (!siteId) return;
    let cancelled = false;
    api
      .getWeekAhead(siteId, today, twilightMode)
      .then((w) => {
        if (!cancelled) setWeek(w);
      })
      .catch(() => {
        if (!cancelled) setWeek(null);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, twilightMode, today]);

  if (!week) return null;
  const content = (
    <>
      {!embedded && (
        <div className="row" style={{ justifyContent: "space-between" }}>
          <strong style={{ fontSize: "0.88rem" }}>Les 7 prochaines nuits</strong>
          {!week.weather_available && (
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              Météo indisponible : Lune et nuit noire seulement
            </span>
          )}
        </div>
      )}
      {embedded && !week.weather_available && (
        <span className="muted" style={{ fontSize: "0.8rem" }}>
          Météo indisponible : Lune et nuit noire seulement
        </span>
      )}
      {week.nights.map((n) => {
        const isBest = n.night_date === week.best_night_date;
        const windCheck = checkRigWindLimit(n.max_wind_kmh, n.max_gusts_kmh, rigMaxWindKmh);
        return (
          <button
            key={n.night_date}
            type="button"
            className={`list-item week-night ${n.night_date === selectedDate ? "active" : ""}`}
            onClick={() => onSelectDate(n.night_date)}
          >
            <span className="mono" style={{ minWidth: 110, textAlign: "left" }}>
              {dayLabel(n.night_date, today)}
            </span>
            <span style={{ flex: 1, textAlign: "left" }}>
              {cloudIcon(n.mean_cloud_cover_pct)}{" "}
              {n.mean_cloud_cover_pct !== null
                ? `${n.rating_fr} · ${n.mean_cloud_cover_pct.toFixed(0)} % nuages`
                : "Météo inconnue"}
              {isBest && (
                <span className="badge badge-success" style={{ marginLeft: "0.5rem" }}>
                  Meilleure nuit
                </span>
              )}
              {windCheck.exceeded && windCheck.peakKmh !== null && (
                <span
                  className="badge badge-warning"
                  style={{ marginLeft: "0.4rem" }}
                  title={`Rafales/vent max ${Math.round(windCheck.peakKmh)} km/h > limite rig (${Math.round(rigMaxWindKmh ?? 0)} km/h)`}
                >
                  Vent {Math.round(windCheck.peakKmh)} km/h
                </span>
              )}
            </span>
            <span className="muted mono" style={{ fontSize: "0.8rem" }}>
              {MOON_ICONS[n.category]} Lune {n.moon_illumination_pct.toFixed(0)} % ·{" "}
              {formatDuration(n.moon_free_dark_minutes)} sans Lune
            </span>
          </button>
        );
      })}
    </>
  );

  if (embedded) {
    return (
      <div className="col" style={{ gap: "0.4rem" }}>
        {content}
      </div>
    );
  }
  return (
    <div className="card col" style={{ padding: "0.8rem 1rem", gap: "0.4rem" }}>
      {content}
    </div>
  );
}
