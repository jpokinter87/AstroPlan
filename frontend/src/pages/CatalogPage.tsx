import { type CSSProperties, useEffect, useState } from "react";
import { api } from "../api/client";
import { AllSkyChart } from "../components/AllSkyChart";
import { AltitudeChart } from "../components/AltitudeChart";
import { CollapsibleSection } from "../components/CollapsibleSection";
import { ConstellationMultiSelect } from "../components/ConstellationMultiSelect";
import { MosaicPreview } from "../components/MosaicPreview";
import { NightSummaryBanner } from "../components/NightSummaryBanner";
import { TypeMultiSelect } from "../components/TypeMultiSelect";
import { TargetImageModal } from "../components/TargetImageModal";
import { TargetThumbnail } from "../components/TargetThumbnail";
import type {
  CatalogTonightResponse,
  ObjectType,
  RigComparisonItem,
  RigWithOptics,
  Site,
  Target,
  TargetNightDetail,
  TargetSeason,
  TwilightMode,
} from "../types/astro";
import { constellationName } from "../utils/constellations";
import {
  CATALOG_SORT_LABELS,
  type CatalogSort,
  DIRECTIONS,
  exposureLabel,
  exposureTonight,
  type Direction,
  formatDecDms,
  formatDuration,
  formatLocalTime,
  formatRaHms,
  fitsSky,
  formatExposureHours,
  FRAMING_STATUS_LABELS,
  matchesDirection,
  matchesMosaicFilter,
  matchesSeason,
  MONTH_NAMES_FR,
  moonDistanceLabel,
  moonlessHint,
  type MosaicFilter,
  OBJECT_TYPE_LABELS,
  PROJECT_STATUS_LABELS,
  SKY_LEVEL_LABELS,
  SKY_LEVELS,
  seasonSentence,
  sortCatalogItems,
} from "../utils/format";


const EXTENDED_HINT =
  "Objet du catalogue complet de Stellarium, hors de la sélection AstroPlan : il n'apparaît " +
  "que par la recherche et n'est jamais proposé automatiquement. Épinglez-le pour le planifier.";

interface CatalogPageProps {
  sites: Site[];
  rigs: RigWithOptics[];
  activeSiteId: string;
  activeRigId: string;
  activeRigAllowRotation: boolean;
  nightDate: string;
  twilightMode: TwilightMode;
  pinnedTargetIds: string[];
  onChangeRig: (rigId: string) => void;
  onTogglePin: (targetId: string) => void;
}

const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];


export function CatalogPage({
  sites,
  rigs,
  activeSiteId,
  activeRigId,
  activeRigAllowRotation,
  nightDate,
  twilightMode,
  pinnedTargetIds,
  onChangeRig,
  onTogglePin,
}: CatalogPageProps) {
  const [query, setQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedTypes, setSelectedTypes] = useState<ObjectType[]>([]);
  const [constellations, setConstellations] = useState<string[]>([]);
  const [sort, setSort] = useState<CatalogSort>("default");
  const [visibleOnly, setVisibleOnly] = useState(true);
  const [curatedOnly, setCuratedOnly] = useState(true);
  const [mosaicFilter, setMosaicFilter] = useState<MosaicFilter>("all");
  const [skyFitOnly, setSkyFitOnly] = useState(false);
  const [beginnerOnly, setBeginnerOnly] = useState(false);
  const [direction, setDirection] = useState<Direction | "all">("all");
  const [seasonFilter, setSeasonFilter] = useState<"all" | "current" | number>("all");
  const [seasons, setSeasons] = useState<Record<string, TargetSeason> | null>(null);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<CatalogTonightResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TargetNightDetail | null>(null);
  const [rigComparison, setRigComparison] = useState<RigComparisonItem[]>([]);
  const [journalMsg, setJournalMsg] = useState<string | null>(null);
  const [hdTarget, setHdTarget] = useState<Target | null>(null);
  const [skyChartMode, setSkyChartMode] = useState<"altitude" | "allsky">("altitude");

  const activeSite = sites.find((s) => s.id === activeSiteId) ?? sites[0];
  const year = Number(nightDate.slice(0, 4));
  const currentMonth = Number(nightDate.slice(5, 7));
  const seasonMonth =
    seasonFilter === "all" ? null : seasonFilter === "current" ? currentMonth : seasonFilter;
  const framedItems = (data?.items ?? []).filter(
    (i) =>
      matchesMosaicFilter(i.framing.total_panels, mosaicFilter) &&
      matchesDirection(i.best_azimuth_deg, direction) &&
      (!beginnerOnly || i.target.difficulty === "facile") &&
      matchesSeason(seasons, i.target.id, seasonMonth),
  );
  const bortle = activeSite?.bortle_class ?? 9;
  const items = sortCatalogItems(
    skyFitOnly ? framedItems.filter((i) => fitsSky(i.requirements, bortle)) : framedItems,
    sort,
  );
  const darkerSkyCount = framedItems.length - items.length;
  const activeRig = rigs.find((r) => r.rig.id === activeRigId)?.rig ?? rigs[0]?.rig;

  useEffect(() => {
    if (!activeSiteId || !activeRigId) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .catalogTonight({
        siteId: activeSiteId,
        rigId: activeRigId,
        nightDate,
        twilightMode,
        q: query,
        objectTypes: selectedTypes.length ? selectedTypes : undefined,
        constellations,
        curatedOnly,
        visibleOnly,
      })
      .then((res) => {
        if (cancelled) return;
        setData(res);
        if (res.items.length > 0 && (!selectedId || !res.items.some((i) => i.target.id === selectedId))) {
          setSelectedId(res.items[0].target.id);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSiteId, activeRigId, nightDate, twilightMode, query, selectedTypes, constellations, curatedOnly, visibleOnly]);

  useEffect(() => {
    if (!activeSiteId) return;
    let cancelled = false;
    setSeasons(null);
    api
      .getSeason(activeSiteId, year, twilightMode)
      .then((res) => {
        if (!cancelled) setSeasons(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSiteId, year, twilightMode]);

  useEffect(() => {
    if (!selectedId || !activeSiteId || !activeRigId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setJournalMsg(null);
    api
      .getTargetDetail(selectedId, activeSiteId, activeRigId, nightDate, twilightMode)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, activeSiteId, activeRigId, nightDate, twilightMode]);

  useEffect(() => {
    if (!selectedId || !activeSiteId || rigs.length < 2) {
      setRigComparison([]);
      return;
    }
    let cancelled = false;
    api
      .getRigComparison(selectedId, activeSiteId, nightDate, twilightMode)
      .then((rows) => {
        if (!cancelled) setRigComparison(rows);
      })
      .catch(() => {
        if (!cancelled) setRigComparison([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, activeSiteId, nightDate, twilightMode, rigs.length]);

  const handleAddJournal = async (targetId: string) => {
    try {
      const created = await api.createProject({
        target_id: targetId,
        status: "todo",
        goal_hours: detail?.exposure.moonless_hours ?? 4,
        notes: "",
      });
      setDetail((prev) =>
        prev && prev.target.id === targetId
          ? { ...prev, project_status: created.status, logged_hours: created.total_minutes / 60 }
          : prev,
      );
      setJournalMsg(`${targetId} ajouté au journal d'observations.`);
    } catch (err) {
      setJournalMsg(
        err instanceof Error ? err.message : `${targetId} est déjà présent dans le journal.`,
      );
    }
  };

  return (
    <div className="col" style={{ gap: "1rem" }}>
      {loadError && <div className="alert alert-error">Catalogue non calculé : {loadError}</div>}
      <CollapsibleSection
        title="Filtres du catalogue"
        storageKey="catalog-filters"
        defaultOpen={true}
        summary={
          <span className="mono">
            {loading ? "..." : `${items.length} cible${items.length > 1 ? "s" : ""}`}
            {activeRig ? ` · ${activeRig.name}` : ""}
            {selectedTypes.length ? ` · ${selectedTypes.join(", ")}` : ""}
            {constellations.length ? ` · ${constellations.map(constellationName).join(", ")}` : ""}
            {sort === "default" ? "" : ` · ${CATALOG_SORT_LABELS[sort]}`}
            {beginnerOnly ? " · Débutant" : ""}
            {skyFitOnly ? ` · Bortle ≤ ${bortle}` : ""}
          </span>
        }
      >
        <div className="row" style={{ alignItems: "flex-end" }}>
        <label className="field" style={{ flex: "1 1 220px" }}>
          Rechercher une cible
          <input
            placeholder="Ex: M31, Andromède, NGC 7000, Cheval, Dentelle..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="field" style={{ flex: "1 1 220px", maxWidth: 290 }}>
          Matériel actif
          <select value={activeRigId} onChange={(e) => onChangeRig(e.target.value)}>
            {rigs.map(({ rig, optics }) => (
              <option key={rig.id} value={rig.id}>
                {rig.name} ({optics.fov_width_deg.toFixed(2)}°×{optics.fov_height_deg.toFixed(2)}°)
              </option>
            ))}
          </select>
        </label>
        <div className="field" style={{ width: 200 }}>
          Type d'objet
          <TypeMultiSelect value={selectedTypes} onChange={setSelectedTypes} />
        </div>
        <div className="field" style={{ width: 200 }}>
          Constellation
          <ConstellationMultiSelect value={constellations} onChange={setConstellations} />
        </div>
        <label className="field" style={{ width: 250 }}>
          Trier par
          <select value={sort} onChange={(e) => setSort(e.target.value as CatalogSort)}>
            {Object.entries(CATALOG_SORT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ width: 200 }}>
          Cadrage
          <select
            value={mosaicFilter}
            onChange={(e) => setMosaicFilter(e.target.value as MosaicFilter)}
          >
            <option value="all">Tous les cadrages</option>
            <option value="single">Sans mosaïque (1 champ)</option>
            <option value="mosaic">Mosaïque uniquement</option>
          </select>
        </label>
        <label className="field" style={{ width: 190 }}>
          Saison
          <select
            value={String(seasonFilter)}
            onChange={(e) => {
              const v = e.target.value;
              setSeasonFilter(v === "all" || v === "current" ? v : Number(v));
            }}
          >
            <option value="all">Toutes saisons</option>
            <option value="current">Favorables ce mois-ci</option>
            {MONTH_NAMES_FR.map((name, i) => (
              <option key={name} value={i + 1}>
                Favorables en {name}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ width: 150 }}>
          Direction
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction | "all")}
          >
            <option value="all">Toutes</option>
            {DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                Plus haute au {d}
              </option>
            ))}
          </select>
        </label>
        <label className="row" style={{ fontSize: "0.86rem", cursor: "pointer", minHeight: 38 }}>
          <input
            type="checkbox"
            checked={visibleOnly}
            onChange={(e) => setVisibleOnly(e.target.checked)}
          />
          Visibles hors-horizon ce soir
        </label>
        <label className="row" style={{ fontSize: "0.86rem", cursor: "pointer", minHeight: 38 }}>
          <input
            type="checkbox"
            checked={curatedOnly}
            onChange={(e) => setCuratedOnly(e.target.checked)}
          />
          Sélection astrophotographie (curaté)
        </label>
        <label className="row" style={{ fontSize: "0.86rem", cursor: "pointer", minHeight: 38 }}>
          <input
            type="checkbox"
            checked={skyFitOnly}
            onChange={(e) => setSkyFitOnly(e.target.checked)}
          />
          Adaptées à mon ciel (Bortle {bortle})
        </label>
        <label className="row" style={{ fontSize: "0.86rem", cursor: "pointer", minHeight: 38 }}>
          <input
            type="checkbox"
            checked={beginnerOnly}
            onChange={(e) => setBeginnerOnly(e.target.checked)}
          />
          Débutant (faciles)
        </label>
        </div>
      </CollapsibleSection>

      {data && activeSite && (
        <NightSummaryBanner summary={data.night_summary} timeZone={activeSite.timezone} />
      )}

      <div className="split-layout" style={{ "--split-left": "400px" } as CSSProperties}>
        <div className="card col" style={{ maxHeight: "75vh", overflowY: "auto" }}>
          <div className="card-header" style={{ marginBottom: "0.3rem" }}>
            <h2 className="card-title">
              Cibles ({loading ? "..." : items.length})
            </h2>
          </div>
          {skyFitOnly && darkerSkyCount > 0 && (
            <div className="muted" style={{ fontSize: "0.8rem" }}>
              {darkerSkyCount} cible{darkerSkyCount > 1 ? "s" : ""} de plus sous un ciel plus
              noir.
            </div>
          )}
          {items.map((item) => {
            const isPinned = pinnedTargetIds.includes(item.target.id);
            return (
              <button
                key={item.target.id}
                type="button"
                className={`list-item ${selectedId === item.target.id ? "active" : ""}`}
                onClick={() => setSelectedId(item.target.id)}
              >
                <TargetThumbnail
                  targetId={item.target.id}
                  size={56}
                  onOpen={() => setHdTarget(item.target)}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: "0.4rem" }}>
                    <strong>{item.target.id}</strong>
                    <span className="muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.target.common_name_fr}
                    </span>
                  </div>
                  <div className="muted mono" style={{ fontSize: "0.78rem" }}>
                    {item.target.object_type} ·{" "}
                    {item.total_visible_minutes > 0
                      ? `${formatDuration(item.total_visible_minutes)} (max ${item.max_altitude_deg.toFixed(0)}°)`
                      : "Non visible"}
                    {item.total_visible_minutes > 0 ? ` · ${exposureLabel(item.exposure)}` : ""}
                    {item.framing.total_panels > 1
                      ? ` · Mosaïque ${item.framing.rows}×${item.framing.cols}`
                      : ""}
                    {sort === "moon" && moonDistanceLabel(item)
                      ? ` · ${moonDistanceLabel(item)}`
                      : ""}
                  </div>
                </div>
                <div className="col" style={{ gap: "0.25rem", alignItems: "flex-end" }}>
                  {item.filters.moon_warning && (
                    <span
                      className="badge badge-warning"
                      style={{ whiteSpace: "nowrap" }}
                      title={`Sensible à la Lune : ${item.filters.moon_warning}`}
                    >
                      ☾ Lune
                    </span>
                  )}
                  {item.target.extended && (
                    <span className="badge" style={{ whiteSpace: "nowrap" }} title={EXTENDED_HINT}>
                      Hors sélection
                    </span>
                  )}
                  {isPinned && <span className="badge badge-accent">Épinglée</span>}
                </div>
              </button>
            );
          })}
          {!loading && data && items.length === 0 && (
            <div className="muted">Aucune cible ne correspond à ces filtres.</div>
          )}
        </div>

        <div className="col">
          {!detail || !activeSite ? (
            <div className="card muted">
              Sélectionne une cible dans la liste pour voir sa présentation, ses filtres, sa
              courbe d'altitude et son simulateur de cadrage / mosaïque.
            </div>
          ) : (
            <>
              <div className="card col">
                <div className="card-header">
                  <div>
                    <h2 className="card-title" style={{ fontSize: "1.2rem" }}>
                      {detail.target.id}
                      {detail.target.common_name_fr ? ` — ${detail.target.common_name_fr}` : ""}
                    </h2>
                    <div className="row" style={{ marginTop: "0.3rem" }}>
                      <span className="badge badge-accent">
                        {OBJECT_TYPE_LABELS[detail.target.object_type]}
                      </span>
                      {detail.target.constellation && (
                        <span className="badge">{constellationName(detail.target.constellation)}</span>
                      )}
                      <span className="badge mono">
                        {detail.target.major_axis_arcmin.toFixed(1)}' ×{" "}
                        {detail.target.minor_axis_arcmin.toFixed(1)}'
                      </span>
                      {detail.target.magnitude !== null && (
                        <span className="badge mono">Mag {detail.target.magnitude.toFixed(1)}</span>
                      )}
                      <span className="badge">Difficulté : {detail.target.difficulty}</span>
                      {detail.target.extended && (
                        <span className="badge badge-warning" title={EXTENDED_HINT}>
                          Hors sélection : épinglez-la pour la planifier
                        </span>
                      )}
                      {detail.project_status && (
                        <span className="badge badge-success">
                          Journal : {PROJECT_STATUS_LABELS[detail.project_status]} (
                          {detail.logged_hours.toFixed(1)} h)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setHdTarget(detail.target)}
                      title="Ouvrir une photo haute résolution libre de droits ou un relevé du ciel HD"
                    >
                      Photo HD
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${pinnedTargetIds.includes(detail.target.id) ? "btn-primary" : ""}`}
                      onClick={() => onTogglePin(detail.target.id)}
                    >
                      {pinnedTargetIds.includes(detail.target.id)
                        ? "★ Épinglée pour la nuit"
                        : "☆ Épingler pour la nuit"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(detail.project_status)}
                      onClick={() => void handleAddJournal(detail.target.id)}
                    >
                      {detail.project_status ? "✓ Dans le journal" : "+ Journal"}
                    </button>
                  </div>
                </div>

                {journalMsg && <div className="badge badge-success">{journalMsg}</div>}

                <p style={{ margin: 0 }}>{detail.target.description_fr}</p>

                <div className="grid-4">
                  <div className="stat-box">
                    <div className="stat-label">Coordonnées J2000</div>
                    <div className="stat-value mono" style={{ fontSize: "0.86rem" }}>
                      {formatRaHms(detail.target.ra_deg)}
                      <br />
                      {formatDecDms(detail.target.dec_deg)}
                    </div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">Visibilité hors-horizon</div>
                    <div className="stat-value mono">
                      {formatDuration(detail.visibility.total_visible_minutes)}
                    </div>
                    <div className="muted mono">
                      Max {detail.visibility.max_altitude_deg.toFixed(0)}° · Méridien{" "}
                      {formatLocalTime(detail.visibility.transit_utc, activeSite.timezone)}
                    </div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">Filtres conseillés</div>
                    <div className="stat-value" style={{ fontSize: "0.9rem" }}>
                      {detail.filters.strategy_name}
                    </div>
                    <div className="muted">
                      {detail.filters.matched_owned_filters.length > 0
                        ? `Possédé : ${detail.filters.matched_owned_filters.join(", ")}`
                        : detail.filters.missing_filter_hint ?? ""}
                    </div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">Cadrage</div>
                    <div className="stat-value" style={{ fontSize: "0.9rem" }}>
                      {FRAMING_STATUS_LABELS[detail.framing.status]}
                    </div>
                    <div className="muted mono">
                      {detail.framing.rows}×{detail.framing.cols} ·{" "}
                      {detail.framing.target_pixels_major.toFixed(0)} px
                    </div>
                  </div>
                </div>

                <div className="muted">{detail.filters.rationale_fr}</div>
                {detail.filters.moon_warning && (
                  <div className="alert">{detail.filters.moon_warning}</div>
                )}

                <div className="stat-box">
                  <div className="stat-label">Temps de pose conseillé (total, estimation)</div>
                  <div className="stat-value mono">
                    {formatExposureHours(detail.exposure.total_hours)}
                    {detail.logged_hours > 0 && detail.exposure.remaining_hours > 0
                      ? ` · reste ${formatExposureHours(detail.exposure.remaining_hours)}`
                      : ""}
                  </div>
                  <div>{exposureTonight(detail.exposure, activeSite.timezone)}</div>
                  {moonlessHint(detail.exposure) && <div>{moonlessHint(detail.exposure)}.</div>}
                  <div className="muted">{detail.exposure.rationale_fr}</div>
                </div>

                <div className="stat-box col" style={{ gap: "0.45rem" }}>
                  <div className="stat-label">Ce qu'il faut</div>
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
                  <div className="row" style={{ gap: "0.4rem" }}>
                    <span>
                      Ciel minimum : <strong>{SKY_LEVEL_LABELS[detail.requirements.min_sky]}</strong>{" "}
                      (Bortle ≤ {detail.requirements.max_bortle})
                    </span>
                    {fitsSky(detail.requirements, activeSite.bortle_class) ? (
                      <span className="badge badge-success">
                        Compatible avec {activeSite.name} (Bortle {activeSite.bortle_class})
                      </span>
                    ) : (
                      <span className="badge badge-warning">
                        Ciel de {activeSite.name} trop lumineux (Bortle {activeSite.bortle_class})
                      </span>
                    )}
                  </div>
                  <div className="row" style={{ gap: "0.4rem" }}>
                    <span>
                      Filtres : <span className="mono">{detail.filters.ideal_filters.join(", ")}</span>
                    </span>
                    {detail.requirements.source === "estimate" && (
                      <span className="badge">estimation</span>
                    )}
                  </div>
                </div>

                {seasons?.[detail.target.id] && (
                  <div className="stat-box col" style={{ gap: "0.45rem" }}>
                    <div className="stat-label">Saison favorable ({year})</div>
                    <div className="season-bar" aria-label="Mois favorables">
                      {MONTH_INITIALS.map((initial, i) => {
                        const season = seasons[detail.target.id];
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
                    <div>{seasonSentence(seasons[detail.target.id], currentMonth)}</div>
                  </div>
                )}

                {detail.visibility.intervals.length > 0 && (
                  <div className="row">
                    <span className="muted">Plages hors-horizon :</span>
                    {detail.visibility.intervals.map((iv, i) => (
                      <span key={i} className="badge badge-success mono">
                        {formatLocalTime(iv.start_utc, activeSite.timezone)} →{" "}
                        {formatLocalTime(iv.end_utc, activeSite.timezone)} (
                        {formatDuration(iv.duration_minutes)})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid-2">
                <div className="card col">
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <h3 className="card-title">Trajectoire & occultation d'horizon</h3>
                    <div className="segmented">
                      <button
                        type="button"
                        className={skyChartMode === "altitude" ? "active" : ""}
                        onClick={() => setSkyChartMode("altitude")}
                      >
                        Courbe
                      </button>
                      <button
                        type="button"
                        className={skyChartMode === "allsky" ? "active" : ""}
                        onClick={() => setSkyChartMode("allsky")}
                      >
                        Ciel 360°
                      </button>
                    </div>
                  </div>
                  {skyChartMode === "altitude" ? (
                    <AltitudeChart
                      site={activeSite}
                      nightBounds={detail.night_bounds}
                      moon={detail.moon}
                      curves={[
                        {
                          id: detail.target.id,
                          label: detail.target.id,
                          visibility: detail.visibility,
                        },
                      ]}
                      height={250}
                    />
                  ) : (
                    <AllSkyChart
                      site={activeSite}
                      nightBounds={detail.night_bounds}
                      moon={detail.moon}
                      curves={[
                        {
                          id: detail.target.id,
                          label: detail.target.id,
                          visibility: detail.visibility,
                        },
                      ]}
                      compact={true}
                    />
                  )}
                </div>

                <div className="card col">
                  <h3 className="card-title">
                    Aperçu cadrage & mosaïque{activeRig ? ` — ${activeRig.name}` : ""}
                  </h3>
                  <MosaicPreview
                    target={detail.target}
                    rigId={activeRigId}
                    optics={detail.optics}
                    initialFraming={detail.framing}
                    allowCameraRotation={activeRigAllowRotation}
                    slotMinutes={detail.visibility.total_visible_minutes || null}
                  />
                </div>
              </div>

              {rigComparison.length >= 2 && (
                <div className="card col">
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <h3 className="card-title">
                      Quel matériel choisir pour {detail.target.id} ?
                    </h3>
                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                      Comparaison de vos {rigComparison.length} rigs pour cette nuit
                    </span>
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Matériel</th>
                          <th>Champ</th>
                          <th>Cadrage</th>
                          <th>Taille objet</th>
                          <th>Pose conseillée</th>
                          <th>Filtres</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {rigComparison.map((r) => {
                          const isCurrent = r.rig_id === activeRigId;
                          return (
                            <tr key={r.rig_id}>
                              <td>
                                <strong>{r.rig_name}</strong>{" "}
                                {r.recommended && (
                                  <span className="badge badge-success">Conseillé</span>
                                )}{" "}
                                {isCurrent && <span className="badge badge-accent">Actif</span>}
                              </td>
                              <td className="mono">
                                {r.fov_width_deg.toFixed(2)}°×{r.fov_height_deg.toFixed(2)}°
                              </td>
                              <td>
                                {FRAMING_STATUS_LABELS[r.framing_status]}
                                {r.total_panels > 1 && (
                                  <span className="muted mono">
                                    {" "}
                                    ({r.rows}×{r.cols})
                                  </span>
                                )}
                              </td>
                              <td className="mono">{Math.round(r.target_pixels_major)} px</td>
                              <td className="mono">
                                {formatExposureHours(r.exposure_total_hours)}
                                {r.tonight_pct > 0 && (
                                  <span className="muted"> ({Math.round(r.tonight_pct)} % ce soir)</span>
                                )}
                              </td>
                              <td>
                                <span
                                  className={r.has_recommended_filter ? "" : "muted"}
                                  title={
                                    r.has_recommended_filter
                                      ? "Filtre adapté possédé sur ce rig"
                                      : "Filtre conseillé non déclaré sur ce rig"
                                  }
                                >
                                  {r.has_recommended_filter ? "✓ " : ""}
                                  {r.filter_strategy_name}
                                </span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={isCurrent}
                                  onClick={() => onChangeRig(r.rig_id)}
                                >
                                  {isCurrent ? "Actif" : "Activer"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {hdTarget && <TargetImageModal target={hdTarget} onClose={() => setHdTarget(null)} />}
    </div>
  );
}
