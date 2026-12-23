import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { Site, Target, TargetNightDetail, TargetSeason, TwilightMode } from "@shared/types/astro";
import { constellationName } from "@shared/utils/constellations";
import {
  exposureTonight,
  fitsSky,
  formatDuration,
  formatExposureHours,
  formatLocalTime,
  MONTH_NAMES_FR,
  moonlessHint,
  OBJECT_TYPE_LABELS,
  SKY_LEVEL_LABELS,
  SKY_LEVELS,
  seasonSentence,
} from "@shared/utils/format";
import { TouchAltitudeChart } from "../chart/TouchAltitudeChart";
import { SubHeader } from "../settings/SubHeader";
import { Thumb } from "./Thumb";

const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

/** Fiche plein écran d'une cible pour la nuit choisie (équivalent du détail du catalogue PC). */
export function TargetScreen(props: {
  targetId: string;
  site: Site;
  rigId: string;
  nightDate: string;
  twilightMode: TwilightMode;
  /** Alt-azimutal sans retournement : « culmination » plutôt que « méridien ». */
  isSmartTelescope: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  onPhoto: (target: Target) => void;
  onFraming: (detail: TargetNightDetail) => void;
  /** Change quand un angle mémorisé a changé : la fiche est recalculée. */
  refresh: number;
  onBack: () => void;
}) {
  const { targetId, site, rigId, nightDate, twilightMode, isSmartTelescope } = props;
  const [detail, setDetail] = useState<TargetNightDetail | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [season, setSeason] = useState<TargetSeason | null>(null);
  const year = Number(nightDate.slice(0, 4));
  const currentMonth = Number(nightDate.slice(5, 7));

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setFailed(null);
    api
      .getTargetDetail(targetId, site.id, rigId, nightDate, twilightMode)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailed(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, site.id, rigId, nightDate, twilightMode, props.refresh]);

  // Saisons de tout le catalogue (mises en cache par le moteur après le premier calcul).
  useEffect(() => {
    let cancelled = false;
    setSeason(null);
    api
      .getSeason(site.id, year, twilightMode)
      .then((all) => {
        if (!cancelled) setSeason(all[targetId] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [targetId, site.id, year, twilightMode]);

  const t = detail?.target;
  return (
    <section className="m-page m-stack">
      <SubHeader title={targetId} onBack={props.onBack} />
      {failed && <p className="m-note m-note-error">Fiche non calculée : {failed}</p>}
      {!detail || !t ? (
        !failed && <p className="m-muted">Calcul de la fiche…</p>
      ) : (
        <>
          <div className="m-target-hero">
            <button
              type="button"
              className="m-thumb-btn"
              aria-label="Agrandir (photo HD)"
              onClick={() => props.onPhoto(t)}
            >
              <Thumb targetId={t.id} size={96} />
            </button>
            <div className="m-stack">
              {t.common_name_fr && <p className="m-target-common">{t.common_name_fr}</p>}
              <button type="button" className="m-btn" onClick={() => props.onPhoto(t)}>
                Photo HD
              </button>
              <button type="button" className="m-btn" onClick={() => props.onFraming(detail)}>
                Cadrage
              </button>
            </div>
          </div>
          <div className="m-target-badges">
            <span className="m-badge">{OBJECT_TYPE_LABELS[t.object_type]}</span>
            {t.constellation && <span className="m-badge">{constellationName(t.constellation)}</span>}
            <span className="m-badge">
              {t.major_axis_arcmin.toFixed(0)}′ × {t.minor_axis_arcmin.toFixed(0)}′
            </span>
            {t.magnitude !== null && <span className="m-badge">Mag {t.magnitude.toFixed(1)}</span>}
            <span className="m-badge">{t.difficulty}</span>
          </div>
          {t.extended && (
            <p className="m-note m-note-warning">Hors sélection : épinglez-la pour la planifier.</p>
          )}
          <button
            type="button"
            className="m-btn m-btn-primary"
            aria-pressed={props.pinned}
            onClick={props.onTogglePin}
          >
            {props.pinned ? "★ Épinglée pour ce soir" : "☆ Épingler pour ce soir"}
          </button>
          {t.description_fr && <p className="m-target-text">{t.description_fr}</p>}

          <h2 className="m-section-title">Cette nuit</h2>
          <p className="m-target-text">
            {detail.visibility.total_visible_minutes > 0 ? (
              <>
                Visible <strong>{formatDuration(detail.visibility.total_visible_minutes)}</strong>{" "}
                · max {detail.visibility.max_altitude_deg.toFixed(0)}° ·{" "}
                {isSmartTelescope ? "culmination" : "méridien"}{" "}
                {formatLocalTime(detail.visibility.transit_utc, site.timezone)}
              </>
            ) : (
              "Non visible au-dessus de l'horizon cette nuit."
            )}
          </p>
          {detail.visibility.intervals.length > 0 && (
            <div className="m-target-badges">
              {detail.visibility.intervals.map((iv) => (
                <span key={iv.start_utc} className="m-badge">
                  {formatLocalTime(iv.start_utc, site.timezone)} →{" "}
                  {formatLocalTime(iv.end_utc, site.timezone)}
                </span>
              ))}
            </div>
          )}
          <p className="m-target-text">
            ☾ Lune {detail.moon.illumination_pct.toFixed(0)} % ({detail.moon.phase_name_fr})
          </p>
          {detail.filters.moon_warning && (
            <p className="m-note m-note-warning">{detail.filters.moon_warning}</p>
          )}
          <TouchAltitudeChart
            site={site}
            nightBounds={detail.night_bounds}
            moon={detail.moon}
            curves={[{ id: t.id, label: t.id, visibility: detail.visibility }]}
            isSmartTelescope={isSmartTelescope}
          />

          <h2 className="m-section-title">Temps de pose conseillé</h2>
          <p className="m-target-text">
            <strong>{formatExposureHours(detail.exposure.total_hours)}</strong> au total
            (estimation)
            {detail.logged_hours > 0 && detail.exposure.remaining_hours > 0
              ? ` · reste ${formatExposureHours(detail.exposure.remaining_hours)}`
              : ""}
          </p>
          <p className="m-target-text">{exposureTonight(detail.exposure, site.timezone)}</p>
          {moonlessHint(detail.exposure) && (
            <p className="m-target-text">{moonlessHint(detail.exposure)}.</p>
          )}
          <p className="m-muted">{detail.exposure.rationale_fr}</p>

          <h2 className="m-section-title">Ce qu'il faut</h2>
          <div className="sky-scale" aria-label="Ciel minimum">
            {SKY_LEVELS.map((lvl, i) => {
              const minIdx = SKY_LEVELS.indexOf(detail.requirements.min_sky);
              const cls = i === minIdx ? "min" : i > minIdx ? "ok" : "";
              return (
                <div key={lvl} className={`sky-step ${cls}`}>
                  {SKY_LEVEL_LABELS[lvl]}
                </div>
              );
            })}
          </div>
          <p className="m-target-text">
            Ciel minimum : <strong>{SKY_LEVEL_LABELS[detail.requirements.min_sky]}</strong>{" "}
            (Bortle ≤ {detail.requirements.max_bortle}) ·{" "}
            {fitsSky(detail.requirements, site.bortle_class)
              ? `compatible avec ${site.name}`
              : `ciel de ${site.name} trop lumineux`}{" "}
            (Bortle {site.bortle_class})
          </p>
          <p className="m-target-text">
            Filtres : {detail.filters.strategy_name} ({detail.filters.ideal_filters.join(", ")})
            {detail.filters.matched_owned_filters.length > 0
              ? ` · possédé : ${detail.filters.matched_owned_filters.join(", ")}`
              : detail.filters.missing_filter_hint
                ? ` · ${detail.filters.missing_filter_hint}`
                : ""}
          </p>

          <h2 className="m-section-title">Saison ({year})</h2>
          {season ? (
            <>
              <div className="season-bar" aria-label="Mois favorables">
                {MONTH_INITIALS.map((initial, i) => {
                  const m = i + 1;
                  const cls = [
                    season.good_months.includes(m) ? "good" : "",
                    season.best_month === m ? "best" : "",
                    m === currentMonth ? "current" : "",
                  ].join(" ");
                  return (
                    <div key={m} className={`season-month ${cls}`} title={MONTH_NAMES_FR[i]}>
                      {initial}
                    </div>
                  );
                })}
              </div>
              <p className="m-target-text">{seasonSentence(season, currentMonth)}</p>
            </>
          ) : (
            <p className="m-muted">Calcul des 12 mois…</p>
          )}
        </>
      )}
    </section>
  );
}
