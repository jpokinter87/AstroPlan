import "@shared/styles/theme.css";
import "./mobile.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { api } from "@shared/api/client";
import { setTransport } from "@shared/api/transport";
import { installGlobalErrorHandlers } from "@shared/utils/logger";
import { NightRedFilter } from "@shared/components/NightRedFilter";
import type { NightPlan, RigWithOptics, SavedSession, Site, Target, TargetNightDetail } from "@shared/types/astro";
import { todayIsoDate } from "@shared/utils/format";
import { sessionTargetIds } from "@shared/utils/sessions";
import {
  loadStoredThemeChoice,
  resolveThemeChoice,
  storeThemeChoice,
  type ThemeChoice,
} from "@shared/utils/theme";
import { startEngine } from "./engine/engine";
import { SettingsPage } from "./pages/SettingsPage";
import { TargetsPage } from "./pages/TargetsPage";
import { FiltersSheet } from "./pages/targets/FiltersSheet";
import { DEFAULT_TARGET_FILTERS, type TargetFilters } from "./pages/targets/filters";
import { FramingViewer } from "./pages/targets/FramingViewer";
import { PhotoViewer } from "./pages/targets/PhotoViewer";
import { TargetScreen } from "./pages/targets/TargetScreen";
import { TonightPage } from "./pages/TonightPage";
import { OptionsSheet } from "./pages/tonight/OptionsSheet";
import { SessionsSheet } from "./pages/tonight/SessionsSheet";
import { useWeather } from "./pages/tonight/useWeather";
import { WeatherSheet } from "./pages/tonight/WeatherSheet";
import {
  DEFAULT_PLAN_OPTIONS,
  optionsForSession,
  withTargetCount,
  type PlanOptions,
  type TargetCount,
} from "./pages/tonight/plan";
import {
  decideBack,
  parentView,
  pickSelection,
  SETTINGS_HOME,
  type Selection,
  type SettingsView,
  type TabId,
} from "./shell/logic";
import { overlayBack } from "./shell/overlayBack";
import { DateSheet, RigSheet, SiteSheet } from "./shell/PickSheets";
import { ProblemBanner } from "./shell/ProblemBanner";
import { reportProblem } from "./shell/problems";
import { applySystemBars } from "./shell/systemBars";
import { TabBar } from "./shell/TabBar";
import { TopBar, type SheetId } from "./shell/TopBar";
import { checkForUpdate, type AvailableUpdate } from "./shell/update";
import { UpdateBanner } from "./shell/UpdateBanner";
import { Splash } from "./shell/Splash";
import { addStep, finishSteps, type BootStep } from "./shell/splash";

// Un seul moteur par ouverture de l'application, démarré avant le premier rendu.
const progress = new EventTarget();
const bootStart = performance.now();
const sinceBoot = () => performance.now() - bootStart;
const engine = startEngine((step) =>
  progress.dispatchEvent(new CustomEvent("step", { detail: { step, ms: sinceBoot() } })),
);
setTransport(engine.transport);
// Erreurs de l'interface consignées par le moteur (frontend.jsonl), comme sur PC.
installGlobalErrorHandlers();

const native = Capacitor.isNativePlatform();

type Boot =
  | { phase: "loading" }
  | { phase: "ready" }
  | { phase: "failed"; message: string };

export function App() {
  const [boot, setBoot] = useState<Boot>({ phase: "loading" });
  const [bootSteps, setBootSteps] = useState<BootStep[]>([]);
  const [splashShown, setSplashShown] = useState(true);
  const hideSplash = useCallback(() => setSplashShown(false), []);
  const [sites, setSites] = useState<Site[]>([]);
  const [rigs, setRigs] = useState<RigWithOptics[]>([]);
  const [selection, setSelection] = useState<Selection>({ siteId: "", rigId: "" });
  const [nightDate, setNightDate] = useState(todayIsoDate);
  const [tab, setTab] = useState<TabId>("tonight");
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [settingsView, setSettingsView] = useState<SettingsView>(SETTINGS_HOME);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(loadStoredThemeChoice);
  const [targetFilters, setTargetFilters] = useState<TargetFilters>(DEFAULT_TARGET_FILTERS);
  const [planOptions, setPlanOptions] = useState<PlanOptions>(DEFAULT_PLAN_OPTIONS);
  // Fiche d'une cible, ouverte depuis « Ce soir » ou « Cibles » (affichée dans cet onglet-là).
  const [openTargetId, setOpenTargetId] = useState<string | null>(null);
  const [targetTab, setTargetTab] = useState<TabId>("targets");
  const [photoTarget, setPhotoTarget] = useState<Target | null>(null);
  const [framingDetail, setFramingDetail] = useState<TargetNightDetail | null>(null);
  /** Un angle changé dans l'aperçu : la fiche et « Ce soir » sont recalculés à sa fermeture. */
  const orientationChanged = useRef(false);
  const [orientationNonce, setOrientationNonce] = useState(0);
  const closeFraming = () => {
    setFramingDetail(null);
    if (orientationChanged.current) setOrientationNonce((n) => n + 1);
    orientationChanged.current = false;
  };
  // Épinglées et exclues pour la nuit (en mémoire, comme sur le PC), reprises par « Ce soir ».
  const [pinnedTargetIds, setPinnedTargetIds] = useState<string[]>([]);
  const [excludedTargetIds, setExcludedTargetIds] = useState<string[]>([]);
  const [nextNewMoonDate, setNextNewMoonDate] = useState<string | null>(null);
  // Programme affiché dans « Ce soir », que la feuille « Sessions » peut sauvegarder.
  const [shownPlan, setShownPlan] = useState<NightPlan | null>(null);
  // Session rouverte : son plan figé s'affiche tant que le contexte d'ouverture est inchangé.
  const [opened, setOpened] = useState<{
    session: SavedSession;
    options: PlanOptions;
    pins: string[];
    exclusions: string[];
  } | null>(null);
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [updateLater, setUpdateLater] = useState(false);
  // Position dans la liste (ou le programme) de chaque onglet, rétablie au retour de la fiche.
  const contentRef = useRef<HTMLElement>(null);
  const listScroll = useRef<Partial<Record<TabId, number>>>({});

  /** `useDefaults` : revenir au site et au matériel par défaut (après un import de configuration). */
  const loadData = useCallback(async (useDefaults = false): Promise<void> => {
    try {
      const [s, r] = await Promise.all([api.listSites(), api.listRigs()]);
      setSites(s);
      setRigs(r);
      setSelection((cur) => pickSelection(s, r, useDefaults ? {} : cur));
    } catch (err) {
      reportProblem({
        message: `Sites et matériel non chargés : ${String(err)}`,
        retry: () => void loadData(useDefaults),
      });
    }
  }, []);

  useEffect(() => {
    const onStep = (e: Event) => {
      const { step, ms } = (e as CustomEvent<{ step: string; ms: number }>).detail;
      setBootSteps((s) => addStep(s, step, ms));
    };
    progress.addEventListener("step", onStep);
    engine.ready
      .then(() => {
        setBootSteps((s) => addStep(s, "Sites et matériel", sinceBoot()));
        return loadData();
      })
      .then(() => {
        setBootSteps((s) => finishSteps(s, sinceBoot()));
        setBoot({ phase: "ready" });
        // La version web est toujours à jour : l'APK n'est proposé que sur Android.
        if (native) void checkForUpdate(__APP_VERSION__).then(setUpdate);
        else void navigator.storage?.persist?.(); // limite l'effacement des données par iOS
      })
      .catch((err: unknown) => setBoot({ phase: "failed", message: String(err) }));
    return () => progress.removeEventListener("step", onStep);
  }, [loadData]);

  const activeSite = sites.find((s) => s.id === selection.siteId) ?? null;
  const weather = useWeather(selection.siteId, nightDate, planOptions.twilightMode);
  const activeRig = rigs.find((r) => r.rig.id === selection.rigId) ?? null;
  const isSmartTelescope = activeRig?.rig.category === "smart_telescope";
  const targetShown = openTargetId !== null && tab === targetTab && activeSite !== null;

  // Thème comme sur le PC : réévalué chaque minute (mode Auto) avec le site actif.
  useEffect(() => {
    storeThemeChoice(themeChoice);
    const apply = () => {
      const resolved = resolveThemeChoice(
        themeChoice,
        activeSite ? { lat: activeSite.latitude_deg, lon: activeSite.longitude_deg } : null,
      );
      if (document.documentElement.dataset.theme !== resolved) {
        document.documentElement.dataset.theme = resolved;
        applySystemBars(resolved);
      }
    };
    apply();
    const timer = setInterval(apply, 60_000);
    return () => clearInterval(timer);
  }, [themeChoice, activeSite]);

  // Bouton retour Android : lit l'état courant via une référence (écouteur posé une fois).
  const nav = useRef({ sheetOpen: false, tab, settingsView, targetOpen: false, photoOpen: false });
  nav.current = {
    sheetOpen: sheet !== null,
    tab,
    settingsView,
    targetOpen: targetShown,
    photoOpen: photoTarget !== null || framingDetail !== null,
  };
  useEffect(() => {
    if (!native) return;
    const handle = NativeApp.addListener("backButton", () => {
      const sightBack = overlayBack();
      const action = decideBack({ ...nav.current, sightOpen: sightBack !== null });
      if (action === "close-sight") sightBack?.();
      else if (action === "close-photo") {
        setPhotoTarget(null);
        closeFraming();
      }
      else if (action === "close-sheet") setSheet(null);
      else if (action === "close-target") setOpenTargetId(null);
      else if (action === "settings-up")
        setSettingsView(parentView(nav.current.settingsView) ?? SETTINGS_HOME);
      else if (action === "go-tonight") setTab("tonight");
      else void NativeApp.minimizeApp();
    });
    return () => void handle.then((h) => h.remove());
  }, []);

  useLayoutEffect(() => {
    if (!targetShown && tab === targetTab && contentRef.current)
      contentRef.current.scrollTop = listScroll.current[tab] ?? 0;
  }, [tab, targetTab, targetShown]);

  const openTarget = (targetId: string) => {
    listScroll.current[tab] = contentRef.current?.scrollTop ?? 0;
    setTargetTab(tab);
    setOpenTargetId(targetId);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  };

  // Toute action sur le site, le matériel, la date, les options, épingles ou exclusions ferme la session.
  useEffect(() => {
    if (!opened) return;
    const s = opened.session;
    if (
      selection.siteId !== s.site_id ||
      selection.rigId !== s.rig_id ||
      nightDate !== s.night_date ||
      planOptions !== opened.options ||
      pinnedTargetIds !== opened.pins ||
      excludedTargetIds !== opened.exclusions
    )
      setOpened(null);
  }, [opened, selection, nightDate, planOptions, pinnedTargetIds, excludedTargetIds]);

  /** Bascule sur le contexte de la session, dont le plan s'affiche figé. */
  const reopenSession = (session: SavedSession) => {
    const options = optionsForSession(planOptions, session);
    setSelection({ siteId: session.site_id, rigId: session.rig_id });
    setNightDate(session.night_date);
    setPlanOptions(options);
    setOpened({ session, options, pins: pinnedTargetIds, exclusions: excludedTargetIds });
    setSheet(null);
  };

  /** Repart du calcul normal avec les cibles de la session (épinglées à la place des autres). */
  const recalcSession = (session: SavedSession) => {
    const ids = sessionTargetIds(session);
    setPinnedTargetIds(ids);
    setExcludedTargetIds((ex) => ex.filter((id) => !ids.includes(id)));
    setPlanOptions((o) => withTargetCount(o, ids.length as TargetCount));
    setOpened(null);
  };

  const togglePin = (targetId: string) => {
    const removing = pinnedTargetIds.includes(targetId);
    if (!removing) {
      setExcludedTargetIds((ex) =>
        ex.includes(targetId) ? ex.filter((id) => id !== targetId) : ex,
      );
    }
    setPinnedTargetIds((ids) =>
      removing ? ids.filter((id) => id !== targetId) : [...ids, targetId],
    );
  };

  const excludeTarget = (targetId: string) => {
    setPinnedTargetIds((ids) => (ids.includes(targetId) ? ids.filter((id) => id !== targetId) : ids));
    setExcludedTargetIds((ex) => (ex.includes(targetId) ? ex : [...ex, targetId]));
  };

  const unexcludeTarget = (targetId: string) =>
    setExcludedTargetIds((ex) => ex.filter((id) => id !== targetId));

  const clearExclusions = () => setExcludedTargetIds([]);

  const manage = (view: SettingsView) => {
    setSheet(null);
    setSettingsView(view);
    setTab("settings");
  };

  // Même place dans l'arbre avant et après le démarrage : l'animation n'est pas relancée.
  const splash = splashShown && (
    <Splash
      steps={bootSteps}
      ready={boot.phase === "ready"}
      error={boot.phase === "failed" ? boot.message : null}
      onGone={hideSplash}
    />
  );

  if (boot.phase !== "ready") {
    return (
      <div className="m-shell">
        <NightRedFilter />
        {splash}
      </div>
    );
  }

  const siteName = activeSite?.name ?? "";
  const rigName = activeRig?.rig.name ?? "";

  return (
    <div className="m-shell">
      <NightRedFilter />
      {splash}
      <TopBar
        siteName={siteName}
        rigName={rigName}
        nightDate={nightDate}
        onOpen={setSheet}
        onNightChange={setNightDate}
      />
      {update && !updateLater && (
        <UpdateBanner update={update} onLater={() => setUpdateLater(true)} />
      )}
      <ProblemBanner />
      <main className="m-content" ref={contentRef}>
        {targetShown && openTargetId !== null && activeSite && (
          <TargetScreen
            targetId={openTargetId}
            site={activeSite}
            rigId={selection.rigId}
            nightDate={nightDate}
            twilightMode={planOptions.twilightMode}
            isSmartTelescope={isSmartTelescope}
            pinned={pinnedTargetIds.includes(openTargetId)}
            onTogglePin={() => togglePin(openTargetId)}
            onPhoto={setPhotoTarget}
            onFraming={setFramingDetail}
            refresh={orientationNonce}
            onBack={() => setOpenTargetId(null)}
          />
        )}
        {/* Programme et liste restent montés sous la fiche : pas de nouveau calcul au retour. */}
        {tab === "tonight" && (
          <div hidden={targetShown}>
            <TonightPage
              site={activeSite}
              rigId={selection.rigId}
              isSmartTelescope={isSmartTelescope}
              nightDate={nightDate}
              options={planOptions}
              onOptions={(patch) => setPlanOptions((o) => ({ ...o, ...patch }))}
              onMoreOptions={() => setSheet("options")}
              weather={weather}
              onOpenWeather={() => setSheet("weather")}
              onOpenSessions={() => setSheet("sessions")}
              onPlanShown={setShownPlan}
              session={opened?.session ?? null}
              onCloseSession={() => setOpened(null)}
              onRecalcSession={recalcSession}
              pinnedTargetIds={pinnedTargetIds}
              excludedTargetIds={excludedTargetIds}
              onTogglePin={togglePin}
              onExclude={excludeTarget}
              onUnexclude={unexcludeTarget}
              onClearExclusions={clearExclusions}
              onNextNewMoon={setNextNewMoonDate}
              onOpen={openTarget}
              refresh={orientationNonce}
            />
          </div>
        )}
        {tab === "targets" && (
          <div hidden={targetShown}>
            <TargetsPage
              site={activeSite}
              rigId={selection.rigId}
              nightDate={nightDate}
              twilightMode={planOptions.twilightMode}
              filters={targetFilters}
              onFilters={(patch) => setTargetFilters((f) => ({ ...f, ...patch }))}
              onMoreFilters={() => setSheet("filters")}
              onOpen={openTarget}
              pinnedTargetIds={pinnedTargetIds}
            />
          </div>
        )}
        {tab === "settings" && (
          <SettingsPage
            themeChoice={themeChoice}
            onThemeChange={setThemeChoice}
            view={settingsView}
            onView={setSettingsView}
            sites={sites}
            rigs={rigs}
            reload={loadData}
            update={update}
          />
        )}
      </main>
      <TabBar tab={tab} onChange={setTab} />
      {photoTarget && <PhotoViewer target={photoTarget} onClose={() => setPhotoTarget(null)} />}
      {framingDetail && (
        <FramingViewer
          target={framingDetail.target}
          framing={framingDetail.framing}
          optics={framingDetail.optics}
          rigId={selection.rigId}
          rigName={activeRig?.rig.name ?? ""}
          allowRotation={activeRig?.rig.allow_camera_rotation ?? true}
          slotMinutes={framingDetail.visibility.total_visible_minutes || null}
          onOrientationChange={() => (orientationChanged.current = true)}
          onClose={closeFraming}
        />
      )}
      {sheet === "site" && (
        <SiteSheet
          sites={sites}
          selected={selection.siteId}
          onPick={(siteId) => {
            setSelection((cur) => ({ ...cur, siteId }));
            setSheet(null);
          }}
          onManage={() => manage({ screen: "sites" })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "rig" && (
        <RigSheet
          rigs={rigs}
          selected={selection.rigId}
          onPick={(rigId) => {
            setSelection((cur) => ({ ...cur, rigId }));
            setSheet(null);
          }}
          onManage={() => manage({ screen: "rigs" })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "filters" && (
        <FiltersSheet
          filters={targetFilters}
          onFilters={(patch) => setTargetFilters((f) => ({ ...f, ...patch }))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "options" && (
        <OptionsSheet
          options={planOptions}
          onOptions={(patch) => setPlanOptions((o) => ({ ...o, ...patch }))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "weather" && (
        <WeatherSheet
          forecast={weather.forecast}
          week={weather.week}
          timeZone={activeSite?.timezone ?? "UTC"}
          nightDate={nightDate}
          onPickNight={(d) => {
            setNightDate(d);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "sessions" && (
        <SessionsSheet
          plan={shownPlan}
          siteId={selection.siteId}
          rigId={selection.rigId}
          nightDate={nightDate}
          twilightMode={planOptions.twilightMode}
          sites={sites}
          rigs={rigs}
          onReopen={reopenSession}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "date" && (
        <DateSheet
          nightDate={nightDate}
          nextNewMoonDate={nextNewMoonDate}
          onPick={(d) => {
            setNightDate(d);
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
