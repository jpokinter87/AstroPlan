import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { AllSkyChart } from "../components/AllSkyChart";
import { AltitudeChart } from "../components/AltitudeChart";
import { CollapsibleSection } from "../components/CollapsibleSection";
import { ConstellationMultiSelect } from "../components/ConstellationMultiSelect";
import { MosaicPreview, type CustomFramingCenter } from "../components/MosaicPreview";
import { NightTimeline, type SlotTimeRange } from "../components/NightTimeline";
import { NightSummaryBanner } from "../components/NightSummaryBanner";
import { TargetImageModal } from "../components/TargetImageModal";
import { TargetThumbnail } from "../components/TargetThumbnail";
import { TypeMultiSelect } from "../components/TypeMultiSelect";
import { WeatherGrid } from "../components/WeatherGrid";
import { WeekAheadList } from "../components/WeekAheadList";
import { NumberInput } from "../components/NumberInput";
import type {
  FilterCode,
  JournalLogDraft,
  NightPlan,
  ObjectType,
  PlannedSlot,
  PlanResponse,
  ProjectSeasonAlert,
  RigWithOptics,
  SavedSession,
  Site,
  Target,
  TargetVisibility,
  TwilightMode,
  WeatherForecast,
} from "../types/astro";
import {
  asiairAngleDeg,
  formatCardinal,
  formatDecDms,
  formatDuration,
  formatExposureHours,
  formatLocalTime,
  formatRaHms,
  moonlessHint,
  slotExposureShare,
  todayIsoDate,
  FRAMING_STATUS_LABELS,
  OBJECT_TYPE_LABELS,
} from "../utils/format";
import { describeLiveNight, formatShortDateFr, shiftIsoDate } from "../utils/liveNight";
import {
  defaultSessionName,
  missingSessionContext,
  sessionEvaluateRequest,
  sessionTargetIds,
} from "../utils/sessions";
import {
  checkRigWindLimit,
  modelAgreementLevel,
  seeingBadgeClass,
  transparencyBadgeClass,
} from "../utils/weather";

const REOPEN_TITLE = {
  ok: "Afficher le programme sauvegardé",
  site: "Le site de cette session a été supprimé.",
  rig: "Le matériel de cette session a été supprimé.",
} as const;

type ChartViewMode = "altitude" | "allsky" | "both";
const CHART_VIEW_KEY = "astroplan.plannerChartView";
const AEROSOLS_KEY = "astroplan.weatherIncludeAerosols";

function loadChartViewMode(): ChartViewMode {
  try {
    const raw = window.localStorage.getItem(CHART_VIEW_KEY);
    if (raw === "altitude" || raw === "allsky" || raw === "both") return raw;
  } catch {
    // ignore
  }
  return "altitude";
}

function loadIncludeAerosols(): boolean {
  try {
    return window.localStorage.getItem(AEROSOLS_KEY) === "true";
  } catch {
    return false;
  }
}

interface PlannerPageProps {
  sites: Site[];
  rigs: RigWithOptics[];
  activeSiteId: string;
  activeRigId: string;
  nightDate: string;
  twilightMode: TwilightMode;
  pinnedTargetIds: string[];
  onChangeSite: (id: string) => void;
  onChangeRig: (id: string) => void;
  onChangeDate: (d: string) => void;
  onChangeTwilight: (m: TwilightMode) => void;
  onTogglePin: (targetId: string) => void;
  onClearPins: () => void;
  onLogSession?: (drafts: JournalLogDraft[]) => void;
}

export function PlannerPage({
  sites,
  rigs,
  activeSiteId,
  activeRigId,
  nightDate,
  twilightMode,
  pinnedTargetIds,
  onChangeSite,
  onChangeRig,
  onChangeDate,
  onChangeTwilight,
  onTogglePin,
  onClearPins,
  onLogSession,
}: PlannerPageProps) {
  const [targetCount, setTargetCount] = useState<1 | 2 | 3 | 4>(2);
  const [minSlotMinutes, setMinSlotMinutes] = useState<number>(90);
  const [transitionMinutes, setTransitionMinutes] = useState<number>(5);
  const [allowMosaics, setAllowMosaics] = useState<boolean>(true);
  const [useClearWindow, setUseClearWindow] = useState<boolean>(false);
  const [excludeCompleted, setExcludeCompleted] = useState<boolean>(false);
  const [typeFilter, setTypeFilter] = useState<ObjectType[]>([]);
  const [constellations, setConstellations] = useState<string[]>([]);
  const [farFromMoon, setFarFromMoon] = useState<boolean>(false);
  const [fitExposure, setFitExposure] = useState<boolean>(false);
  const [mixedMoonStrategy, setMixedMoonStrategy] = useState<boolean>(false);
  const [seasonAlerts, setSeasonAlerts] = useState<ProjectSeasonAlert[]>([]);

  const [pinQuery, setPinQuery] = useState("");
  const [pinMatches, setPinMatches] = useState<Target[]>([]);
  const [excludedTargetIds, setExcludedTargetIds] = useState<string[]>([]);
  const [addedJournalIds, setAddedJournalIds] = useState<string[]>([]);
  const [replacingTargetId, setReplacingTargetId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [chartView, setChartView] = useState<ChartViewMode>(loadChartViewMode);
  const [includeAerosols, setIncludeAerosols] = useState<boolean>(loadIncludeAerosols);
  const [debouncedMinSlot, setDebouncedMinSlot] = useState<number>(minSlotMinutes);
  const [debouncedTransition, setDebouncedTransition] = useState<number>(transitionMinutes);
  const skipNextAutoRunRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planResp, setPlanResp] = useState<PlanResponse | null>(null);
  const [planUsedWindow, setPlanUsedWindow] = useState(false);
  const [activePlanIdx, setActivePlanIdx] = useState(0);
  const [customPlan, setCustomPlan] = useState<NightPlan | null>(null);
  const [curves, setCurves] = useState<Record<string, TargetVisibility>>({});
  // Météo rattachée à sa nuit : celle d'une autre nuit ne doit jamais servir (audit M3)
  const [weatherState, setWeatherState] = useState<{ key: string; data: WeatherForecast | null } | null>(
    null,
  );
  const [sessions, setSessions] = useState<SavedSession[]>([]);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  // Session rouverte : son plan figé s'affiche tant que le contexte d'ouverture est inchangé.
  const [opened, setOpened] = useState<{
    session: SavedSession;
    count: number;
    pins: string[];
  } | null>(null);
  const [sessionCurves, setSessionCurves] = useState<Record<string, TargetVisibility>>({});
  // Relance du calcul après « Recalculer avec ces cibles » (une fois les épingles à jour).
  const [runNonce, setRunNonce] = useState(0);
  const [hdTarget, setHdTarget] = useState<Target | null>(null);

  // Modal aperçu cadrage / mosaïque
  const [previewSlot, setPreviewSlot] = useState<PlannedSlot | null>(null);
  // Orientation ou centre changé dans l'aperçu ouvert : appliqué au plan affiché à la fermeture
  const paOverrideRef = useRef<{ targetId: string; pa: number | null } | null>(null);
  const centerOverrideRef = useRef<{
    targetId: string;
    center: CustomFramingCenter | null;
  } | null>(null);
  const planReqIdRef = useRef(0);

  const activeSite = sites.find((s) => s.id === activeSiteId) ?? sites[0];
  const activeRigEntry = rigs.find((r) => r.rig.id === activeRigId) ?? rigs[0];
  const isSmartTelescope = activeRigEntry?.rig.category === "smart_telescope";

  const loadSessions = async () => {
    try {
      setSessions(await api.listSessions());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  // Horloge à la minute pour le mode « En direct » (curseur Maintenant + prochain événement)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Léger délai sur les champs numériques pour éviter un calcul à chaque chiffre tapé
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedMinSlot(minSlotMinutes);
      setDebouncedTransition(transitionMinutes);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [minSlotMinutes, transitionMinutes]);

  // Recherche rapide pour épingler une cible
  useEffect(() => {
    if (!pinQuery.trim()) {
      setPinMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      void api.searchCatalog(pinQuery, 8).then(setPinMatches).catch(() => setPinMatches([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [pinQuery]);

  const handleToggleAerosols = (enabled: boolean) => {
    setIncludeAerosols(enabled);
    try {
      window.localStorage.setItem(AEROSOLS_KEY, String(enabled));
    } catch {
      // ignore
    }
  };

  // Charge la météo pour le site & la date (sans invalider le plan lors de la bascule aérosols)
  const weatherKey = `${activeSiteId}|${nightDate}|${twilightMode}`;
  const weatherReady = weatherState?.key === weatherKey;
  const weather = weatherReady ? weatherState.data : null;
  useEffect(() => {
    if (!activeSiteId || !nightDate) return;
    let cancelled = false;
    const key = `${activeSiteId}|${nightDate}|${twilightMode}`;
    api
      .getWeather(activeSiteId, nightDate, twilightMode, includeAerosols)
      .then((w) => {
        if (!cancelled) setWeatherState({ key, data: w });
      })
      .catch(() => {
        if (!cancelled) setWeatherState({ key, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [activeSiteId, nightDate, twilightMode, includeAerosols]);

  // Charge les alertes « Fin de saison » sur les projets En cours du journal
  useEffect(() => {
    if (!activeSiteId || !nightDate || !api.getJournalSeasonAlerts) {
      setSeasonAlerts([]);
      return;
    }
    let cancelled = false;
    api
      .getJournalSeasonAlerts(activeSiteId, nightDate, twilightMode)
      .then((alerts) => {
        if (!cancelled) setSeasonAlerts(alerts);
      })
      .catch(() => {
        if (!cancelled) setSeasonAlerts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSiteId, nightDate, twilightMode]);

  const clearWindow =
    weather?.available && weather.clear_window_start_utc && weather.clear_window_end_utc
      ? { start: weather.clear_window_start_utc, end: weather.clear_window_end_utc }
      : null;

  const runPlan = async (countOverride?: 1 | 2 | 3 | 4) => {
    if (!activeSiteId || !activeRigId) return;
    const reqId = ++planReqIdRef.current;
    const count = countOverride ?? targetCount;
    setLoading(true);
    setError(null);
    setSaveMsg(null);
    setCustomPlan(null);
    setPreviewSlot(null);
    paOverrideRef.current = null;
    const planWindow = useClearWindow ? clearWindow : null;
    try {
      const res = await api.generatePlan({
        site_id: activeSiteId,
        rig_id: activeRigId,
        night_date: nightDate,
        target_count: count,
        twilight_mode: twilightMode,
        min_slot_minutes: debouncedMinSlot,
        transition_minutes: debouncedTransition,
        allow_mosaics: allowMosaics,
        pinned_target_ids: pinnedTargetIds,
        excluded_target_ids: excludedTargetIds,
        object_types: typeFilter.length ? typeFilter : null,
        constellations: constellations.length ? constellations : null,
        far_from_moon: farFromMoon,
        fit_exposure: fitExposure,
        mixed_moon_strategy: mixedMoonStrategy,
        exclude_completed: excludeCompleted,
        ...(planWindow ? { window_start_utc: planWindow.start, window_end_utc: planWindow.end } : {}),
      });
      if (reqId !== planReqIdRef.current) return;
      setPlanResp(res);
      setPlanUsedWindow(planWindow !== null);
      setActivePlanIdx(0);
      setCurves(res.curves_by_target);
    } catch (err) {
      if (reqId !== planReqIdRef.current) return;
      setError(err instanceof Error ? err.message : "Erreur de calcul du plan.");
    } finally {
      if (reqId === planReqIdRef.current) setLoading(false);
    }
  };

  // Recalcule automatiquement le plan dès qu'un réglage change ; avec la fenêtre dégagée,
  // on attend la météo de la nouvelle nuit.
  const planGateOpen = !useClearWindow || weatherReady;
  const clearWindowStart = useClearWindow ? (clearWindow?.start ?? "") : "";
  const clearWindowEnd = useClearWindow ? (clearWindow?.end ?? "") : "";
  useEffect(() => {
    if (skipNextAutoRunRef.current) {
      skipNextAutoRunRef.current = false;
      return;
    }
    if (activeSiteId && activeRigId && planGateOpen) {
      void runPlan();
    }
  }, [
    activeSiteId,
    activeRigId,
    nightDate,
    twilightMode,
    targetCount,
    debouncedMinSlot,
    debouncedTransition,
    allowMosaics,
    excludeCompleted,
    farFromMoon,
    fitExposure,
    mixedMoonStrategy,
    useClearWindow,
    clearWindowStart,
    clearWindowEnd,
    typeFilter,
    constellations,
    pinnedTargetIds,
    excludedTargetIds,
    planGateOpen,
    runNonce,
  ]);

  // Toute action sur le site, le matériel, la date, le crépuscule, le nombre d'objets ou les
  // épingles ferme la session rouverte.
  useEffect(() => {
    if (!opened) return;
    const s = opened.session;
    if (
      activeSiteId !== s.site_id ||
      activeRigId !== s.rig_id ||
      nightDate !== s.night_date ||
      twilightMode !== s.twilight_mode ||
      targetCount !== opened.count ||
      pinnedTargetIds !== opened.pins
    )
      setOpened(null);
  }, [opened, activeSiteId, activeRigId, nightDate, twilightMode, targetCount, pinnedTargetIds]);

  /** Bascule sur le contexte de la session, dont le plan s'affiche figé. */
  const reopenSession = (session: SavedSession) => {
    const count = Math.min(4, Math.max(1, session.plan.slots.length)) as 1 | 2 | 3 | 4;
    onChangeSite(session.site_id);
    onChangeRig(session.rig_id);
    onChangeDate(session.night_date);
    onChangeTwilight(session.twilight_mode);
    handleTargetCountClick(count);
    setOpened({ session, count, pins: pinnedTargetIds });
    setSessionCurves({});
    setSaveMsg(null);
    setError(null);
    // Les courbes du plan figé viennent du moteur, à partir des créneaux sauvegardés.
    api
      .evaluatePlan(sessionEvaluateRequest(session, transitionMinutes))
      .then((res) => setSessionCurves(res.curves_by_target))
      .catch((err: unknown) =>
        setError(`Courbes de la session indisponibles : ${err instanceof Error ? err.message : String(err)}`),
      );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Repart du calcul normal avec les cibles de la session (épinglées à la place des autres). */
  const recalcSession = (session: SavedSession) => {
    const ids = sessionTargetIds(session);
    onClearPins();
    ids.forEach(onTogglePin);
    handleTargetCountClick(ids.length as 1 | 2 | 3 | 4);
    setOpened(null);
    setRunNonce((n) => n + 1);
  };

  const displayedPlan: NightPlan | null =
    opened?.session.plan ??
    customPlan ??
    (planResp && planResp.plans[activePlanIdx] ? planResp.plans[activePlanIdx] : null);
  const shownCurves = opened ? sessionCurves : curves;

  const reevaluateSlots = async (
    nextSpecs: Array<{
      target_id: string;
      start_utc: string;
      end_utc: string;
      camera_pa_deg: number | null;
      center_ra_deg?: number | null;
      center_dec_deg?: number | null;
    }>,
  ) => {
    if (!activeSiteId || !activeRigId) return;
    try {
      const evaluated = await api.evaluatePlan({
        site_id: activeSiteId,
        rig_id: activeRigId,
        night_date: nightDate,
        twilight_mode: twilightMode,
        transition_minutes: transitionMinutes,
        slots: nextSpecs,
      });
      setCustomPlan(evaluated.plan);
      setCurves((prev) => ({ ...prev, ...evaluated.curves_by_target }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de réévaluer le créneau.");
    }
  };

  const handleUpdateSlots = async (ranges: SlotTimeRange[]) => {
    if (!displayedPlan) return;
    if (ranges.length !== displayedPlan.slots.length) return;
    await reevaluateSlots(
      displayedPlan.slots.map((sl, i) => ({
        target_id: sl.target.id,
        start_utc: ranges[i].start_utc,
        end_utc: ranges[i].end_utc,
        camera_pa_deg: sl.framing.camera_pa_deg,
      })),
    );
  };

  const closePreview = () => {
    const paOverride = paOverrideRef.current;
    const centerOverride = centerOverrideRef.current;
    paOverrideRef.current = null;
    centerOverrideRef.current = null;
    setPreviewSlot(null);
    if ((!paOverride && !centerOverride) || !displayedPlan) return;
    void reevaluateSlots(
      displayedPlan.slots.map((sl) => {
        const useCenter =
          centerOverride && sl.target.id === centerOverride.targetId
            ? centerOverride.center
            : sl.framing.center_ra_deg != null && sl.framing.center_dec_deg != null
              ? { raDeg: sl.framing.center_ra_deg, decDeg: sl.framing.center_dec_deg }
              : null;
        return {
          target_id: sl.target.id,
          start_utc: sl.start_utc,
          end_utc: sl.end_utc,
          camera_pa_deg:
            paOverride && sl.target.id === paOverride.targetId
              ? paOverride.pa
              : sl.framing.camera_pa_deg,
          center_ra_deg: useCenter?.raDeg ?? null,
          center_dec_deg: useCenter?.decDeg ?? null,
        };
      }),
    );
  };

  const handleSaveSession = async () => {
    if (!displayedPlan || !activeSite || !activeRigEntry) return;
    setError(null);
    try {
      await api.saveSession({
        name: defaultSessionName(nightDate, displayedPlan),
        night_date: nightDate,
        site_id: activeSite.id,
        rig_id: activeRigEntry.rig.id,
        target_count: displayedPlan.slots.length,
        twilight_mode: twilightMode,
        plan: displayedPlan,
        notes: "",
      });
      setSaveMsg("Session sauvegardée localement.");
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de la sauvegarde de la session.");
    }
  };

  const handleDeleteSession = async (session: SavedSession) => {
    if (!window.confirm(`Supprimer la session sauvegardée « ${session.name} » ?`)) return;
    setError(null);
    try {
      await api.deleteSession(session.id);
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de la suppression de la session.");
    }
  };

  const handleExport = async (format: "pdf" | "json" | "csv") => {
    if (!displayedPlan || !activeSiteId || !activeRigId) return;
    try {
      await api.exportSession(format, {
        site_id: activeSiteId,
        rig_id: activeRigId,
        night_date: nightDate,
        twilight_mode: twilightMode,
        plan: displayedPlan,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'export.");
    }
  };

  const handleTargetCountClick = (count: 1 | 2 | 3 | 4) => {
    setTargetCount(count);
    const suggestedMin = count >= 3 ? 60 : count === 2 ? 90 : 120;
    setMinSlotMinutes(suggestedMin);
    setDebouncedMinSlot(suggestedMin);
  };

  const handleTogglePinSafe = (targetId: string) => {
    if (!pinnedTargetIds.includes(targetId) && excludedTargetIds.includes(targetId)) {
      setExcludedTargetIds((prev) => prev.filter((id) => id !== targetId));
    }
    onTogglePin(targetId);
  };

  const handleExcludeTarget = (targetId: string) => {
    if (pinnedTargetIds.includes(targetId)) {
      onTogglePin(targetId);
    }
    setExcludedTargetIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
  };

  const handleReplaceSlot = async (slotIdx: number) => {
    if (!displayedPlan || !activeSiteId || !activeRigId) return;
    const slot = displayedPlan.slots[slotIdx];
    if (!slot) return;
    const otherIds = displayedPlan.slots
      .filter((_, i) => i !== slotIdx)
      .map((sl) => sl.target.id);
    const nextExcluded = excludedTargetIds.includes(slot.target.id)
      ? excludedTargetIds
      : [...excludedTargetIds, slot.target.id];

    // Met à jour les exclusions sans déclencher un recalcul complet qui écraserait le remplacement
    const willMutateState =
      nextExcluded !== excludedTargetIds || pinnedTargetIds.includes(slot.target.id);
    if (willMutateState) skipNextAutoRunRef.current = true;
    if (pinnedTargetIds.includes(slot.target.id)) onTogglePin(slot.target.id);
    if (nextExcluded !== excludedTargetIds) setExcludedTargetIds(nextExcluded);

    const reqId = ++planReqIdRef.current;
    const planWindow = useClearWindow ? clearWindow : null;
    setReplacingTargetId(slot.target.id);
    setError(null);
    setSaveMsg(null);
    try {
      const res = await api.generatePlan({
        site_id: activeSiteId,
        rig_id: activeRigId,
        night_date: nightDate,
        target_count: displayedPlan.slots.length,
        twilight_mode: twilightMode,
        min_slot_minutes: minSlotMinutes,
        transition_minutes: transitionMinutes,
        allow_mosaics: allowMosaics,
        pinned_target_ids: otherIds,
        excluded_target_ids: nextExcluded,
        object_types: typeFilter.length ? typeFilter : null,
        constellations: constellations.length ? constellations : null,
        far_from_moon: farFromMoon,
        fit_exposure: fitExposure,
        mixed_moon_strategy: mixedMoonStrategy,
        exclude_completed: excludeCompleted,
        ...(planWindow ? { window_start_utc: planWindow.start, window_end_utc: planWindow.end } : {}),
      });
      if (reqId !== planReqIdRef.current) return;
      if (res.plans.length > 0) {
        setCustomPlan(res.plans[0]);
        setCurves((prev) => ({ ...prev, ...res.curves_by_target }));
      } else {
        setError(
          res.warnings_fr[0] ??
            `Aucune cible de remplacement disponible en conservant ${otherIds.join(", ")}.`,
        );
      }
    } catch (err) {
      if (reqId !== planReqIdRef.current) return;
      setError(err instanceof Error ? err.message : "Impossible de remplacer cette cible.");
    } finally {
      if (reqId === planReqIdRef.current) setReplacingTargetId(null);
    }
  };

  const handleAddJournalSlot = async (slot: PlannedSlot) => {
    setError(null);
    try {
      await api.createProject({
        target_id: slot.target.id,
        status: "todo",
        goal_hours: slot.exposure?.moonless_hours ?? 4,
        notes: "",
      });
      setAddedJournalIds((prev) => (prev.includes(slot.target.id) ? prev : [...prev, slot.target.id]));
      setSaveMsg(`${slot.target.id} ajouté au journal d'observations.`);
    } catch (err) {
      setAddedJournalIds((prev) => (prev.includes(slot.target.id) ? prev : [...prev, slot.target.id]));
      setSaveMsg(
        err instanceof Error ? err.message : `${slot.target.id} est déjà dans le journal.`,
      );
    }
  };

  const draftFromSlot = (
    slot: PlannedSlot,
    dateIso: string,
    siteId: string,
    rigId: string,
  ): JournalLogDraft => {
    const flt: FilterCode =
      slot.filters.matched_owned_filters[0] ?? slot.filters.ideal_filters[0] ?? "UV_IR_CUT";
    return {
      target_id: slot.target.id,
      target_label: slot.target.common_name_fr
        ? `${slot.target.id} — ${slot.target.common_name_fr}`
        : slot.target.id,
      session_date: dateIso,
      site_id: siteId,
      rig_id: rigId,
      filter_used: flt,
      duration_minutes: slot.duration_minutes,
    };
  };

  const todayIso = todayIsoDate();
  const liveStatus =
    planResp && displayedPlan && activeSite
      ? describeLiveNight({
          nowMs,
          todayIso,
          nightBounds: planResp.night_bounds,
          slots: displayedPlan.slots,
          moon: planResp.moon,
          isSmartTelescope,
          timezone: activeSite.timezone,
        })
      : null;

  const chartCurves =
    displayedPlan?.slots
      .map((sl) => {
        const vis = shownCurves[sl.target.id];
        return vis ? { id: sl.target.id, label: `${sl.target.id} ${sl.target.common_name_fr ? `(${sl.target.common_name_fr})` : ""}`, visibility: vis } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null) ?? [];

  const slotAzimuthSummary = (slot: PlannedSlot): string | null => {
    const vis = shownCurves[slot.target.id];
    if (!vis || !vis.sample_times_utc.length) return null;
    const sMs = new Date(slot.start_utc).getTime();
    const eMs = new Date(slot.end_utc).getTime();
    let firstAz: number | null = null;
    let lastAz: number | null = null;
    vis.sample_times_utc.forEach((t, i) => {
      const ms = new Date(t).getTime();
      if (ms >= sMs - 600_000 && ms <= eMs + 600_000) {
        const az = vis.sample_azimuths_deg[i];
        if (az !== undefined) {
          if (firstAz === null) firstAz = az;
          lastAz = az;
        }
      }
    });
    if (firstAz === null || lastAz === null) return null;
    return `Az ${Math.round(firstAz)}° ${formatCardinal(firstAz)} → ${Math.round(lastAz)}° ${formatCardinal(lastAz)}`;
  };

  return (
    <div className="col" style={{ gap: "1.1rem" }}>
      {/* Panneau de configuration de la soirée */}
      <CollapsibleSection
        title="Paramètres de la soirée"
        storageKey="planner-config"
        defaultOpen={true}
        summary={
          <span className="mono">
            {nightDate}
            {activeSite ? ` · ${activeSite.name}` : ""}
            {activeRigEntry ? ` · ${activeRigEntry.rig.name}` : ""}
            {` · ${targetCount} objet${targetCount > 1 ? "s" : ""}`}
          </span>
        }
        actions={
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={loading || !activeSiteId || !activeRigId}
            onClick={() => {
              setOpened(null);
              void runPlan();
            }}
          >
            {loading ? "Calcul astronomique..." : "Recalculer"}
          </button>
        }
      >
        <div className="grid-4">
          <div className="field">
            <label className="field" style={{ gap: "0.25rem" }}>
              Date de la nuit (soirée du)
              <input
                type="date"
                value={nightDate}
                onChange={(e) => onChangeDate(e.target.value)}
              />
            </label>
            <div className="date-nav">
              <button
                type="button"
                className="btn btn-sm"
                title="Nuit précédente"
                onClick={() => onChangeDate(shiftIsoDate(nightDate, -1))}
              >
                ◀
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={nightDate === todayIso}
                onClick={() => onChangeDate(todayIso)}
              >
                Ce soir
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Nuit suivante"
                onClick={() => onChangeDate(shiftIsoDate(nightDate, 1))}
              >
                ▶
              </button>
              {planResp?.next_new_moon_date && (
                <button
                  type="button"
                  className="btn btn-sm"
                  title={`Aller à la prochaine Nouvelle Lune (${formatShortDateFr(planResp.next_new_moon_date)})`}
                  onClick={() => onChangeDate(planResp.next_new_moon_date!)}
                >
                  🌑 Nouvelle Lune
                </button>
              )}
            </div>
          </div>
          <label className="field">
            Site d'observation
            <select value={activeSiteId} onChange={(e) => onChangeSite(e.target.value)}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (Bortle {s.bortle_class})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Matériel (Rig)
            <select value={activeRigId} onChange={(e) => onChangeRig(e.target.value)}>
              {rigs.map(({ rig, optics }) => (
                <option key={rig.id} value={rig.id}>
                  {rig.name} ({optics.fov_width_deg.toFixed(1)}°×{optics.fov_height_deg.toFixed(1)}°)
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
              Nombre d'objets sur la nuit
            </span>
            <div className="segmented" style={{ marginTop: "0.25rem" }}>
              {([1, 2, 3, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={targetCount === n ? "active" : ""}
                  onClick={() => handleTargetCountClick(n)}
                >
                  {n} objet{n > 1 ? "s" : ""}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="row" style={{ alignItems: "flex-end", marginTop: "0.25rem" }}>
            <label className="field" style={{ width: 185 }}>
              Crépuscule
              <select
                value={twilightMode}
                onChange={(e) => onChangeTwilight(e.target.value as TwilightMode)}
              >
                <option value="astronomical">Astronomique (-18°)</option>
                <option value="nautical">Nautique (-12°)</option>
                <option value="civil">Civil (-6°)</option>
              </select>
            </label>
            <label className="field" style={{ width: 155 }}>
              Min / objet (min)
              <NumberInput
                min={30}
                max={360}
                step={15}
                value={minSlotMinutes}
                onChange={(v) => setMinSlotMinutes(v)}
              />
            </label>
            <label className="field" style={{ width: 145 }}>
              Transition (min)
              <NumberInput
                min={0}
                max={60}
                step={1}
                value={transitionMinutes}
                onChange={(v) => setTransitionMinutes(v)}
              />
            </label>
            <div className="field" style={{ width: 180 }}>
              Type de cible
              <TypeMultiSelect value={typeFilter} onChange={setTypeFilter} />
            </div>
            <div className="field" style={{ width: 200 }}>
              Constellation
              <ConstellationMultiSelect value={constellations} onChange={setConstellations} />
            </div>
            <label
              className="row"
              style={{ fontSize: "0.84rem", cursor: "pointer", minHeight: 38 }}
              title="Privilégie les cibles les plus éloignées de la Lune : utile autour de la Pleine Lune"
            >
              <input
                type="checkbox"
                checked={farFromMoon}
                onChange={(e) => setFarFromMoon(e.target.checked)}
              />
              Le plus loin possible de la Lune
            </label>
            <label
              className="row"
              style={{ fontSize: "0.84rem", cursor: "pointer", minHeight: 38 }}
              title="Privilégie les cibles dont le temps de pose conseillé tient dans leur créneau"
            >
              <input
                type="checkbox"
                checked={fitExposure}
                onChange={(e) => setFitExposure(e.target.checked)}
              />
              Pose réalisable dans la nuit
            </label>
            <label
              className="row"
              style={{ fontSize: "0.84rem", cursor: "pointer", minHeight: 38 }}
              title="Sur nuit à Lune partielle (≥ 2 cibles), place la bande étroite/amas sous la Lune et les galaxies/objets faibles pendant les heures sans Lune"
            >
              <input
                type="checkbox"
                checked={mixedMoonStrategy}
                onChange={(e) => setMixedMoonStrategy(e.target.checked)}
              />
              Stratégie mixte Lune / sans-Lune
              {planResp?.night_summary.mixed_strategy && (
                <span className="badge badge-accent" style={{ fontSize: "0.7rem" }}>
                  Nuit mixte
                </span>
              )}
            </label>
            <label className="row" style={{ fontSize: "0.84rem", cursor: "pointer", minHeight: 38 }}>
              <input
                type="checkbox"
                checked={allowMosaics}
                onChange={(e) => setAllowMosaics(e.target.checked)}
              />
              Autoriser mosaïques
            </label>
            <label className="row" style={{ fontSize: "0.84rem", cursor: "pointer", minHeight: 38 }}>
              <input
                type="checkbox"
                checked={excludeCompleted}
                onChange={(e) => setExcludeCompleted(e.target.checked)}
              />
              Masquer terminés
            </label>
            <label
              className="row"
              style={{ fontSize: "0.84rem", cursor: clearWindow ? "pointer" : "not-allowed", minHeight: 38 }}
              title={
                clearWindow
                  ? "Ne planifier que pendant la fenêtre la plus dégagée annoncée par la météo"
                  : "Aucune fenêtre dégagée d'au moins 1 h dans la prévision"
              }
            >
              <input
                type="checkbox"
                checked={useClearWindow && clearWindow !== null}
                disabled={!clearWindow}
                onChange={(e) => setUseClearWindow(e.target.checked)}
              />
              Planifier sur la fenêtre dégagée
            </label>
        </div>

        {/* Épinglage de cible(s) prioritaire(s) */}
        <div className="row" style={{ borderTop: "1px solid var(--border)", paddingTop: "0.65rem" }}>
          <div style={{ position: "relative", minWidth: 260 }}>
            <input
              placeholder="Épingler une cible (ex: M31, NGC7000, M42)..."
              value={pinQuery}
              onChange={(e) => setPinQuery(e.target.value)}
              style={{ width: "100%" }}
            />
            {pinMatches.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: "100%",
                  left: 0,
                  right: 0,
                  zIndex: 40,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: 8,
                  marginTop: 4,
                  maxHeight: 220,
                  overflowY: "auto",
                }}
              >
                {pinMatches.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="list-item"
                    style={{ borderRadius: 0, border: "none", borderBottom: "1px solid var(--border)" }}
                    onClick={() => {
                      if (!pinnedTargetIds.includes(t.id)) handleTogglePinSafe(t.id);
                      setPinQuery("");
                      setPinMatches([]);
                    }}
                  >
                    <span>
                      <strong>{t.id}</strong> {t.common_name_fr}
                    </span>
                    <span className="muted mono">{t.object_type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {pinnedTargetIds.length > 0 ? (
            <>
              <span className="muted">Épinglées :</span>
              {pinnedTargetIds.map((pid) => (
                <span key={pid} className="badge badge-accent">
                  ★ {pid}
                  <button
                    type="button"
                    onClick={() => onTogglePin(pid)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: "pointer",
                      padding: 0,
                      fontWeight: 700,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <button type="button" className="btn btn-sm" onClick={onClearPins}>
                Tout effacer
              </button>
            </>
          ) : (
            <span className="muted">
              Optionnel : épingle 1 à {targetCount} cible(s) pour forcer leur présence dans le
              planning.
            </span>
          )}

          {excludedTargetIds.length > 0 && (
            <>
              <span className="muted" style={{ marginLeft: "0.4rem" }}>
                Exclues :
              </span>
              {excludedTargetIds.map((eid) => (
                <span key={eid} className="badge badge-warning">
                  ✕ {eid}
                  <button
                    type="button"
                    title={`Réintégrer ${eid} dans les propositions`}
                    onClick={() =>
                      setExcludedTargetIds((prev) => prev.filter((id) => id !== eid))
                    }
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: "pointer",
                      padding: 0,
                      fontWeight: 700,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setExcludedTargetIds([])}
              >
                Effacer exclusions
              </button>
            </>
          )}
        </div>
      </CollapsibleSection>

      {error && <div className="alert alert-error">{error}</div>}
      {saveMsg && <div className="badge badge-success" style={{ padding: "0.5rem 0.8rem" }}>{saveMsg}</div>}
      {planResp?.warnings_fr.map((w, i) => (
        <div key={i} className="alert">
          {w}
        </div>
      ))}

      {(() => {
        const plannedIds = new Set(displayedPlan?.slots.map((s) => s.target.id) ?? []);
        const urgentEnding = seasonAlerts.filter(
          (a) =>
            a.status === "in_progress" &&
            a.urgency === "ending_this_month" &&
            !pinnedTargetIds.includes(a.target_id) &&
            !plannedIds.has(a.target_id),
        );
        if (urgentEnding.length === 0) return null;
        return (
          <div className="alert row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
            <span>
              <strong>Fin de saison (Journal) :</strong>{" "}
              {urgentEnding
                .map(
                  (a) =>
                    `${a.target_id}${a.common_name_fr ? ` (${a.common_name_fr})` : ""}${
                      a.remaining_hours > 0 ? ` · reste ${a.remaining_hours.toFixed(1)} h` : ""
                    }`,
                )
                .join(", ")}{" "}
              — dernier mois favorable.
            </span>
            <div className="row" style={{ gap: "0.3rem" }}>
              {urgentEnding.slice(0, 3).map((a) => (
                <button
                  key={a.target_id}
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => handleTogglePinSafe(a.target_id)}
                >
                  ★ Épingler {a.target_id}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Bandeau synthèse nuit, Lune et météo Open-Meteo */}
      {planResp && activeSite && (
        <div className="grid-4">
          <div className="stat-box">
            <div className="stat-label">Nuit utile ({planResp.night_bounds.effective_twilight_mode})</div>
            <div className="stat-value mono">
              {formatLocalTime(planResp.night_bounds.night_start_utc, activeSite.timezone)} →{" "}
              {formatLocalTime(planResp.night_bounds.night_end_utc, activeSite.timezone)}
            </div>
            <div className="muted mono">
              Durée : {formatDuration(planResp.night_bounds.duration_minutes)} ({activeSite.timezone})
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-label">Lune</div>
            <div className="stat-value">
              {planResp.moon.phase_name_fr} ({planResp.moon.illumination_pct.toFixed(0)} %)
            </div>
            <div className="muted mono">
              Lever {formatLocalTime(planResp.moon.rise_utc, activeSite.timezone)} · Coucher{" "}
              {formatLocalTime(planResp.moon.set_utc, activeSite.timezone)}
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-label">Champ du rig actif</div>
            <div className="stat-value mono">
              {planResp.optics.fov_width_deg.toFixed(2)}° ×{" "}
              {planResp.optics.fov_height_deg.toFixed(2)}°
            </div>
            <div className="muted mono">
              {planResp.optics.effective_focal_length_mm.toFixed(0)} mm (f/
              {planResp.optics.f_ratio.toFixed(1)}) · {planResp.optics.pixel_scale_arcsec.toFixed(2)}"/px
            </div>
          </div>

          <div className="stat-box">
            <div className="stat-label">Météo nocturne (Open-Meteo)</div>
            {weather?.available ? (
              (() => {
                const rigMaxWind = activeRigEntry?.rig.max_wind_kmh ?? null;
                const windCheck = checkRigWindLimit(
                  weather.max_wind_kmh,
                  weather.max_gusts_kmh,
                  rigMaxWind,
                );
                const fineScale = planResp.optics.pixel_scale_arcsec < 1.5;
                return (
                  <>
                    <div className="stat-value" style={{ fontSize: "0.95rem" }}>
                      {weather.rating_fr}
                    </div>
                    <div className="row" style={{ marginTop: "0.2rem", flexWrap: "wrap", gap: "0.3rem" }}>
                      <span className="muted mono">
                        Nuages moy. {weather.mean_cloud_cover_pct?.toFixed(0)} % · Vent max{" "}
                        {weather.max_wind_kmh?.toFixed(0) ?? "—"} km/h
                        {weather.max_gusts_kmh != null
                          ? ` (raf. ${weather.max_gusts_kmh.toFixed(0)})`
                          : ""}
                      </span>
                      {windCheck.exceeded && rigMaxWind != null && windCheck.peakKmh !== null && (
                        <span
                          className="badge badge-danger"
                          title={`Limite configurée sur ${activeRigEntry?.rig.name ?? "ce rig"} : ${Math.round(rigMaxWind)} km/h`}
                        >
                          Vent &gt; rig ({Math.round(windCheck.peakKmh)}/{Math.round(rigMaxWind)})
                        </span>
                      )}
                      {weather.dew_risk_any && (
                        <span className="badge badge-warning">Risque buée</span>
                      )}
                      {weather.focus_drift_risk && weather.temp_delta_c != null && (
                        <span
                          className="badge badge-warning"
                          title={`Variation thermique nocturne de ${weather.temp_delta_c.toFixed(1)} °C : prévoir une retouche de mise au point`}
                        >
                          ΔT {weather.temp_delta_c.toFixed(1)} °C · MAP
                        </span>
                      )}
                      {weather.seeing_hint_fr && weather.mean_jet_stream_kmh != null && (
                        <span
                          className={`badge ${seeingBadgeClass(weather.mean_jet_stream_kmh)}`}
                          title={`Jet-stream 250–300 hPa : moy. ${weather.mean_jet_stream_kmh.toFixed(0)} km/h${
                            fineScale && weather.mean_jet_stream_kmh > 125
                              ? " — échantillonnage fin (< 1,5\"/px), seeing exigeant"
                              : ""
                          }`}
                        >
                          Jet {Math.round(weather.mean_jet_stream_kmh)} km/h
                          {fineScale && weather.mean_jet_stream_kmh > 125 ? " · longue focale" : ""}
                        </span>
                      )}
                      {weather.transparency_hint_fr && (
                        <span
                          className={`badge ${transparencyBadgeClass(weather.mean_aod, weather.max_dust_ug_m3)}`}
                        >
                          {weather.mean_aod != null
                            ? `AOD ${weather.mean_aod.toFixed(2)}`
                            : weather.transparency_hint_fr}
                        </span>
                      )}
                      <ModelAgreement weather={weather} badgeOnly />
                    </div>
                  </>
                );
              })()
            ) : (
              <div className="muted" style={{ marginTop: "0.25rem" }}>
                {weather?.message_fr ?? "Prévisions non chargées."}
              </div>
            )}
          </div>
        </div>
      )}

      {activeSite && (
        <CollapsibleSection
          title="Météo & conditions nocturnes"
          storageKey="planner-weather-group"
          defaultOpen={false}
          summary={
            <>
              {weather?.available ? (
                <span className="mono">
                  {weather.rating_fr} ({weather.mean_cloud_cover_pct?.toFixed(0)} % nuages)
                </span>
              ) : (
                <span>Météo indisponible</span>
              )}
              {weather?.available && <ModelAgreement weather={weather} badgeOnly />}
              {clearWindow && (
                <span className="badge badge-success mono">
                  Fenêtre {formatLocalTime(clearWindow.start, activeSite.timezone)} →{" "}
                  {formatLocalTime(clearWindow.end, activeSite.timezone)}
                </span>
              )}
              {planResp && (
                <span className="mono">
                  · Lune {planResp.night_summary.illumination_pct.toFixed(0)} % (
                  {formatDuration(planResp.night_summary.moon_free_dark_minutes)} sans Lune)
                </span>
              )}
            </>
          }
        >
          <CollapsibleSection
            title="Les 7 prochaines nuits"
            storageKey="planner-week-ahead"
            defaultOpen={true}
            nested={true}
            summary={<span>Cliquer sur une nuit change la date du programme</span>}
          >
            <WeekAheadList
              siteId={activeSite.id}
              twilightMode={twilightMode}
              selectedDate={nightDate}
              onSelectDate={onChangeDate}
              embedded={true}
              rigMaxWindKmh={activeRigEntry?.rig.max_wind_kmh ?? null}
            />
          </CollapsibleSection>

          {planResp && (
            <NightSummaryBanner
              summary={planResp.night_summary}
              timeZone={activeSite.timezone}
              mixedStrategyActive={mixedMoonStrategy}
              onActivateMixedStrategy={() => {
                if (targetCount < 2) handleTargetCountClick(2);
                setMixedMoonStrategy(true);
              }}
            />
          )}

          {weather?.available && weather.hours.length > 0 && (
            <CollapsibleSection
              title="Prévision heure par heure"
              storageKey="planner-weather-grid"
              defaultOpen={true}
              nested={true}
              summary={
                clearWindow ? (
                  <span className="badge badge-success mono">
                    {formatLocalTime(clearWindow.start, activeSite.timezone)} →{" "}
                    {formatLocalTime(clearWindow.end, activeSite.timezone)}
                  </span>
                ) : (
                  <span>Aucune fenêtre dégagée ≥ 1 h</span>
                )
              }
            >
              <WeatherGrid
                weather={weather}
                timeZone={activeSite.timezone}
                embedded={true}
                aside={<ModelAgreement weather={weather} />}
                rigName={activeRigEntry?.rig.name}
                rigMaxWindKmh={activeRigEntry?.rig.max_wind_kmh ?? null}
                includeAerosols={includeAerosols}
                onToggleAerosols={handleToggleAerosols}
              />
            </CollapsibleSection>
          )}
        </CollapsibleSection>
      )}

      {/* Résultat du plan : sélecteur d'alternatives + timeline + courbe d'altitude + exports */}
      {planResp && displayedPlan && activeSite && (
        <CollapsibleSection
          title="Programme de la nuit"
          storageKey="planner-program"
          defaultOpen={true}
          summary={
            <span className="badge badge-accent mono">
              {planUsedWindow ? "Couverture de la fenêtre dégagée" : "Couverture"} :{" "}
              {displayedPlan.coverage_pct.toFixed(0)} %
            </span>
          }
          actions={
            <>
              <button type="button" className="btn btn-sm" onClick={() => void handleSaveSession()}>
                Sauvegarder
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void handleExport("pdf")}
              >
                Export PDF
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void handleExport("json")}>
                JSON
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void handleExport("csv")}>
                CSV
              </button>
            </>
          }
        >
          {opened && (
            <div className="alert alert-session row" style={{ justifyContent: "space-between" }}>
              <span>
                <strong>Session : {opened.session.name}</strong> — programme sauvegardé, affiché
                tel quel.
              </span>
              <span className="row">
                <button type="button" className="btn btn-sm" onClick={() => recalcSession(opened.session)}>
                  Recalculer avec ces cibles
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setOpened(null)}>
                  Fermer
                </button>
              </span>
            </div>
          )}
          {!opened && (
          <div className="row">
            <div className="segmented">
              {planResp.plans.map((p, idx) => (
                <button
                  key={p.rank}
                  type="button"
                  className={!customPlan && activePlanIdx === idx ? "active" : ""}
                  onClick={() => {
                    setCustomPlan(null);
                    setActivePlanIdx(idx);
                  }}
                >
                  {idx === 0 ? "Plan optimal" : `Alternative ${idx + 1}`} ({p.total_score.toFixed(0)})
                </button>
              ))}
              {customPlan && (
                <button type="button" className="active">
                  Ajusté ({customPlan.total_score.toFixed(0)})
                </button>
              )}
            </div>
          </div>
          )}

          {displayedPlan.warnings_fr.map((w, i) => (
            <div key={i} className="alert">
              {w}
            </div>
          ))}

          {liveStatus && (
            <div className="live-banner" role="status">
              {liveStatus.phase === "live" ? (
                <>
                  <span className="row" style={{ gap: "0.45rem" }}>
                    <span className="live-dot" aria-hidden="true" />
                    <strong>En direct</strong>
                    <span>{liveStatus.statusFr}</span>
                  </span>
                  {liveStatus.nextEventFr && (
                    <span className="muted mono">Prochain : {liveStatus.nextEventFr}</span>
                  )}
                </>
              ) : (
                <span className="muted mono">{liveStatus.headlineFr}</span>
              )}
            </div>
          )}

          <NightTimeline
            nightBounds={planResp.night_bounds}
            timezone={activeSite.timezone}
            slots={displayedPlan.slots}
            highlight={clearWindow}
            nowMs={nowMs}
            onUpdateSlots={opened ? undefined : handleUpdateSlots}
          />

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <div className="segmented" role="group" aria-label="Vue des trajectoires">
              {(
                [
                  ["altitude", "Courbe d'altitude"],
                  ["allsky", "Ciel entier 360°"],
                  ["both", "Les deux"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={chartView === mode ? "active" : ""}
                  onClick={() => {
                    setChartView(mode);
                    try {
                      window.localStorage.setItem(CHART_VIEW_KEY, mode);
                    } catch {
                      // ignore
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {(chartView === "altitude" || chartView === "both") && (
            <AltitudeChart
              site={activeSite}
              nightBounds={planResp.night_bounds}
              moon={planResp.moon}
              slots={displayedPlan.slots}
              curves={chartCurves}
              isSmartTelescope={isSmartTelescope}
              nowMs={nowMs}
              weatherHours={weather?.available ? weather.hours : undefined}
              height={270}
            />
          )}

          {(chartView === "allsky" || chartView === "both") && (
            <AllSkyChart
              site={activeSite}
              nightBounds={planResp.night_bounds}
              moon={planResp.moon}
              slots={displayedPlan.slots}
              curves={chartCurves}
              isSmartTelescope={isSmartTelescope}
              nowMs={nowMs}
            />
          )}
        </CollapsibleSection>
      )}

      {/* Cartes détaillées des objets planifiés */}
      {displayedPlan && activeSite && (
        <CollapsibleSection
          title={`Détails des cibles planifiées (${displayedPlan.slots.length})`}
          storageKey="planner-slots"
          defaultOpen={true}
          summary={
            <span className="mono">
              {displayedPlan.slots.map((sl) => sl.target.id).join(" · ")}
            </span>
          }
        >
          <div className={displayedPlan.slots.length === 1 ? "col" : "grid-2"}>
          {displayedPlan.slots.map((slot, idx) => (
            <div key={`${slot.target.id}-${idx}`} className="card col">
              <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                <div className="card-header" style={{ marginBottom: 0, flex: 1, minWidth: 0 }}>
                  <div>
                    <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                      <span className="badge badge-accent mono">#{idx + 1}</span>
                      <strong style={{ fontSize: "1.1rem" }}>
                        {slot.target.id}
                        {slot.target.common_name_fr ? ` — ${slot.target.common_name_fr}` : ""}
                      </strong>
                    </div>
                    <div className="row" style={{ marginTop: "0.3rem" }}>
                      <span className="badge">{OBJECT_TYPE_LABELS[slot.target.object_type]}</span>
                      <span className="badge mono">
                        {formatLocalTime(slot.start_utc, activeSite.timezone)} →{" "}
                        {formatLocalTime(slot.end_utc, activeSite.timezone)} (
                        {formatDuration(slot.duration_minutes)})
                      </span>
                      <span className="badge badge-success mono">
                        Score {slot.score.total.toFixed(0)}/100
                      </span>
                    </div>
                  </div>
                  <div className="row" style={{ gap: "0.35rem" }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setHdTarget(slot.target)}
                      title="Ouvrir une photo haute résolution libre de droits ou un relevé du ciel HD"
                    >
                      Photo HD
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setPreviewSlot(slot)}
                    >
                      Cadrage / Mosaïque
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${pinnedTargetIds.includes(slot.target.id) ? "btn-primary" : ""}`}
                      onClick={() => handleTogglePinSafe(slot.target.id)}
                      title={
                        pinnedTargetIds.includes(slot.target.id)
                          ? "Retirer des cibles épinglées"
                          : "Épingler cette cible pour la garder dans le plan"
                      }
                    >
                      {pinnedTargetIds.includes(slot.target.id) ? "★ Épinglée" : "☆ Épingler"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={
                        Boolean(slot.project_status) || addedJournalIds.includes(slot.target.id)
                      }
                      onClick={() => void handleAddJournalSlot(slot)}
                      title="Ajouter cette cible au journal d'observations"
                    >
                      {slot.project_status || addedJournalIds.includes(slot.target.id)
                        ? "✓ Journal"
                        : "+ Journal"}
                    </button>
                    {onLogSession && activeSite && activeRigEntry && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onLogSession([
                            draftFromSlot(slot, nightDate, activeSite.id, activeRigEntry.rig.id),
                          ])
                        }
                        title="Ouvrir le journal pré-rempli pour consigner les poses de cette cible"
                      >
                        Logger
                      </button>
                    )}
                    {!opened && displayedPlan.slots.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={replacingTargetId !== null}
                        onClick={() => void handleReplaceSlot(idx)}
                        title="Remplacer uniquement cette cible en conservant les autres cibles du plan"
                      >
                        {replacingTargetId === slot.target.id ? "⏳" : "↻ Remplacer"}
                      </button>
                    )}
                    {!opened && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleExcludeTarget(slot.target.id)}
                        title="Exclure cette cible pour cette soirée et recalculer"
                      >
                        ✕ Exclure
                      </button>
                    )}
                  </div>
                </div>
                <TargetThumbnail
                  targetId={slot.target.id}
                  size={96}
                  onOpen={() => setHdTarget(slot.target)}
                />
              </div>

              <p style={{ margin: 0, fontSize: "0.9rem" }}>{slot.target.description_fr}</p>

              <div className="grid-2" style={{ gap: "0.65rem" }}>
                <div className="stat-box">
                  <div className="stat-label">
                    {isSmartTelescope ? "Position & Culmination" : "Position & Méridien"}
                  </div>
                  <div className="mono" style={{ fontSize: "0.82rem", marginTop: "0.2rem" }}>
                    {slot.framing.center_ra_deg != null && slot.framing.center_dec_deg != null ? (
                      <span title="Centre de cadrage décentré (J2000)">
                        Centre AD {formatRaHms(slot.framing.center_ra_deg)} · Déc{" "}
                        {formatDecDms(slot.framing.center_dec_deg)}
                      </span>
                    ) : (
                      <>
                        AD {formatRaHms(slot.target.ra_deg)} · Déc {formatDecDms(slot.target.dec_deg)}
                      </>
                    )}
                  </div>
                  <div className="muted mono">
                    Alt max {slot.max_altitude_deg.toFixed(0)}° (moy {slot.mean_altitude_deg.toFixed(0)}°) ·{" "}
                    {isSmartTelescope ? "Culmination" : "Méridien"}{" "}
                    {formatLocalTime(slot.transit_utc, activeSite.timezone)}
                    {slot.meridian_flip_in_slot ? " (Flip)" : ""}
                  </div>
                  {slotAzimuthSummary(slot) && (
                    <div className="muted mono">{slotAzimuthSummary(slot)}</div>
                  )}
                </div>

                <div className="stat-box">
                  <div className="stat-label">Cadrage & Mosaïque</div>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem", marginTop: "0.2rem" }}>
                    {FRAMING_STATUS_LABELS[slot.framing.status]}
                  </div>
                  <div className="muted mono">
                    Grille {slot.framing.rows}×{slot.framing.cols} (angle ASIAIR {asiairAngleDeg(slot.framing.camera_pa_deg).toFixed(0)}°)
                    {slot.framing.total_panels > 1 && slot.framing.minutes_per_panel
                      ? ` · ~${Math.round(slot.framing.minutes_per_panel)} min/pan.`
                      : ""}
                  </div>
                </div>
              </div>

              {slot.exposure && (
                <div className="stat-box">
                  <div className="stat-label">Temps de pose conseillé (total, estimation)</div>
                  <div style={{ marginTop: "0.2rem" }}>
                    <strong className="mono">
                      {formatExposureHours(slot.exposure.total_hours)}
                    </strong>
                    {slot.logged_hours > 0 && slot.exposure.remaining_hours > 0
                      ? ` · reste ${formatExposureHours(slot.exposure.remaining_hours)}`
                      : ""}{" "}
                    · {slotExposureShare(slot)}
                    {moonlessHint(slot.exposure) ? ` · ${moonlessHint(slot.exposure)}` : ""}
                  </div>
                  <div className="muted">{slot.exposure.rationale_fr}</div>
                </div>
              )}

              <div className="stat-box">
                <div className="stat-label">Filtres conseillés</div>
                <div className="row" style={{ marginTop: "0.25rem" }}>
                  <strong>{slot.filters.strategy_name}</strong>
                  {slot.filters.matched_owned_filters.map((f) => (
                    <span key={f} className="badge badge-success mono">
                      ✓ {f}
                    </span>
                  ))}
                </div>
                <div className="muted" style={{ marginTop: "0.2rem" }}>
                  {slot.filters.rationale_fr}
                </div>
                {slot.filters.filter_shares && slot.filters.filter_shares.length > 0 && (
                  <div className="row" style={{ marginTop: "0.35rem", flexWrap: "wrap", gap: "0.3rem" }}>
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      Répartition conseillée :
                    </span>
                    {slot.filters.filter_shares.map((sh) => (
                      <span
                        key={sh.filter_code}
                        className="badge mono"
                        title={
                          sh.logged_minutes && sh.logged_minutes > 0
                            ? `${formatDuration(sh.logged_minutes)} déjà consignées au journal`
                            : undefined
                        }
                      >
                        {sh.filter_code} {sh.pct} %
                        {sh.minutes != null ? ` (~${formatDuration(sh.minutes)})` : ""}
                        {sh.logged_minutes && sh.logged_minutes > 0
                          ? ` · ${formatDuration(sh.logged_minutes)} faits`
                          : ""}
                      </span>
                    ))}
                  </div>
                )}
                {slot.filters.split_hint_fr && (
                  <div className="muted" style={{ marginTop: "0.2rem", fontSize: "0.82rem" }}>
                    {slot.filters.split_hint_fr}
                  </div>
                )}
                {slot.filters.missing_filter_hint && (
                  <div className="muted" style={{ marginTop: "0.15rem" }}>
                    {slot.filters.missing_filter_hint}
                  </div>
                )}
              </div>

              {/* Détail transparent du score */}
              <div className="row muted mono" style={{ fontSize: "0.76rem" }}>
                <span>Visibilité {slot.score.visibility.toFixed(0)}</span>
                <span>· Cadrage {slot.score.framing.toFixed(0)}</span>
                <span>· Lune/Bortle {slot.score.conditions.toFixed(0)}</span>
                <span>· Intérêt {slot.score.interest.toFixed(0)}</span>
                {slot.min_moon_separation_deg !== null && (
                  <span>· Lune à {slot.min_moon_separation_deg.toFixed(0)}°</span>
                )}
              </div>

              {slot.warnings_fr.map((w, wi) => (
                <div key={wi} className="alert">
                  {w}
                </div>
              ))}
            </div>
          ))}
          </div>
        </CollapsibleSection>
      )}

      {/* Sessions sauvegardées */}
      {sessions.length > 0 && (
        <CollapsibleSection
          title={`Sessions sauvegardées (${sessions.length})`}
          storageKey="planner-sessions"
          defaultOpen={false}
          summary={<span>Historique local</span>}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Date</th>
                <th>Cibles</th>
                <th>Couverture</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className="mono">{s.night_date}</td>
                  <td className="mono">{s.plan.slots.map((sl) => sl.target.id).join(", ")}</td>
                  <td className="mono">{s.plan.coverage_pct.toFixed(0)} %</td>
                  <td className="row" style={{ flexWrap: "nowrap" }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={missingSessionContext(s, sites, rigs) !== null}
                      title={REOPEN_TITLE[missingSessionContext(s, sites, rigs) ?? "ok"]}
                      onClick={() => reopenSession(s)}
                    >
                      Rouvrir
                    </button>
                    {onLogSession && s.plan.slots.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Consigner les poses de cette session dans le journal"
                        onClick={() =>
                          onLogSession(
                            s.plan.slots.map((sl) =>
                              draftFromSlot(sl, s.night_date, s.site_id, s.rig_id),
                            ),
                          )
                        }
                      >
                        Consigner
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleDeleteSession(s)}
                    >
                      Supprimer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CollapsibleSection>
      )}

      {/* Modal aperçu cadrage / mosaïque */}
      {previewSlot && planResp && (
        <div className="modal-backdrop" onClick={closePreview}>
          <div className="modal-box col" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">
                Cadrage & Mosaïque — {previewSlot.target.id}{" "}
                {previewSlot.target.common_name_fr ? `(${previewSlot.target.common_name_fr})` : ""}
                {activeRigEntry ? ` · ${activeRigEntry.rig.name}` : ""}
              </h3>
              <button type="button" className="btn btn-sm" onClick={closePreview}>
                Fermer
              </button>
            </div>
            <MosaicPreview
              target={previewSlot.target}
              rigId={activeRigId}
              optics={planResp.optics}
              initialFraming={previewSlot.framing}
              allowCameraRotation={activeRigEntry?.rig.allow_camera_rotation ?? true}
              slotMinutes={previewSlot.duration_minutes}
              onOrientationChange={(pa) => {
                paOverrideRef.current = { targetId: previewSlot.target.id, pa };
              }}
              onCenterChange={(center) => {
                centerOverrideRef.current = { targetId: previewSlot.target.id, center };
              }}
            />
          </div>
        </div>
      )}

      {hdTarget && <TargetImageModal target={hdTarget} onClose={() => setHdTarget(null)} />}
    </div>
  );
}

/**
 * Accord entre modèles météo : en `badgeOnly`, badge court (encadré et résumé) ; sinon badge
 * complet et couverture moyenne de chaque modèle, une ligne par modèle (à droite de la grille).
 */
function ModelAgreement({ weather, badgeOnly = false }: { weather: WeatherForecast; badgeOnly?: boolean }) {
  if (!weather.agreement_fr || weather.models_spread_pct === null) return null;
  const spread = weather.models_spread_pct;
  const { level: tone, label: shortLabel } = modelAgreementLevel(spread);
  const level = `badge-${tone}`;
  const badge = (
    <span
      className={`badge ${level}`}
      style={{ alignSelf: "flex-start", whiteSpace: "nowrap" }}
      title="Couverture nuageuse moyenne de la nuit selon plusieurs modèles météo. Un fort écart signale une prévision peu fiable (souvent des nuages bas en hiver) : vérifiez le ciel avant de sortir le matériel."
    >
      {badgeOnly ? shortLabel : weather.agreement_fr}
    </span>
  );
  if (badgeOnly) return badge;
  return (
    <div className="col" style={{ gap: "0.3rem" }}>
      {badge}
      <div className="muted" style={{ fontSize: "0.76rem" }}>
        Couverture moyenne de la nuit, par modèle :
      </div>
      {weather.models.map((m) => (
        <div key={m.model_id} className="mono" style={{ fontSize: "0.8rem" }}>
          {m.label_fr} : {m.mean_cloud_cover_pct.toFixed(0)} %
        </div>
      ))}
    </div>
  );
}
