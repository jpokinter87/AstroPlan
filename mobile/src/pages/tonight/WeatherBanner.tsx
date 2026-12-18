import type { WeatherForecast } from "@shared/types/astro";
import { cloudIcon, modelAgreementLevel } from "@shared/utils/weather";
import { forecastAgeLabel } from "./weather";

/** Bandeau météo de la nuit dans « Ce soir » ; un toucher ouvre la feuille détaillée. */
export function WeatherBanner(props: {
  forecast: WeatherForecast | null;
  ready: boolean;
  timeZone: string;
  onOpen: () => void;
}) {
  const { forecast: w } = props;
  if (!props.ready) return <p className="m-muted m-weather-line">Météo : chargement…</p>;
  if (!w || !w.available) {
    return (
      <button type="button" className="m-weather-line m-link" onClick={props.onOpen}>
        Météo : {w?.message_fr ?? "indisponible."} · 7 nuits ›
      </button>
    );
  }
  const agreement = w.models_spread_pct !== null ? modelAgreementLevel(w.models_spread_pct) : null;
  const age = w.stale ? forecastAgeLabel(w.fetched_at_utc, w.stale, props.timeZone) : null;
  return (
    <button type="button" className="m-weather" onClick={props.onOpen}>
      <span className="m-weather-head">
        <strong>
          {cloudIcon(w.mean_cloud_cover_pct)} {w.rating_fr}
        </strong>
        <span className="m-muted">Détails ›</span>
      </span>
      <span className="m-muted">
        Nuages {w.mean_cloud_cover_pct?.toFixed(0)} % · vent max {w.max_wind_kmh?.toFixed(0) ?? "—"}{" "}
        km/h
      </span>
      {(agreement || w.dew_risk_any) && (
        <span className="m-target-badges">
          {agreement && (
            <span className={`m-badge m-badge-${agreement.level}`}>{agreement.label}</span>
          )}
          {w.dew_risk_any && <span className="m-badge m-badge-warning">Risque de buée</span>}
        </span>
      )}
      {age && <span className="m-weather-age m-weather-age-stale">{age}</span>}
    </button>
  );
}
