import type { ReactNode } from "react";
import type { WeatherForecast, WeatherHour } from "../types/astro";
import { formatLocalTime } from "../utils/format";
import { weatherLevel, type WeatherMetric } from "../utils/weather";

interface WeatherGridProps {
  weather: WeatherForecast;
  timeZone: string;
  embedded?: boolean;
  /** Contenu affiché à droite de la grille (ex. accord entre modèles météo). */
  aside?: ReactNode;
}

interface Row {
  label: string;
  metric: WeatherMetric | null;
  value: (h: WeatherHour) => number | null;
}

const ROWS: Row[] = [
  { label: "Nuages hauts", metric: "cloud", value: (h) => h.cloud_high_pct },
  { label: "Nuages moyens", metric: "cloud", value: (h) => h.cloud_mid_pct },
  { label: "Nuages bas", metric: "cloud", value: (h) => h.cloud_low_pct },
  { label: "Nuages total %", metric: "cloud", value: (h) => h.cloud_cover_pct },
  { label: "Température °C", metric: null, value: (h) => h.temperature_c },
  { label: "Écart rosée °C", metric: "dew_spread", value: (h) => h.dew_spread_c },
  { label: "Visibilité km", metric: "visibility", value: (h) => h.visibility_km },
  { label: "Rafales km/h", metric: "gusts", value: (h) => h.gusts_kmh },
  { label: "Pluie %", metric: "rain", value: (h) => h.rain_probability_pct },
];

/** Grille météo horaire de la nuit (couches nuageuses, rosée, visibilité, rafales, pluie). */
export function WeatherGrid({ weather, timeZone, embedded = false, aside }: WeatherGridProps) {
  const hasWindow = weather.clear_window_start_utc && weather.clear_window_end_utc;
  const content = (
    <>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        {!embedded && <strong style={{ fontSize: "0.88rem" }}>Prévision heure par heure</strong>}
        <span className={`badge ${hasWindow ? "badge-success" : ""}`}>
          {hasWindow
            ? `Fenêtre la plus dégagée : ${formatLocalTime(weather.clear_window_start_utc, timeZone)} → ${formatLocalTime(weather.clear_window_end_utc, timeZone)}`
            : "Aucune fenêtre dégagée d'au moins 1 h"}
        </span>
        {weather.dew_risk_any && (
          <span className="badge badge-warning">
            Écart T − point de rosée &lt; 3 °C : prévoir une résistance chauffante
          </span>
        )}
      </div>
      <div className="row" style={{ alignItems: "flex-start", gap: "1.2rem", flexWrap: "wrap" }}>
        <div style={{ overflowX: "auto", maxWidth: "100%" }}>
          <table className="weather-grid mono">
            <thead>
              <tr>
                <th />
                {weather.hours.map((h) => (
                  <th key={h.time_utc ?? h.time_local}>
                    {h.time_utc ? formatLocalTime(h.time_utc, timeZone).slice(0, 2) : h.time_local.slice(11, 13)}h
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {weather.hours.map((h) => {
                    const v = row.value(h);
                    const level = row.metric ? weatherLevel(row.metric, v) : "na";
                    return (
                      <td key={h.time_utc ?? h.time_local} className={`wx-${level}`}>
                        {v === null ? "—" : Math.round(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {aside}
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="col" style={{ gap: "0.55rem" }}>
        {content}
      </div>
    );
  }
  return (
    <div className="card col" style={{ padding: "0.8rem 1rem" }}>
      {content}
    </div>
  );
}
