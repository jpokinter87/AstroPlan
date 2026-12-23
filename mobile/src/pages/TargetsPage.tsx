import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { CatalogTonightResponse, ObjectType, Site, TargetSeason, TwilightMode } from "@shared/types/astro";
import { exposureLabel, formatDuration, moonDistanceLabel } from "@shared/utils/format";
import { reportProblem } from "../shell/problems";
import { extraFilterCount, filterItems, type TargetFilters } from "./targets/filters";
import { Thumb } from "./targets/Thumb";

const QUERY_DELAY_MS = 400;

export function TargetsPage(props: {
  site: Site | null;
  rigId: string;
  nightDate: string;
  twilightMode: TwilightMode;
  filters: TargetFilters;
  onFilters: (patch: Partial<TargetFilters>) => void;
  onMoreFilters: () => void;
  onOpen: (targetId: string) => void;
  pinnedTargetIds: string[];
}) {
  const { site, rigId, nightDate, twilightMode, filters } = props;
  const siteId = site?.id ?? "";
  const [data, setData] = useState<CatalogTonightResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [seasons, setSeasons] = useState<Record<string, TargetSeason> | null>(null);
  // Recherche envoyée au moteur après une pause de frappe (chaque calcul prend ~1 s).
  const [query, setQuery] = useState(filters.query);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filters.query.trim()), QUERY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filters.query]);

  const { visibleOnly, curatedOnly, objectTypes } = filters;
  const types = objectTypes.join(",");
  const constellations = filters.constellations.join(",");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!siteId || !rigId) return;
    let cancelled = false;
    setLoading(true);
    api
      .catalogTonight({
        siteId,
        rigId,
        nightDate,
        twilightMode,
        q: query,
        objectTypes: types ? (types.split(",") as ObjectType[]) : undefined,
        constellations: constellations ? constellations.split(",") : undefined,
        curatedOnly,
        visibleOnly,
      })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled)
          reportProblem({
            message: `Catalogue non calculé : ${String(err)}`,
            retry: () => setAttempt((n) => n + 1),
          });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, rigId, nightDate, twilightMode, query, types, constellations, curatedOnly, visibleOnly, attempt]);

  // Saisons (12 mois, tout le catalogue) : calculées seulement si le filtre Saison sert.
  const year = Number(nightDate.slice(0, 4));
  const needSeasons = filters.season !== "all";
  useEffect(() => {
    if (!needSeasons || !siteId) return;
    let cancelled = false;
    setSeasons(null);
    api
      .getSeason(siteId, year, twilightMode)
      .then((res) => {
        if (!cancelled) setSeasons(res);
      })
      .catch(() => undefined); // sans saisons, le filtre ne masque rien
    return () => {
      cancelled = true;
    };
  }, [needSeasons, siteId, year, twilightMode]);

  const bortle = site?.bortle_class ?? 9;
  const items = filterItems(data?.items ?? [], filters, { seasons, bortle, nightDate });
  const extra = extraFilterCount(filters);
  const chips: ReadonlyArray<readonly [string, boolean, Partial<TargetFilters>]> = [
    ["Visibles", visibleOnly, { visibleOnly: !visibleOnly }],
    ["Débutant", filters.beginnerOnly, { beginnerOnly: !filters.beginnerOnly }],
    [`Mon ciel (B${bortle})`, filters.skyFitOnly, { skyFitOnly: !filters.skyFitOnly }],
    [
      "Saison",
      filters.season === "current",
      { season: filters.season === "current" ? "all" : "current" },
    ],
  ];

  return (
    <section className="m-page m-stack">
      <h1 className="m-page-title">Cibles</h1>
      <input
        className="m-input"
        type="search"
        placeholder="M31, Andromède, NGC 7000, Dentelle…"
        aria-label="Rechercher une cible"
        value={filters.query}
        onChange={(e) => props.onFilters({ query: e.target.value })}
      />
      <div className="m-chips" role="group" aria-label="Filtres rapides">
        {chips.map(([label, on, patch]) => (
          <button key={label} type="button" aria-pressed={on} onClick={() => props.onFilters(patch)}>
            {label}
          </button>
        ))}
        <button type="button" aria-pressed={extra > 0} onClick={props.onMoreFilters}>
          Plus de filtres{extra > 0 ? ` (${extra})` : ""}
        </button>
      </div>
      <p className="m-muted" aria-live="polite">
        {loading || !data
          ? "Calcul du catalogue…"
          : `${items.length} cible${items.length > 1 ? "s" : ""}`}
      </p>
      <ul className="m-list m-targets">
        {items.map((item) => (
          <li key={item.target.id}>
            <button
              type="button"
              className="m-list-item m-target-row"
              onClick={() => props.onOpen(item.target.id)}
            >
              <Thumb targetId={item.target.id} size={48} />
              <span className="m-target-info">
                <span className="m-target-name">
                  <strong>{item.target.id}</strong> {item.target.common_name_fr}
                </span>
                <span className="m-muted">
                  {item.target.object_type} ·{" "}
                  {item.total_visible_minutes > 0
                    ? `${formatDuration(item.total_visible_minutes)} · max ${item.max_altitude_deg.toFixed(0)}°`
                    : "Non visible"}
                  {item.total_visible_minutes > 0 ? ` · ${exposureLabel(item.exposure)}` : ""}
                  {item.framing.total_panels > 1
                    ? ` · Mosaïque ${item.framing.rows}×${item.framing.cols}`
                    : ""}
                  {filters.sort === "moon" && moonDistanceLabel(item)
                    ? ` · ${moonDistanceLabel(item)}`
                    : ""}
                </span>
                <span className="m-target-badges">
                  {props.pinnedTargetIds.includes(item.target.id) && (
                    <span className="m-badge">★ Épinglée</span>
                  )}
                  {item.filters.moon_warning && <span className="m-badge">☾ Lune</span>}
                  {item.target.extended && <span className="m-badge">Hors sélection</span>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!loading && data && items.length === 0 && (
        <p className="m-muted">Aucune cible ne correspond à ces filtres.</p>
      )}
    </section>
  );
}
