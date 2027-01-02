import { useState } from "react";
import type { FilterVerdict, NightSummary } from "../types/astro";
import { formatDuration, formatLocalTime, OBJECT_TYPE_LABELS } from "../utils/format";

interface NightSummaryBannerProps {
  summary: NightSummary;
  timeZone: string;
  mixedStrategyActive?: boolean;
  onActivateMixedStrategy?: () => void;
}

const VERDICT_LABELS: Record<FilterVerdict, { text: string; cls: string }> = {
  IDEAL: { text: "Idéal", cls: "badge-success" },
  OK: { text: "OK", cls: "badge-warning" },
  NOT_IDEAL: { text: "Non idéal", cls: "badge-danger" },
};

const SEGMENT_LABELS = { twilight: "Crépuscule", dark: "Nuit noire", moon: "Lune levée" };

/** Bandeau de synthèse lunaire de la nuit (frise, filtres, types conseillés / à éviter). */
export function NightSummaryBanner({
  summary,
  timeZone,
  mixedStrategyActive = false,
  onActivateMixedStrategy,
}: NightSummaryBannerProps) {
  const [open, setOpen] = useState(false);
  const segs = summary.segments;
  const t0 = segs.length ? Date.parse(segs[0].start_utc) : 0;
  const total = segs.length ? Date.parse(segs[segs.length - 1].end_utc) - t0 : 0;

  return (
    <div className={`card col night-summary night-${summary.category.toLowerCase()}`}>
      <button
        type="button"
        className="night-summary-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="col" style={{ gap: "0.15rem", alignItems: "flex-start" }}>
          <strong>{summary.headline_fr}</strong>
          <span className="muted mono" style={{ fontSize: "0.8rem" }}>
            Lune {summary.illumination_pct.toFixed(0)} % · nuit noire{" "}
            {formatDuration(summary.dark_minutes)} · dont{" "}
            {formatDuration(summary.moon_free_dark_minutes)} sans Lune
          </span>
        </span>
        <span className="muted">{open ? "▲ Moins" : "▼ Détails"}</span>
      </button>

      {open && (
        <div className="col" style={{ gap: "0.8rem" }}>
          {total > 0 && (
            <div className="col" style={{ gap: "0.3rem" }}>
              <div className="night-timeline" role="img" aria-label="Frise de la nuit">
                {segs.map((s) => (
                  <div
                    key={`${s.kind}-${s.start_utc}`}
                    className={`night-seg night-seg-${s.kind}`}
                    style={{ flexGrow: Date.parse(s.end_utc) - Date.parse(s.start_utc) }}
                    title={`${SEGMENT_LABELS[s.kind]} : ${formatLocalTime(s.start_utc, timeZone)} → ${formatLocalTime(s.end_utc, timeZone)}`}
                  />
                ))}
              </div>
              <div className="row muted mono" style={{ justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>{formatLocalTime(segs[0].start_utc, timeZone)}</span>
                <span className="row" style={{ gap: "0.8rem" }}>
                  {(["twilight", "dark", "moon"] as const).map((k) => (
                    <span key={k} className="row" style={{ gap: "0.3rem" }}>
                      <span className={`night-seg-dot night-seg-${k}`} /> {SEGMENT_LABELS[k]}
                    </span>
                  ))}
                </span>
                <span>{formatLocalTime(segs[segs.length - 1].end_utc, timeZone)}</span>
              </div>
            </div>
          )}

          <div className="col" style={{ gap: "0.3rem" }}>
            <div className="stat-label">Filtres cette nuit</div>
            {summary.filter_verdicts.map((v) => (
              <div key={v.family} className="row" style={{ justifyContent: "space-between" }}>
                <span>{v.label_fr}</span>
                <span className={`badge ${VERDICT_LABELS[v.verdict].cls}`}>
                  {VERDICT_LABELS[v.verdict].text}
                </span>
              </div>
            ))}
          </div>

          {summary.mixed_strategy && (
            <div className="stat-box col" style={{ gap: "0.45rem" }}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.4rem" }}>
                <div className="stat-label">Stratégie mixte Lune / sans-Lune conseillée</div>
                {onActivateMixedStrategy && (
                  <button
                    type="button"
                    className={`btn btn-sm ${mixedStrategyActive ? "btn-primary" : ""}`}
                    disabled={mixedStrategyActive}
                    onClick={onActivateMixedStrategy}
                  >
                    {mixedStrategyActive ? "✓ Mode mixte actif" : "Appliquer au plan"}
                  </button>
                )}
              </div>
              <div style={{ fontSize: "0.84rem" }}>{summary.mixed_strategy.summary_fr}</div>
              <div className="grid-2" style={{ gap: "0.45rem" }}>
                {summary.mixed_strategy.phases.map((ph) => (
                  <div
                    key={`${ph.kind}-${ph.start_utc}`}
                    className="col"
                    style={{
                      gap: "0.15rem",
                      padding: "0.45rem 0.6rem",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      fontSize: "0.8rem",
                    }}
                  >
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <strong>{ph.label_fr}</strong>
                      <span className="mono muted">
                        {formatLocalTime(ph.start_utc, timeZone)} →{" "}
                        {formatLocalTime(ph.end_utc, timeZone)} ({formatDuration(ph.duration_minutes)})
                      </span>
                    </div>
                    <div className="muted">Filtres : {ph.recommended_filters_fr}</div>
                    <div className="muted">Cibles : {ph.recommended_types_fr}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="row" style={{ flexWrap: "wrap", gap: "0.35rem" }}>
            {summary.favored_types.map((t) => (
              <span key={t} className="badge badge-success">
                {OBJECT_TYPE_LABELS[t]}
              </span>
            ))}
            {summary.discouraged_types.map((t) => (
              <span key={t} className="badge badge-danger" style={{ textDecoration: "line-through" }}>
                {OBJECT_TYPE_LABELS[t]}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
