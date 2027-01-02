import type { ReactNode } from "react";
import type { WeatherForecast, WeatherHour } from "../types/astro";
import { formatLocalTime } from "../utils/format";
import {
  checkRigWindLimit,
  seeingBadgeClass,
  transparencyBadgeClass,
  weatherLevel,
  type WeatherMetric,
} from "../utils/weather";

interface WeatherGridProps {
  weather: WeatherForecast;
  timeZone: string;
  embedded?: boolean;
  /** Contenu affiché à droite de la grille (ex. accord entre modèles météo). */
  aside?: ReactNode;
  rigName?: string;
  rigMaxWindKmh?: number | null;
  includeAerosols?: boolean;
  onToggleAerosols?: (enabled: boolean) => void;
}

interface Row {
  label: string;
  metric: WeatherMetric | null;
  value: (h: WeatherHour) => number | null | undefined;
  format?: (v: number) => string;
  optional?: boolean;
}

const BASE_ROWS: Row[] = [
  { label: "Nuages hauts", metric: "cloud", value: (h) => h.cloud_high_pct },
  { label: "Nuages moyens", metric: "cloud", value: (h) => h.cloud_mid_pct },
  { label: "Nuages bas", metric: "cloud", value: (h) => h.cloud_low_pct },
  { label: "Nuages total %", metric: "cloud", value: (h) => h.cloud_cover_pct },
  { label: "Température °C", metric: null, value: (h) => h.temperature_c },
  { label: "Écart rosée °C", metric: "dew_spread", value: (h) => h.dew_spread_c },
  { label: "Visibilité km", metric: "visibility", value: (h) => h.visibility_km },
  { label: "Rafales km/h", metric: "gusts", value: (h) => h.gusts_kmh },
  { label: "Pluie %", metric: "rain", value: (h) => h.rain_probability_pct },
  { label: "Jet-stream km/h", metric: "jet_stream", value: (h) => h.jet_stream_kmh, optional: true },
  {
    label: "Aérosols (AOD)",
    metric: "aod",
    value: (h) => h.aerosol_optical_depth,
    format: (v) => v.toFixed(2),
    optional: true,
  },
  { label: "Poussières µg/m³", metric: "dust", value: (h) => h.dust_ug_m3, optional: true },
];

/** Grille météo horaire de la nuit (couches nuageuses, rosée, visibilité, rafales, jet-stream, aérosols). */
export function WeatherGrid({
  weather,
  timeZone,
  embedded = false,
  aside,
  rigName,
  rigMaxWindKmh,
  includeAerosols,
  onToggleAerosols,
}: WeatherGridProps) {
  const hasWindow = weather.clear_window_start_utc && weather.clear_window_end_utc;
  const windCheck = checkRigWindLimit(weather.max_wind_kmh, weather.max_gusts_kmh, rigMaxWindKmh);
  const rows = BASE_ROWS.filter(
    (r) => !r.optional || weather.hours.some((h) => r.value(h) != null),
  ).map((r) =>
    r.metric === "gusts" && rigMaxWindKmh != null
      ? { ...r, label: `Rafales km/h (max ${Math.round(rigMaxWindKmh)})` }
      : r,
  );
  const content = (
    <>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.45rem" }}>
        {!embedded && <strong style={{ fontSize: "0.88rem" }}>Prévision heure par heure</strong>}
        <div className="row" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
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
          {windCheck.exceeded && rigMaxWindKmh != null && windCheck.peakKmh !== null && (
            <span className="badge badge-danger">
              Vent &gt; limite {rigName ? `${rigName} ` : ""}({Math.round(windCheck.peakKmh)} &gt;{" "}
              {Math.round(rigMaxWindKmh)} km/h)
            </span>
          )}
          {weather.temp_delta_c != null && (
            <span className={`badge ${weather.focus_drift_risk ? "badge-warning" : ""}`}>
              ΔT {weather.temp_delta_c.toFixed(1)} °C
              {weather.temp_min_c != null && weather.temp_max_c != null
                ? ` (${weather.temp_min_c.toFixed(0)}°→${weather.temp_max_c.toFixed(0)}°)`
                : ""}
              {weather.focus_drift_risk ? " : refaire la mise au point en cours de nuit" : ""}
            </span>
          )}
          {weather.seeing_hint_fr && weather.mean_jet_stream_kmh != null && (
            <span className={`badge ${seeingBadgeClass(weather.mean_jet_stream_kmh)}`}>
              Seeing : {weather.seeing_hint_fr} ({Math.round(weather.mean_jet_stream_kmh)} km/h)
            </span>
          )}
          {weather.transparency_hint_fr && (
            <span
              className={`badge ${transparencyBadgeClass(weather.mean_aod, weather.max_dust_ug_m3)}`}
            >
              {weather.transparency_hint_fr}
              {weather.mean_aod != null ? ` (AOD ${weather.mean_aod.toFixed(2)})` : ""}
            </span>
          )}
        </div>
        {onToggleAerosols && (
          <label
            className="row"
            style={{ fontSize: "0.8rem", cursor: "pointer" }}
            title="Interroge l'API Open-Meteo Air Quality (CAMS, disponible jusqu'à J+5) pour l'épaisseur optique des aérosols (AOD) et les poussières"
          >
            <input
              type="checkbox"
              checked={Boolean(includeAerosols)}
              onChange={(e) => onToggleAerosols(e.target.checked)}
            />
            Aérosols / poussières (CAMS, J+5)
          </label>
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
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {weather.hours.map((h) => {
                    const raw = row.value(h);
                    const v = raw === undefined ? null : raw;
                    const level = row.metric ? weatherLevel(row.metric, v, rigMaxWindKmh) : "na";
                    return (
                      <td key={h.time_utc ?? h.time_local} className={`wx-${level}`}>
                        {v === null ? "—" : row.format ? row.format(v) : Math.round(v)}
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
