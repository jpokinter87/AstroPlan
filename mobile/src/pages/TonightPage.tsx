import { useEffect, useRef, useState } from "react";
import { api } from "@shared/api/client";
import { NightSummaryBanner } from "@shared/components/NightSummaryBanner";
import { NightTimeline, type SlotTimeRange } from "@shared/components/NightTimeline";
import type {
  NightPlan,
  PlanResponse,
  SavedSession,
  Site,
  TargetVisibility,
} from "@shared/types/astro";
import {
  formatDuration,
  formatExposureHours,
  formatLocalTime,
  slotExposureShare,
  todayIsoDate,
} from "@shared/utils/format";
import { describeLiveNight } from "@shared/utils/liveNight";
import { sessionEvaluateRequest } from "@shared/utils/sessions";
import {
  changedOptionCount,
  clearWindow,
  slotHeading,
  withTargetCount,
  type PlanOptions,
} from "./tonight/plan";
import { Thumb } from "./targets/Thumb";
import type { NightWeather } from "./tonight/useWeather";
import { WeatherBanner } from "./tonight/WeatherBanner";
import { TouchAltitudeChart } from "./chart/TouchAltitudeChart";
import { planSkyPaths, prefetchSkyImages } from "./tonight/prefetch";

export function TonightPage(props: {
  site: Site | null;
  rigId: string;
  /** Alt-azimutal sans retournement : « culmination » plutôt que « méridien ». */
  isSmartTelescope: boolean;
  nightDate: string;
  options: PlanOptions;
  onOptions: (patch: Partial<PlanOptions>) => void;
  onMoreOptions: () => void;
  weather: NightWeather;
  onOpenWeather: () => void;
  onOpenSessions: () => void;
  /** Programme affiché (pour le sauvegarder depuis la feuille « Sessions »). */
  onPlanShown: (plan: NightPlan | null) => void;
  /** Session rouverte : son plan s'affiche figé, sans alternatives ni glisser. */
  session: SavedSession | null;
  onCloseSession: () => void;
  onRecalcSession: (session: SavedSession) => void;
  pinnedTargetIds: string[];
  excludedTargetIds?: string[];
  onTogglePin: (targetId: string) => void;
  onExclude?: (targetId: string) => void;
  onUnexclude?: (targetId: string) => void;
  onClearExclusions?: () => void;
  onNextNewMoon?: (isoDate: string | null) => void;
  onOpen: (targetId: string) => void;
  /** Change quand un angle mémorisé a changé : le programme est recalculé. */
  refresh: number;
  /** Horloge injectée pour les tests (défaut : horloge système rafraîchie chaque minute). */
  nowMs?: number;
}) {
  const {
    site,
    rigId,
    isSmartTelescope,
    nightDate,
    options,
    pinnedTargetIds,
    excludedTargetIds = [],
    session,
    onNextNewMoon,
  } = props;
  const siteId = site?.id ?? "";
  const [resp, setResp] = useState<PlanResponse | null>(null);
  const [planIdx, setPlanIdx] = useState(0);
  /** Programme ajusté à la main sur la frise ou après un remplacement (réévalué par le serveur). */
  const [adjusted, setAdjusted] = useState<NightPlan | null>(null);
  const [adjustedCurves, setAdjustedCurves] = useState<Record<string, TargetVisibility>>({});
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Fenêtre dégagée imposée au programme affiché (null : toute la nuit). */
  const [usedWindow, setUsedWindow] = useState<{ start: string; end: string } | null>(null);
  const reqId = useRef(0);
  const skipNextAutoRun = useRef(false);
  const [clockMs, setClockMs] = useState(() => props.nowMs ?? Date.now());
  useEffect(() => {
    if (props.nowMs !== undefined) return;
    const id = window.setInterval(() => setClockMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [props.nowMs]);
  const liveNowMs = props.nowMs ?? clockMs;
  /** Courbes du plan figé, rattachées à leur session (une autre session ne les réutilise pas). */
  const [sessionCurves, setSessionCurves] = useState<{
    id: string;
    curves: Record<string, TargetVisibility>;
  } | null>(null);
  const [sessionCurvesError, setSessionCurvesError] = useState<string | null>(null);

  // Les courbes du plan figé viennent du moteur local, à partir des créneaux sauvegardés.
  const transitionMinutes = options.transitionMinutes;
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setSessionCurvesError(null);
    api
      .evaluatePlan(sessionEvaluateRequest(session, transitionMinutes))
      .then((res) => {
        if (!cancelled) setSessionCurves({ id: session.id, curves: res.curves_by_target });
      })
      .catch((err: unknown) => {
        if (!cancelled) setSessionCurvesError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [session, transitionMinutes]);

  // Avec l'option fenêtre dégagée, le calcul attend la météo de la nuit choisie.
  const win = clearWindow(options.clearWindowOnly, props.weather.forecast);
  const gateOpen = !options.clearWindowOnly || props.weather.ready;
  const winStart = win?.start ?? null;
  const winEnd = win?.end ?? null;

  // Recalcul à chaque changement ; une réponse dépassée par une demande plus récente est ignorée.
  const pins = pinnedTargetIds.join(",");
  const exclusions = excludedTargetIds.join(",");
  useEffect(() => {
    if (skipNextAutoRun.current) {
      skipNextAutoRun.current = false;
      return;
    }
    if (!siteId || !rigId || !gateOpen) return;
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
        excluded_target_ids: exclusions ? exclusions.split(",") : [],
        object_types: options.objectTypes.length ? options.objectTypes : null,
        constellations: options.constellations.length ? options.constellations : null,
        far_from_moon: options.farFromMoon,
        fit_exposure: options.fitExposure,
        exclude_completed: options.excludeCompleted,
        ...(winStart && winEnd ? { window_start_utc: winStart, window_end_utc: winEnd } : {}),
      })
      .then((res) => {
        if (id !== reqId.current) return;
        setResp(res);
        onNextNewMoon?.(res.next_new_moon_date ?? null);
        setUsedWindow(winStart && winEnd ? { start: winStart, end: winEnd } : null);
        setPlanIdx(0);
        setAdjusted(null);
        setAdjustError(null);
      })
      .catch((err: unknown) => {
        if (id === reqId.current) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (id === reqId.current) setLoading(false);
      });
  }, [
    siteId,
    rigId,
    nightDate,
    options,
    pins,
    exclusions,
    attempt,
    gateOpen,
    winStart,
    winEnd,
    props.refresh,
    onNextNewMoon,
  ]);

  const plan = session ? session.plan : (adjusted ?? resp?.plans[planIdx] ?? null);
  // Pendant un recalcul, l'ancien programme ne correspond plus au contexte : rien à sauvegarder.
  const savable = loading || error ? null : plan;
  const { onPlanShown } = props;
  useEffect(() => onPlanShown(savable), [savable, onPlanShown]);
  // Images du ciel des cibles affichées, gardées pour l'aperçu de cadrage hors ligne.
  const optics = resp?.optics ?? null;
  useEffect(() => {
    if (plan && optics) void prefetchSkyImages(planSkyPaths(plan.slots, optics));
  }, [plan, optics]);
  const timezone = site?.timezone ?? "UTC";
  const curves = session
    ? sessionCurves?.id === session.id
      ? sessionCurves.curves
      : {}
    : { ...resp?.curves_by_target, ...adjustedCurves };
  const chartCurves = (plan?.slots ?? [])
    .filter((sl) => curves[sl.target.id])
    .map((sl) => ({ id: sl.target.id, label: sl.target.id, visibility: curves[sl.target.id] }));

  // Comme handleUpdateSlots du PC : le serveur réévalue le programme aux nouvelles heures.
  const updateSlots = async (ranges: SlotTimeRange[]) => {
    if (!plan || ranges.length !== plan.slots.length) return;
    const id = reqId.current;
    try {
      const res = await api.evaluatePlan({
        site_id: siteId,
        rig_id: rigId,
        night_date: nightDate,
        twilight_mode: options.twilightMode,
        transition_minutes: options.transitionMinutes,
        slots: plan.slots.map((sl, i) => ({
          target_id: sl.target.id,
          start_utc: ranges[i].start_utc,
          end_utc: ranges[i].end_utc,
          camera_pa_deg: sl.framing.camera_pa_deg,
        })),
      });
      if (id !== reqId.current) return;
      setAdjusted(res.plan);
      setAdjustedCurves((prev) => ({ ...prev, ...res.curves_by_target }));
      setAdjustError(null);
    } catch (err: unknown) {
      if (id === reqId.current) setAdjustError(err instanceof Error ? err.message : String(err));
    }
  };
  // Remplacer une cible tout en conservant les autres cibles du plan affiché.
  const replaceSlot = async (slotIdx: number) => {
    if (!plan || !siteId || !rigId || replacingId !== null) return;
    const slot = plan.slots[slotIdx];
    if (!slot) return;
    const otherIds = plan.slots.filter((_, i) => i !== slotIdx).map((sl) => sl.target.id);
    const nextExcluded = excludedTargetIds.includes(slot.target.id)
      ? excludedTargetIds
      : [...excludedTargetIds, slot.target.id];
    const willMutateState =
      nextExcluded !== excludedTargetIds || pinnedTargetIds.includes(slot.target.id);
    if (willMutateState && props.onExclude) {
      skipNextAutoRun.current = true;
      props.onExclude(slot.target.id);
    }

    const id = ++reqId.current;
    setReplacingId(slot.target.id);
    setAdjustError(null);
    try {
      const res = await api.generatePlan({
        site_id: siteId,
        rig_id: rigId,
        night_date: nightDate,
        target_count: plan.slots.length,
        twilight_mode: options.twilightMode,
        min_slot_minutes: options.minSlotMinutes,
        transition_minutes: options.transitionMinutes,
        allow_mosaics: options.allowMosaics,
        pinned_target_ids: otherIds,
        excluded_target_ids: nextExcluded,
        object_types: options.objectTypes.length ? options.objectTypes : null,
        constellations: options.constellations.length ? options.constellations : null,
        far_from_moon: options.farFromMoon,
        fit_exposure: options.fitExposure,
        exclude_completed: options.excludeCompleted,
        ...(winStart && winEnd ? { window_start_utc: winStart, window_end_utc: winEnd } : {}),
      });
      if (id !== reqId.current) return;
      if (res.plans.length > 0) {
        setAdjusted(res.plans[0]);
        setAdjustedCurves((prev) => ({ ...prev, ...res.curves_by_target }));
        setAdjustError(null);
      } else {
        setAdjustError(
          res.warnings_fr[0] ??
            `Aucune cible de remplacement disponible en conservant ${otherIds.join(", ")}.`,
        );
      }
    } catch (err: unknown) {
      if (id === reqId.current) {
        setAdjustError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (id === reqId.current) setReplacingId(null);
    }
  };

  const changed = changedOptionCount(options);
  const weatherHours = props.weather.forecast?.available ? props.weather.forecast.hours : undefined;
  const liveStatus =
    resp && plan
      ? describeLiveNight({
          nowMs: liveNowMs,
          todayIso: todayIsoDate(),
          nightBounds: resp.night_bounds,
          slots: plan.slots,
          moon: resp.moon,
          isSmartTelescope,
          timezone,
        })
      : null;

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
        <button
          type="button"
          aria-pressed={options.clearWindowOnly}
          onClick={() => props.onOptions({ clearWindowOnly: !options.clearWindowOnly })}
        >
          ☁ Fenêtre dégagée
        </button>
        <button type="button" onClick={props.onOpenSessions}>
          Sessions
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
              onClick={() => props.onTogglePin(pid)}
            >
              ★ {pid} ✕
            </button>
          ))}
        </div>
      )}

      {excludedTargetIds.length > 0 && props.onUnexclude && (
        <div className="m-chips" role="group" aria-label="Cibles exclues pour cette nuit">
          {excludedTargetIds.map((eid) => (
            <button
              key={eid}
              type="button"
              className="m-chip-excluded"
              aria-label={`Rétablir ${eid}`}
              onClick={() => props.onUnexclude?.(eid)}
            >
              ✕ {eid}
            </button>
          ))}
          {excludedTargetIds.length >= 2 && props.onClearExclusions && (
            <button type="button" onClick={props.onClearExclusions}>
              Effacer
            </button>
          )}
        </div>
      )}

      {site && (
        <WeatherBanner
          forecast={props.weather.forecast}
          ready={props.weather.ready}
          timeZone={site.timezone}
          onOpen={props.onOpenWeather}
        />
      )}

      {session && (
        <div className="m-note m-session-banner" role="status">
          <strong>Session : {session.name}</strong>
          <span className="m-muted">
            Programme sauvegardé, affiché tel quel.
            {sessionCurvesError ? ` Courbes indisponibles : ${sessionCurvesError}` : ""}
          </span>
          <div className="m-row">
            <button
              type="button"
              className="m-btn m-grow"
              onClick={() => props.onRecalcSession(session)}
            >
              Recalculer avec ces cibles
            </button>
            <button type="button" className="m-btn" onClick={props.onCloseSession}>
              Fermer
            </button>
          </div>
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
          {!session && (resp.plans.length > 1 || adjusted) && (
            <div className="m-chips" role="group" aria-label="Alternatives">
              {resp.plans.map((p, idx) => (
                <button
                  key={p.rank}
                  type="button"
                  aria-pressed={!adjusted && planIdx === idx}
                  onClick={() => {
                    setAdjusted(null);
                    setPlanIdx(idx);
                  }}
                >
                  Plan {idx + 1} · {p.total_score.toFixed(0)}
                </button>
              ))}
              {adjusted && (
                <button type="button" aria-pressed={true}>
                  Ajusté · {adjusted.total_score.toFixed(0)}
                </button>
              )}
            </div>
          )}
          {!plan ? (
            <p className="m-muted">
              Aucun programme possible cette nuit avec ces réglages ({resp.candidate_count}{" "}
              cible{resp.candidate_count > 1 ? "s" : ""} candidate
              {resp.candidate_count > 1 ? "s" : ""}).
              {usedWindow &&
                ` Fenêtre dégagée limitée à ${formatLocalTime(usedWindow.start, timezone)} → ${formatLocalTime(usedWindow.end, timezone)} : essayez moins de cibles ou désactivez « Fenêtre dégagée ».`}
            </p>
          ) : (
            <>
              {!session && options.clearWindowOnly && !usedWindow && (
                <p className="m-note m-note-warning">
                  Pas de fenêtre dégagée d'au moins 1 h dans la prévision : programme sur toute
                  la nuit.
                </p>
              )}
              <p className="m-muted">
                {session
                  ? "Couverture du programme sauvegardé"
                  : usedWindow
                  ? `Fenêtre dégagée ${formatLocalTime(usedWindow.start, timezone)} → ${formatLocalTime(usedWindow.end, timezone)} · couverture`
                  : "Couverture de la nuit"}
                {` : ${plan.coverage_pct.toFixed(0)}\u00a0%`}
                {loading ? " · recalcul…" : ""}
              </p>
              {plan.warnings_fr.map((w) => (
                <p key={w} className="m-note m-note-warning">
                  {w}
                </p>
              ))}
              {adjustError && (
                <p className="m-note m-note-error" role="alert">
                  Ajustement non pris en compte : {adjustError}
                </p>
              )}
              {liveStatus && (
                <div className="m-live-banner" role="status">
                  {liveStatus.phase === "before" ? (
                    <span>⏳ {liveStatus.headlineFr}</span>
                  ) : (
                    <>
                      <span className="m-live-head">
                        <span className="m-live-dot" aria-hidden="true" />
                        <strong>En direct</strong> · {liveStatus.statusFr}
                      </span>
                      {liveStatus.nextEventFr && (
                        <span className="m-muted">Prochain : {liveStatus.nextEventFr}</span>
                      )}
                    </>
                  )}
                </div>
              )}
              <div className="m-timeline">
                <NightTimeline
                  nightBounds={resp.night_bounds}
                  timezone={timezone}
                  slots={plan.slots}
                  onUpdateSlots={session ? undefined : updateSlots}
                  highlight={session ? null : usedWindow}
                  nowMs={liveNowMs}
                />
              </div>
              {chartCurves.length > 0 && site && (
                <TouchAltitudeChart
                  site={site}
                  nightBounds={resp.night_bounds}
                  moon={resp.moon}
                  curves={chartCurves}
                  slots={plan.slots}
                  isSmartTelescope={isSmartTelescope}
                  nowMs={liveNowMs}
                  weatherHours={weatherHours}
                />
              )}
              <ul className="m-list m-targets">
                {plan.slots.map((slot, idx) => {
                  const heading = slotHeading(slot, curves[slot.target.id]);
                  const isPinned = pinnedTargetIds.includes(slot.target.id);
                  return (
                    <li key={`${slot.target.id}-${idx}`} className="m-slot-card">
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
                          {slot.exposure && (
                            <span className="m-muted">
                              Pose conseillée {formatExposureHours(slot.exposure.total_hours)} ·{" "}
                              {slotExposureShare(slot)}
                            </span>
                          )}
                          <span className="m-target-badges">
                            <span className="m-badge">Score {slot.score.total.toFixed(0)}</span>
                            {isPinned && <span className="m-badge">★ Épinglée</span>}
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
                      <div className="m-slot-actions" role="group" aria-label={`Actions pour ${slot.target.id}`}>
                        <button
                          type="button"
                          aria-pressed={isPinned}
                          onClick={() => props.onTogglePin(slot.target.id)}
                        >
                          {isPinned ? "★ Épinglée" : "☆ Épingler"}
                        </button>
                        {!session && plan.slots.length > 1 && props.onExclude && (
                          <button
                            type="button"
                            disabled={replacingId !== null}
                            onClick={() => void replaceSlot(idx)}
                          >
                            {replacingId === slot.target.id ? "⏳ Rempl.…" : "↻ Remplacer"}
                          </button>
                        )}
                        {!session && props.onExclude && (
                          <button
                            type="button"
                            disabled={replacingId !== null}
                            onClick={() => props.onExclude?.(slot.target.id)}
                          >
                            ✕ Exclure
                          </button>
                        )}
                      </div>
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
