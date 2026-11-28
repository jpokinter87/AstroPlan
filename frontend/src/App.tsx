import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { CatalogPage } from "./pages/CatalogPage";
import { JournalPage } from "./pages/JournalPage";
import { PlannerPage } from "./pages/PlannerPage";
import { RigsPage } from "./pages/RigsPage";
import { SitesPage } from "./pages/SitesPage";
import type { PresetsResponse, RigWithOptics, Site, TwilightMode } from "./types/astro";
import { todayIsoDate } from "./utils/format";

type TabId = "planner" | "catalog" | "sites" | "rigs" | "journal";
type ThemeMode = "dark" | "red";

export function App() {
  const [tab, setTab] = useState<TabId>("planner");
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("astroplan_theme");
    return saved === "red" ? "red" : "dark";
  });

  const [sites, setSites] = useState<Site[]>([]);
  const [rigs, setRigs] = useState<RigWithOptics[]>([]);
  const [presets, setPresets] = useState<PresetsResponse | null>(null);
  const [activeSiteId, setActiveSiteId] = useState("");
  const [activeRigId, setActiveRigId] = useState("");
  const [nightDate, setNightDate] = useState(todayIsoDate());
  const [twilightMode, setTwilightMode] = useState<TwilightMode>("astronomical");
  const [pinnedTargetIds, setPinnedTargetIds] = useState<string[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("astroplan_theme", theme);
  }, [theme]);

  const refreshSites = useCallback(async () => {
    const list = await api.listSites();
    setSites(list);
    setActiveSiteId((prev) =>
      prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? ""),
    );
  }, []);

  const refreshRigs = useCallback(async () => {
    const list = await api.listRigs();
    setRigs(list);
    setActiveRigId((prev) =>
      prev && list.some((r) => r.rig.id === prev) ? prev : (list[0]?.rig.id ?? ""),
    );
  }, []);

  useEffect(() => {
    Promise.all([refreshSites(), refreshRigs(), api.getPresets().then(setPresets)]).catch((err) => {
      setBootError(err instanceof Error ? err.message : "Impossible de joindre l'API AstroPlan.");
    });
  }, [refreshSites, refreshRigs]);

  const togglePin = (targetId: string) => {
    setPinnedTargetIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>AstroPlan</span>
        </div>

        <nav className="nav-tabs" aria-label="Navigation principale">
          {(
            [
              ["planner", "Planifier une nuit"],
              ["catalog", "Catalogue & Cadrage"],
              ["sites", "Sites & Horizons"],
              ["rigs", "Matériel (Rigs)"],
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

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setTheme((t) => (t === "dark" ? "red" : "dark"))}
          title="Basculer entre le thème sombre et le mode vision nocturne rouge"
        >
          {theme === "dark" ? "● Mode Vision Nocturne Rouge" : "◐ Mode Sombre Standard"}
        </button>
      </header>

      <main className="main-content">
        {bootError && <div className="alert alert-error">{bootError}</div>}

        {tab === "planner" && (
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
          />
        )}

        {tab === "catalog" && (
          <CatalogPage
            sites={sites}
            activeSiteId={activeSiteId}
            activeRigId={activeRigId}
            nightDate={nightDate}
            twilightMode={twilightMode}
            pinnedTargetIds={pinnedTargetIds}
            onTogglePin={togglePin}
          />
        )}

        {tab === "sites" && <SitesPage sites={sites} onRefresh={refreshSites} />}

        {tab === "rigs" && (
          <RigsPage rigs={rigs} presets={presets} onRefresh={refreshRigs} />
        )}

        {tab === "journal" && <JournalPage sites={sites} rigs={rigs} presets={presets} />}
      </main>
    </div>
  );
}
