import type { WeatherForecast, WeekAhead } from "@shared/types/astro";
import { formatDuration, formatLocalTime, todayIsoDate } from "@shared/utils/format";
import { cloudIcon, weatherLevel, type WeatherMetric } from "@shared/utils/weather";
import { formatNightLabel } from "../../shell/logic";
import { Sheet } from "../../shell/Sheet";
import { forecastAgeLabel } from "./weather";

const MOON_ICONS = { DARK: "●", PARTIAL: "◐", MOONLIT: "○" } as const;

function Cell(props: { metric: WeatherMetric | null; value: number | null }) {
  const level = props.metric ? weatherLevel(props.metric, props.value) : "na";
  return (
    <span className={`m-wx-cell wx-${level}`}>
      {props.value === null ? "—" : Math.round(props.value)}
    </span>
  );
}

/** Feuille Météo : prévision heure par heure de la nuit choisie, puis les 7 prochaines nuits. */
export function WeatherSheet(props: {
  forecast: WeatherForecast | null;
  week: WeekAhead | null;
  timeZone: string;
  nightDate: string;
  onPickNight: (isoDate: string) => void;
  onClose: () => void;
}) {
  const { forecast: w, week, timeZone } = props;
  const today = todayIsoDate();
  const hasWindow = w?.clear_window_start_utc && w.clear_window_end_utc;
  const source = w?.available ? w : week?.weather_available ? week : null;
  const age = source ? forecastAgeLabel(source.fetched_at_utc, source.stale, timeZone) : null;

  return (
    <Sheet title={`Météo · nuit du ${formatNightLabel(props.nightDate)}`} onClose={props.onClose}>
      {age && (
        <p className={`m-weather-age${source?.stale ? " m-weather-age-stale" : ""}`}>{age}</p>
      )}
      {!w?.available ? (
        <p className="m-muted">{w?.message_fr ?? "Météo indisponible pour cette nuit."}</p>
      ) : (
        <>
          <p className={`m-note${hasWindow ? "" : " m-note-warning"}`}>
            {hasWindow
              ? `Fenêtre la plus dégagée : ${formatLocalTime(w.clear_window_start_utc, timeZone)} → ${formatLocalTime(w.clear_window_end_utc, timeZone)}`
              : "Aucune fenêtre dégagée d'au moins 1 h"}
          </p>
          {w.dew_risk_any && (
            <p className="m-note m-note-warning">
              Écart au point de rosée sous 3 °C : prévoir une résistance chauffante.
            </p>
          )}
          {w.agreement_fr && (
            <p className="m-muted m-wx-models">
              {w.agreement_fr} :{" "}
              {w.models.map((m) => `${m.label_fr} ${m.mean_cloud_cover_pct.toFixed(0)} %`).join(" · ")}
            </p>
          )}
          <div className="m-wx-grid" role="table" aria-label="Prévision heure par heure">
            <div className="m-wx-row m-wx-header" role="row">
              <span>Heure · B/M/H</span>
              <span>Nuages %</span>
              <span>T °C</span>
              <span>Rosée °C</span>
              <span>Rafales</span>
              <span>Pluie %</span>
            </div>
            {w.hours.map((h) => (
              <div key={h.time_utc ?? h.time_local} className="m-wx-row" role="row">
                <span className="m-wx-hour">
                  {h.time_utc ? formatLocalTime(h.time_utc, timeZone).slice(0, 2) : h.time_local.slice(11, 13)} h
                  <small>
                    {[h.cloud_low_pct, h.cloud_mid_pct, h.cloud_high_pct]
                      .map((v) => (v === null ? "—" : v.toFixed(0)))
                      .join("/")}
                  </small>
                </span>
                <Cell metric="cloud" value={h.cloud_cover_pct} />
                <Cell metric={null} value={h.temperature_c} />
                <Cell metric="dew_spread" value={h.dew_spread_c} />
                <Cell metric="gusts" value={h.gusts_kmh} />
                <Cell metric="rain" value={h.rain_probability_pct} />
              </div>
            ))}
          </div>
          <p className="m-muted m-wx-legend">
            B/M/H : nuages bas, moyens, hauts (%). Rosée : écart entre température et point de
            rosée. Rafales en km/h.
          </p>
        </>
      )}

      <h3 className="m-section-title">Les 7 prochaines nuits</h3>
      {!week ? (
        <p className="m-muted">Chargement…</p>
      ) : (
        <>
          {!week.weather_available && (
            <p className="m-muted">Météo indisponible : Lune et nuit noire seulement.</p>
          )}
          <ul className="m-list">
            {week.nights.map((n) => (
              <li key={n.night_date}>
                <button
                  type="button"
                  className="m-list-item"
                  aria-current={n.night_date === props.nightDate ? "date" : undefined}
                  onClick={() => props.onPickNight(n.night_date)}
                >
                  <span>
                    <strong>{n.night_date === today ? "Ce soir" : formatNightLabel(n.night_date)}</strong>{" "}
                    {cloudIcon(n.mean_cloud_cover_pct)}{" "}
                    {n.mean_cloud_cover_pct !== null
                      ? `${n.mean_cloud_cover_pct.toFixed(0)} % nuages`
                      : "météo inconnue"}
                    {n.night_date === week.best_night_date && (
                      <span className="m-badge m-badge-success">Meilleure nuit</span>
                    )}
                  </span>
                  <span className="m-muted">
                    {MOON_ICONS[n.category]} Lune {n.moon_illumination_pct.toFixed(0)} % ·{" "}
                    {formatDuration(n.moon_free_dark_minutes)} sans Lune
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
