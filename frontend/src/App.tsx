import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/client";
import { CatalogPage } from "./pages/CatalogPage";
import { JournalPage } from "./pages/JournalPage";
import { PlannerPage } from "./pages/PlannerPage";
import { RigsPage } from "./pages/RigsPage";
import { SitesPage } from "./pages/SitesPage";
import { NightRedFilter } from "./components/NightRedFilter";
import type {
  JournalLogDraft,
  PresetsResponse,
  RigWithOptics,
  Site,
  TwilightMode,
  UpdateApplyResult,
  VersionInfo,
} from "./types/astro";
import { isFrontendAheadOfServer, isStaleFrontend, todayIsoDate } from "./utils/format";
import { logClientEvent } from "./utils/logger";
import {
  loadStoredThemeChoice,
  resolveThemeChoice,
  storeThemeChoice,
  type ThemeChoice,
} from "./utils/theme";

type TabId = "planner" | "catalog" | "sites" | "rigs" | "journal";

const VERSION_RECHECK_MS = 15 * 60 * 1000;

export function App() {
  const [tab, setTab] = useState<TabId>("planner");
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(loadStoredThemeChoice);

  const [sites, setSites] = useState<Site[]>([]);
  const [rigs, setRigs] = useState<RigWithOptics[]>([]);
  const [presets, setPresets] = useState<PresetsResponse | null>(null);
  const [activeSiteId, setActiveSiteId] = useState("");
  const [activeRigId, setActiveRigId] = useState("");
  const [nightDate, setNightDate] = useState(todayIsoDate());
  const [twilightMode, setTwilightMode] = useState<TwilightMode>("astronomical");
  const [pinnedTargetIds, setPinnedTargetIds] = useState<string[]>([]);
  const [pendingJournalDrafts, setPendingJournalDrafts] = useState<JournalLogDraft[] | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  // Version & mise à jour (style DriftApp)
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateApplyResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [checkingVersion, setCheckingVersion] = useState(false);
  const [versionNotice, setVersionNotice] = useState<string | null>(null);
  const lastVersionCheckRef = useRef(0);
  const [serverVersionChanged, setServerVersionChanged] = useState<string | null>(null);
  // Version du serveur connue ; non nulle dans `serverBehind` si le serveur n'a pas été redémarré
  // après une mise à jour (interface plus récente que l'API : pages masquées pour ne pas planter).
  const [serverChecked, setServerChecked] = useState(false);
  const [serverBehind, setServerBehind] = useState<string | null>(null);
  const [exportingLogs, setExportingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  // Horloge pied de page (style DriftApp)
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  );

  useEffect(() => {
    const id = setInterval(() => {
      setClock(
        new Date().toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const activeSite = sites.find((s) => s.id === activeSiteId) ?? sites[0] ?? null;

  // Application du thème (Auto / Nuit / Crép. / Jour) avec réévaluation chaque minute
  useEffect(() => {
    storeThemeChoice(themeChoice);
    const apply = () => {
      const resolved = resolveThemeChoice(
        themeChoice,
        activeSite ? { lat: activeSite.latitude_deg, lon: activeSite.longitude_deg } : null,
      );
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    const timer = setInterval(apply, 60_000);
    return () => clearInterval(timer);
  }, [themeChoice, activeSite]);

  const refreshSites = useCallback(async (selectDefault = false) => {
    const list = await api.listSites();
    setSites(list);
    setActiveSiteId((prev) => {
      if (selectDefault) {
        const def = list.find((s) => s.is_default) ?? list[0];
        return def?.id ?? "";
      }
      return prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? "");
    });
  }, []);

  const refreshRigs = useCallback(async (selectRigId?: string) => {
    const list = await api.listRigs();
    setRigs(list);
    setActiveRigId((prev) => {
      if (selectRigId && list.some((r) => r.rig.id === selectRigId)) {
        return selectRigId;
      }
      if (prev && list.some((r) => r.rig.id === prev)) {
        return prev;
      }
      const def = list.find((r) => r.rig.is_default) ?? list[0];
      return def?.rig.id ?? "";
    });
  }, []);

  useEffect(() => {
    Promise.all([
      refreshSites(),
      refreshRigs(),
      api.getPresets().then(setPresets),
      api
        .getVersion()
        .then((info) => {
          lastVersionCheckRef.current = Date.now();
          setVersionInfo(info);
        })
        .catch(() => null),
    ]).catch((err) => {
      setBootError(err instanceof Error ? err.message : "Impossible de joindre l'API AstroPlan.");
    });
  }, [refreshSites, refreshRigs]);

  // Revérifie la version (sans le cache serveur) quand l'onglet revient au premier plan,
  // au plus une fois toutes les 15 min : une release publiée pendant la session est proposée.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastVersionCheckRef.current < VERSION_RECHECK_MS) return;
      lastVersionCheckRef.current = Date.now();
      api.getVersion(true).then(setVersionInfo).catch(() => null);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Un onglet ouvert avant une mise à jour garde l'ancienne interface en mémoire : si le serveur
  // tourne désormais dans une autre version, on propose de recharger la page.
  useEffect(() => {
    const checkServerVersion = () => {
      if (document.visibilityState !== "visible") return;
      api
        .getHealth()
        .then((h) => {
          const behind = isFrontendAheadOfServer(__APP_VERSION__, h.version);
          setServerBehind(behind ? h.version : null);
          setServerVersionChanged(
            !behind && isStaleFrontend(__APP_VERSION__, h.version) ? h.version : null,
          );
        })
        .catch(() => null)
        .finally(() => setServerChecked(true));
    };
    checkServerVersion();
    document.addEventListener("visibilitychange", checkServerVersion);
    window.addEventListener("focus", checkServerVersion);
    return () => {
      document.removeEventListener("visibilitychange", checkServerVersion);
      window.removeEventListener("focus", checkServerVersion);
    };
  }, []);

  const togglePin = (targetId: string) => {
    setPinnedTargetIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  const handleOpenJournalLog = (drafts: JournalLogDraft[]) => {
    if (drafts.length === 0) return;
    setPendingJournalDrafts(drafts);
    setTab("journal");
  };

  const handlePinFromJournal = (targetId: string) => {
    setPinnedTargetIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
    setTab("planner");
  };

  const handleApplyUpdate = async () => {
    setUpdating(true);
    setUpdateError(null);
    setUpdateResult(null);
    try {
      const res = await api.applyUpdate();
      setUpdateResult(res);
      if (res.auto_restart) {
        // Lancé en service : AstroPlan redémarre seul ; on recharge dès que la nouvelle
        // version répond (au plus ~2 min, sinon on laisse le message affiché).
        for (let i = 0; i < 60; i += 1) {
          await new Promise((r) => setTimeout(r, 2000));
          const h = await api.getHealth().catch(() => null);
          if (h?.version === res.new_version) {
            window.location.reload();
            return;
          }
        }
        return;
      }
      setVersionInfo(await api.getVersion(true));
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : "Échec de la mise à jour.");
    } finally {
      setUpdating(false);
    }
  };

  useEffect(() => {
    logClientEvent("ui_context", `Onglet ${tab}`, {
      tab,
      siteId: activeSiteId,
      rigId: activeRigId,
      nightDate,
      twilightMode,
      themeChoice,
    });
  }, [tab, activeSiteId, activeRigId, nightDate, twilightMode, themeChoice]);

  const handleDownloadLogs = async () => {
    setExportingLogs(true);
    setLogsError(null);
    try {
      await api.downloadLogsZip();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Échec de l'export logs.zip.";
      setLogsError(`Impossible de télécharger logs.zip : ${msg}`);
      logClientEvent("logs_export_error", msg, {}, "error");
    } finally {
      setExportingLogs(false);
    }
  };

  const majReady = Boolean(versionInfo?.update_available);
  const majTooltip = versionInfo
    ? majReady
      ? versionInfo.message_fr
      : `${versionInfo.message_fr} Cliquer pour vérifier maintenant.`
    : "Vérification de version en cours...";

  // Sans mise à jour connue, le clic force une vérification immédiate (contourne le cache serveur)
  const handleMajClick = async () => {
    setUpdateResult(null);
    setUpdateError(null);
    setVersionNotice(null);
    if (majReady) {
      setUpdateModalOpen(true);
      return;
    }
    setCheckingVersion(true);
    try {
      const info = await api.getVersion(true);
      lastVersionCheckRef.current = Date.now();
      setVersionInfo(info);
      if (info.update_available) setUpdateModalOpen(true);
      else setVersionNotice(info.message_fr);
    } catch (err) {
      setVersionNotice(
        err instanceof Error ? err.message : "Vérification de la version impossible.",
      );
    } finally {
      setCheckingVersion(false);
    }
  };

  return (
    <div className="app-shell">
      <NightRedFilter />

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <img
              src="/img/astroplan-icon.png"
              alt=""
              className="brand-icon"
              width={32}
              height={32}
            />
            <span className="brand-title">AstroPlan</span>
            <span className="brand-sub">Observatoire</span>
          </div>

          <nav className="nav-tabs" aria-label="Navigation principale">
            {(
              [
                ["planner", "Planifier"],
                ["catalog", "Catalogue"],
                ["sites", "Sites & Horizons"],
                ["rigs", "Matériel"],
                ["journal", "Journal"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`nav-tab ${tab === id ? "active" : ""}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="row" style={{ gap: "0.5rem" }}>
            <div className="theme-switch" role="group" aria-label="Thème d'affichage">
              {(
                [
                  ["auto", "Auto", "Automatique selon la hauteur du Soleil"],
                  ["night", "Nuit", "Mode nuit rouge pur"],
                  ["dusk", "Crép.", "Crépuscule (bois sombre ambré)"],
                  ["day", "Jour", "Carnet d'observation clair"],
                ] as const
              ).map(([choice, label, title]) => (
                <button
                  key={choice}
                  type="button"
                  title={title}
                  aria-pressed={themeChoice === choice}
                  onClick={() => setThemeChoice(choice)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="maj-btn"
              disabled={exportingLogs}
              title="Télécharger l'archive de diagnostic logs.zip (activité, erreurs, configuration)"
              onClick={() => void handleDownloadLogs()}
            >
              {exportingLogs ? "⏳ Logs" : "↓ Logs"}
            </button>

            <button
              type="button"
              className={`maj-btn ${majReady ? "update-ready" : ""}`}
              disabled={checkingVersion}
              title={majTooltip}
              onClick={() => void handleMajClick()}
            >
              {checkingVersion
                ? "⏳ MAJ"
                : `↻ ${majReady && versionInfo?.latest_version ? `MAJ v${versionInfo.latest_version}` : "MAJ"}`}
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {bootError && <div className="alert alert-error">{bootError}</div>}
        {serverVersionChanged && (
          <div className="alert row" style={{ justifyContent: "space-between" }}>
            <span>
              AstroPlan v{serverVersionChanged} est installé, mais cette page affiche encore
              l'interface v{__APP_VERSION__}.
            </span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => window.location.reload()}
            >
              Recharger la page
            </button>
          </div>
        )}
        {versionNotice && (
          <div className="alert row" style={{ justifyContent: "space-between" }}>
            <span>{versionNotice}</span>
            <button type="button" className="btn btn-sm" onClick={() => setVersionNotice(null)}>
              Fermer
            </button>
          </div>
        )}
        {logsError && (
          <div className="alert alert-error row" style={{ justifyContent: "space-between" }}>
            <span>{logsError}</span>
            <button type="button" className="btn btn-sm" onClick={() => setLogsError(null)}>
              Fermer
            </button>
          </div>
        )}

        {serverBehind && (
          <div className="card col" role="alert">
            <h2 className="card-title">Redémarrage d'AstroPlan nécessaire</h2>
            <p style={{ margin: 0 }}>
              L'interface v{__APP_VERSION__} est installée, mais le serveur tourne encore en
              v{serverBehind}. Arrête AstroPlan (Ctrl+C dans son terminal), relance{" "}
              <code>uv run astroplan</code>, puis recharge cette page.
            </p>
            <div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.location.reload()}
              >
                Recharger la page
              </button>
            </div>
          </div>
        )}

        {serverChecked && !serverBehind && tab === "planner" && (
          <PlannerPage
            sites={sites}
            rigs={rigs}
            activeSiteId={activeSiteId}
            activeRigId={activeRigId}
            nightDate={nightDate}
            twilightMode={twilightMode}
            pinnedTargetIds={pinnedTargetIds}
            onChangeSite={setActiveSiteId}
            onChangeRig={setActiveRigId}
            onChangeDate={setNightDate}
            onChangeTwilight={setTwilightMode}
            onTogglePin={togglePin}
            onClearPins={() => setPinnedTargetIds([])}
            onLogSession={handleOpenJournalLog}
          />
        )}

        {serverChecked && !serverBehind && tab === "catalog" && (
          <CatalogPage
            sites={sites}
            rigs={rigs}
            activeSiteId={activeSiteId}
            activeRigId={activeRigId}
            activeRigAllowRotation={
              rigs.find((r) => r.rig.id === activeRigId)?.rig.allow_camera_rotation ?? true
            }
            nightDate={nightDate}
            twilightMode={twilightMode}
            pinnedTargetIds={pinnedTargetIds}
            onChangeRig={setActiveRigId}
            onTogglePin={togglePin}
          />
        )}

        {serverChecked && !serverBehind && tab === "sites" && (
          <SitesPage sites={sites} onRefresh={refreshSites} onRefreshRigs={() => refreshRigs()} />
        )}

        {serverChecked && !serverBehind && tab === "rigs" && (
          <RigsPage
            rigs={rigs}
            activeRigId={activeRigId}
            presets={presets}
            onSelectActiveRig={setActiveRigId}
            onRefresh={refreshRigs}
          />
        )}

        {serverChecked && !serverBehind && tab === "journal" && (
          <JournalPage
            sites={sites}
            rigs={rigs}
            presets={presets}
            activeSiteId={activeSiteId}
            activeRigId={activeRigId}
            nightDate={nightDate}
            twilightMode={twilightMode}
            pinnedTargetIds={pinnedTargetIds}
            onPinToPlanner={handlePinFromJournal}
            pendingDrafts={pendingJournalDrafts}
            onClearPendingDrafts={() => setPendingJournalDrafts(null)}
          />
        )}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <span>
            AstroPlan{versionInfo ? ` v${versionInfo.current_version}` : ""}
            {versionInfo?.local_commit ? ` (${versionInfo.local_commit})` : ""}
          </span>
          <span>
            {versionInfo
              ? versionInfo.status === "update_available"
                ? `Nouvelle version v${versionInfo.latest_version} disponible`
                : versionInfo.status === "up_to_date"
                  ? "Version à jour"
                  : versionInfo.status === "offline"
                    ? "Hors-ligne"
                    : "Mode local"
              : ""}
          </span>
          <span>{clock}</span>
        </div>
      </footer>

      {/* Modale de mise à jour (style DriftApp) */}
      {updateModalOpen && versionInfo && (
        <div className="modal-backdrop" onClick={() => !updating && setUpdateModalOpen(false)}>
          <div className="modal-box col" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">Mise à jour disponible</h3>
              <button
                type="button"
                className="btn btn-sm"
                disabled={updating}
                onClick={() => setUpdateModalOpen(false)}
              >
                Fermer
              </button>
            </div>

            <div className="grid-2">
              <div className="stat-box" style={{ textAlign: "center" }}>
                <div className="stat-label">Version installée</div>
                <div className="stat-value mono">v{versionInfo.current_version}</div>
                {versionInfo.local_commit && (
                  <div className="muted mono">{versionInfo.local_commit}</div>
                )}
              </div>
              <div className="stat-box" style={{ textAlign: "center" }}>
                <div className="stat-label">Nouvelle version</div>
                <div className="stat-value mono" style={{ color: "var(--success)" }}>
                  v{versionInfo.latest_version}
                </div>
                {versionInfo.remote_commit && (
                  <div className="muted mono">{versionInfo.remote_commit}</div>
                )}
              </div>
            </div>

            {versionInfo.commit_messages.length > 0 && (
              <div className="stat-box col" style={{ gap: "0.35rem" }}>
                <div className="stat-label">
                  Changements ({versionInfo.commits_behind} commit(s))
                </div>
                <ul className="mono" style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8rem" }}>
                  {versionInfo.commit_messages.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            {updateError && <div className="alert alert-error">{updateError}</div>}

            {updateResult && (
              <div className="stat-box col">
                <strong style={{ color: "var(--success)" }}>{updateResult.message_fr}</strong>
                <ul className="muted mono" style={{ margin: 0, paddingLeft: "1.1rem" }}>
                  {updateResult.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="row" style={{ justifyContent: "flex-end" }}>
              {versionInfo.release_url && (
                <a
                  href={versionInfo.release_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm"
                  style={{ textDecoration: "none" }}
                >
                  Voir sur GitHub
                </a>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={updating || Boolean(updateResult?.success)}
                onClick={() => void handleApplyUpdate()}
              >
                {updating ? "Mise à jour en cours..." : "Appliquer la mise à jour"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
