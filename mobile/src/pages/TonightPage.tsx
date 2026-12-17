import { useEffect, useRef, useState } from "react";
import { api } from "@shared/api/client";
import { NightSummaryBanner } from "@shared/components/NightSummaryBanner";
import type { PlanResponse, Site } from "@shared/types/astro";
import { formatDuration, formatLocalTime } from "@shared/utils/format";
import { changedOptionCount, slotHeading, withTargetCount, type PlanOptions } from "./tonight/plan";
import { Thumb } from "./targets/Thumb";

export function TonightPage(props: {
  site: Site | null;
  rigId: string;
  nightDate: string;
  options: PlanOptions;
  onOptions: (patch: Partial<PlanOptions>) => void;
  onMoreOptions: () => void;
  pinnedTargetIds: string[];
  onUnpin: (targetId: string) => void;
  onOpen: (targetId: string) => void;
}) {
  const { site, rigId, nightDate, options, pinnedTargetIds } = props;
  const siteId = site?.id ?? "";
  const [resp, setResp] = useState<PlanResponse | null>(null);
  const [planIdx, setPlanIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reqId = useRef(0);

  // Recalcul à chaque changement ; une réponse dépassée par une demande plus récente est ignorée.
  const pins = pinnedTargetIds.join(",");
  useEffect(() => {
    if (!siteId || !rigId) return;
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    api
      .generatePlan({
        site_id: siteId,
        rig_id: rigId,
        night_date: nightDate,
        target_count: options.targetCount,
        twilight_mode: options.twilightMode,
        min_slot_minutes: options.minSlotMinutes,
        transition_minutes: options.transitionMinutes,
        allow_mosaics: options.allowMosaics,
        pinned_target_ids: pins ? pins.split(",") : [],
        object_types: options.objectType === "all" ? null : [options.objectType],
        exclude_completed: options.excludeCompleted,
      })
      .then((res) => {
        if (id !== reqId.current) return;
        setResp(res);
        setPlanIdx(0);
      })
      .catch((err: unknown) => {
        if (id === reqId.current) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (id === reqId.current) setLoading(false);
      });
  }, [siteId, rigId, nightDate, options, pins, attempt]);

  const plan = resp?.plans[planIdx] ?? null;
  const timezone = site?.timezone ?? "UTC";
  const changed = changedOptionCount(options);

  return (
    <section className="m-page m-stack m-tonight">
      <h1 className="m-page-title">Ce soir</h1>
      <div className="m-chips" role="group" aria-label="Nombre de cibles">
        {([1, 2, 3, 4] as const).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={options.targetCount === n}
            onClick={() => props.onOptions(withTargetCount(options, n))}
          >
            {n} cible{n > 1 ? "s" : ""}
          </button>
        ))}
      </div>
      <div className="m-chips" role="group" aria-label="Programme">
        <button type="button" aria-pressed={changed > 0} onClick={props.onMoreOptions}>
          Options{changed > 0 ? ` (${changed})` : ""}
        </button>
        <button type="button" disabled={loading} onClick={() => setAttempt((n) => n + 1)}>
          ↻ Recalculer
        </button>
      </div>

      {pinnedTargetIds.length > 0 && (
        <div className="m-chips" role="group" aria-label="Cibles épinglées">
          {pinnedTargetIds.map((pid) => (
            <button
              key={pid}
              type="button"
              aria-pressed={true}
              aria-label={`Retirer l'épingle de ${pid}`}
              onClick={() => props.onUnpin(pid)}
            >
              ★ {pid} ✕
            </button>
          ))}
        </div>
      )}

      {!site || !rigId ? (
        <p className="m-muted">Choisissez un site et un rig dans la barre du haut.</p>
      ) : error ? (
        <div className="m-note m-note-error" role="alert">
          Programme non calculé : {error}{" "}
          <button type="button" className="m-link" onClick={() => setAttempt((n) => n + 1)}>
            Réessayer
          </button>
        </div>
      ) : !resp ? (
        <p className="m-muted" aria-live="polite">
          Calcul du programme…
        </p>
      ) : (
        <div className={`m-stack${loading ? " m-busy" : ""}`} aria-busy={loading}>
          <NightSummaryBanner summary={resp.night_summary} timeZone={timezone} />
          {resp.warnings_fr.map((w) => (
            <p key={w} className="m-note m-note-warning">
              {w}
            </p>
          ))}
          {resp.plans.length > 1 && (
            <div className="m-chips" role="group" aria-label="Alternatives">
              {resp.plans.map((p, idx) => (
                <button
                  key={p.rank}
                  type="button"
                  aria-pressed={planIdx === idx}
                  onClick={() => setPlanIdx(idx)}
                >
                  Plan {idx + 1} · {p.total_score.toFixed(0)}
                </button>
              ))}
            </div>
          )}
          {!plan ? (
            <p className="m-muted">
              Aucun programme possible cette nuit avec ces réglages ({resp.candidate_count}{" "}
              cible{resp.candidate_count > 1 ? "s" : ""} candidate
              {resp.candidate_count > 1 ? "s" : ""}).
            </p>
          ) : (
            <>
              <p className="m-muted">
                Couverture de la nuit : {plan.coverage_pct.toFixed(0)} %
                {loading ? " · recalcul…" : ""}
              </p>
              {plan.warnings_fr.map((w) => (
                <p key={w} className="m-note m-note-warning">
                  {w}
                </p>
              ))}
              <ul className="m-list m-targets">
                {plan.slots.map((slot, idx) => {
                  const heading = slotHeading(slot, resp.curves_by_target[slot.target.id]);
                  return (
                    <li key={`${slot.target.id}-${idx}`}>
                      <button
                        type="button"
                        className="m-list-item m-target-row m-slot"
                        onClick={() => props.onOpen(slot.target.id)}
                      >
                        <Thumb targetId={slot.target.id} size={56} />
                        <span className="m-target-info">
                          <span className="m-slot-time">
                            {formatLocalTime(slot.start_utc, timezone)} →{" "}
                            {formatLocalTime(slot.end_utc, timezone)} ·{" "}
                            {formatDuration(slot.duration_minutes)}
                          </span>
                          <span className="m-target-name">
                            <strong>{slot.target.id}</strong> {slot.target.common_name_fr}
                          </span>
                          <span className="m-muted">
                            max {slot.max_altitude_deg.toFixed(0)}°
                            {heading ? ` · ${heading}` : ""}
                            {slot.min_moon_separation_deg !== null
                              ? ` · Lune à ${slot.min_moon_separation_deg.toFixed(0)}°`
                              : ""}
                            {slot.framing.total_panels > 1
                              ? ` · Mosaïque ${slot.framing.rows}×${slot.framing.cols}`
                              : ""}
                          </span>
                          <span className="m-target-badges">
                            <span className="m-badge">Score {slot.score.total.toFixed(0)}</span>
                            {pinnedTargetIds.includes(slot.target.id) && (
                              <span className="m-badge">★ Épinglée</span>
                            )}
                            {slot.meridian_flip_in_slot && (
                              <span className="m-badge">Flip méridien</span>
                            )}
                            {slot.filters.moon_warning && <span className="m-badge">☾ Lune</span>}
                          </span>
                          {slot.warnings_fr.map((w) => (
                            <span key={w} className="m-slot-warning">
                              {w}
                            </span>
                          ))}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
