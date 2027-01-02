import type {
  CatalogTonightResponse,
  ChallengeCollection,
  CometsNightResponse,
  CometSyncResponse,
  CustomTarget,
  FitsHeaderInput,
  FramingAnalysis,
  HorizonPoint,
  ImportReport,
  NearbyTarget,
  NightPlan,
  ObjectType,
  ObservationLog,
  ObservationProject,
  OpticsSummary,
  ParseFitsResponse,
  PlanResponse,
  PresetsResponse,
  ProjectSeasonAlert,
  ProjectStatus,
  Rig,
  RigComparisonItem,
  RigWithOptics,
  SavedSession,
  Site,
  Target,
  TargetNightDetail,
  TargetReferenceImage,
  TargetRequirements,
  TargetSeason,
  GeocodeResult,
  TargetVisibility,
  TwilightMode,
  UpdateApplyResult,
  VersionInfo,
  WeatherForecast,
  WeekAhead,
} from "../types/astro";
import { flushClientLogs, logClientEvent } from "../utils/logger";
import { send } from "./transport";

export function formatApiErrorDetail(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const rec = item as { loc?: unknown[]; msg?: unknown };
          const field = Array.isArray(rec.loc)
            ? rec.loc.filter((seg) => seg !== "body").join(".")
            : "";
          const msg = typeof rec.msg === "string" ? rec.msg : JSON.stringify(item);
          return field ? `${field} : ${msg}` : msg;
        }
        return String(item);
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" ; ");
  }
  return `Erreur HTTP ${status}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-AstroPlan": "1",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let detail = `Erreur HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { detail?: unknown };
      detail = formatApiErrorDetail(data.detail, res.status);
    } catch {
      // ignore
    }
    logClientEvent(
      "api_error",
      `${init?.method ?? "GET"} ${path} -> ${res.status}: ${detail}`,
      { path, method: init?.method ?? "GET", status: res.status },
      "error",
    );
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function downloadFile(path: string, filename: string, init?: RequestInit): Promise<void> {
  const res = await send(path, {
    ...init,
    headers: {
      "X-AstroPlan": "1",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Échec du téléchargement (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  // Sites
  listSites: () => request<Site[]>("/api/sites"),
  createSite: (site: Site) =>
    request<Site>("/api/sites", { method: "POST", body: JSON.stringify(site) }),
  updateSite: (id: string, site: Site) =>
    request<Site>(`/api/sites/${id}`, { method: "PUT", body: JSON.stringify(site) }),
  setDefaultSite: (id: string) =>
    request<Site>(`/api/sites/${id}/set-default`, { method: "POST" }),
  deleteSite: (id: string) => request<void>(`/api/sites/${id}`, { method: "DELETE" }),
  parseHorizonFile: async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return request<{ points: HorizonPoint[] }>("/api/sites/parse-horizon", {
      method: "POST",
      body: JSON.stringify({ filename: file.name, content_base64: btoa(binary) }),
    });
  },
  exportHrz: (siteId: string) =>
    downloadFile(`/api/sites/${siteId}/export-hrz`, `horizon_${siteId}.hrz`),

  // Échange de configuration (PC ⇄ téléphone)
  exportConfig: () => {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return downloadFile("/api/system/export-config", `astroplan-config-${stamp}.json`);
  },
  /** Le même contenu qu'`exportConfig`, sans téléchargement (le téléphone le partage lui-même). */
  getConfigBundle: () => request<unknown>("/api/system/export-config"),
  importConfig: (fileText: string, dryRun: boolean) =>
    request<ImportReport>(`/api/system/import-config?dry_run=${dryRun}`, {
      method: "POST",
      body: fileText,
    }),

  // Rigs
  listRigs: () => request<RigWithOptics[]>("/api/rigs"),
  getPresets: () => request<PresetsResponse>("/api/rigs/presets"),
  previewOptics: (rig: Rig) =>
    request<OpticsSummary>("/api/rigs/optics-preview", {
      method: "POST",
      body: JSON.stringify(rig),
    }),
  createRig: (rig: Rig) =>
    request<RigWithOptics>("/api/rigs", { method: "POST", body: JSON.stringify(rig) }),
  updateRig: (id: string, rig: Rig) =>
    request<RigWithOptics>(`/api/rigs/${id}`, { method: "PUT", body: JSON.stringify(rig) }),
  deleteRig: (id: string) => request<void>(`/api/rigs/${id}`, { method: "DELETE" }),

  // Catalog
  searchCatalog: (q: string, limit = 40) =>
    request<Target[]>(`/api/catalog/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  catalogTonight: (params: {
    siteId: string;
    rigId: string;
    nightDate: string;
    twilightMode?: TwilightMode;
    q?: string;
    objectTypes?: ObjectType[];
    constellations?: string[];
    curatedOnly?: boolean;
    visibleOnly?: boolean;
  }) => {
    const sp = new URLSearchParams({
      site_id: params.siteId,
      rig_id: params.rigId,
      night_date: params.nightDate,
      twilight_mode: params.twilightMode ?? "astronomical",
      q: params.q ?? "",
      curated_only: String(params.curatedOnly ?? true),
      visible_only: String(params.visibleOnly ?? true),
    });
    for (const ot of params.objectTypes ?? []) sp.append("object_type", ot);
    for (const co of params.constellations ?? []) sp.append("constellation", co);
    return request<CatalogTonightResponse>(`/api/catalog/tonight?${sp.toString()}`);
  },
  getTargetDetail: (
    targetId: string,
    siteId: string,
    rigId: string,
    nightDate: string,
    twilightMode: TwilightMode = "astronomical",
  ) =>
    request<TargetNightDetail>(
      `/api/catalog/${encodeURIComponent(targetId)}/detail?site_id=${siteId}&rig_id=${rigId}&night_date=${nightDate}&twilight_mode=${twilightMode}`,
    ),
  geocode: (q: string) =>
    request<GeocodeResult[]>(`/api/sites/geocode?q=${encodeURIComponent(q)}`),
  getSeason: (siteId: string, year: number, twilightMode: TwilightMode = "astronomical") =>
    request<Record<string, TargetSeason>>(
      `/api/catalog/season?site_id=${siteId}&year=${year}&twilight_mode=${twilightMode}`,
    ),
  getTargetRequirements: (targetId: string) =>
    request<TargetRequirements>(`/api/catalog/${encodeURIComponent(targetId)}/requirements`),
  getTargetReferenceImage: (targetId: string) =>
    request<TargetReferenceImage>(`/api/catalog/${encodeURIComponent(targetId)}/reference-image`),
  previewFraming: (payload: {
    target_id: string;
    rig_id: string;
    custom_pa_deg?: number | null;
    slot_minutes?: number | null;
    center_ra_deg?: number | null;
    center_dec_deg?: number | null;
  }) =>
    request<FramingAnalysis>("/api/catalog/framing", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getNearbyTargets: (targetId: string, radiusDeg = 2.0, limit = 12) =>
    request<NearbyTarget[]>(
      `/api/catalog/${encodeURIComponent(targetId)}/nearby?radius_deg=${radiusDeg.toFixed(3)}&limit=${limit}`,
    ),
  getRigComparison: (
    targetId: string,
    siteId: string,
    nightDate: string,
    twilightMode: TwilightMode = "astronomical",
  ) =>
    request<RigComparisonItem[]>(
      `/api/catalog/${encodeURIComponent(targetId)}/rig-comparison?site_id=${siteId}&night_date=${nightDate}&twilight_mode=${twilightMode}`,
    ),
  // Orientation du capteur mémorisée par rig + cible (null = Auto)
  getOrientation: (rigId: string, targetId: string) =>
    request<{ camera_pa_deg: number | null }>(
      `/api/rigs/${encodeURIComponent(rigId)}/orientations/${encodeURIComponent(targetId)}`,
    ),
  saveOrientation: (rigId: string, targetId: string, cameraPaDeg: number) =>
    request<{ camera_pa_deg: number }>(
      `/api/rigs/${encodeURIComponent(rigId)}/orientations/${encodeURIComponent(targetId)}`,
      { method: "PUT", body: JSON.stringify({ camera_pa_deg: cameraPaDeg }) },
    ),
  clearOrientation: (rigId: string, targetId: string) =>
    request<void>(
      `/api/rigs/${encodeURIComponent(rigId)}/orientations/${encodeURIComponent(targetId)}`,
      { method: "DELETE" },
    ),
  // Centre de cadrage décentré mémorisé par rig + cible (null = centré sur la cible)
  getFramingCenter: (rigId: string, targetId: string) =>
    request<{ center_ra_deg: number | null; center_dec_deg: number | null }>(
      `/api/rigs/${encodeURIComponent(rigId)}/framing-center/${encodeURIComponent(targetId)}`,
    ),
  saveFramingCenter: (rigId: string, targetId: string, centerRaDeg: number, centerDecDeg: number) =>
    request<{ center_ra_deg: number; center_dec_deg: number }>(
      `/api/rigs/${encodeURIComponent(rigId)}/framing-center/${encodeURIComponent(targetId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ center_ra_deg: centerRaDeg, center_dec_deg: centerDecDeg }),
      },
    ),
  clearFramingCenter: (rigId: string, targetId: string) =>
    request<void>(
      `/api/rigs/${encodeURIComponent(rigId)}/framing-center/${encodeURIComponent(targetId)}`,
      { method: "DELETE" },
    ),

  // Planner
  generatePlan: (payload: {
    site_id: string;
    rig_id: string;
    night_date: string;
    target_count: number;
    twilight_mode: TwilightMode;
    min_slot_minutes: number;
    transition_minutes: number;
    allow_mosaics: boolean;
    pinned_target_ids: string[];
    excluded_target_ids?: string[];
    object_types: ObjectType[] | null;
    constellations: string[] | null;
    far_from_moon: boolean;
    fit_exposure: boolean;
    mixed_moon_strategy?: boolean;
    exclude_completed: boolean;
    window_start_utc?: string;
    window_end_utc?: string;
  }) =>
    request<PlanResponse>("/api/planner/plan", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  evaluatePlan: (payload: {
    site_id: string;
    rig_id: string;
    night_date: string;
    twilight_mode: TwilightMode;
    transition_minutes: number;
    slots: Array<{
      target_id: string;
      start_utc: string;
      end_utc: string;
      camera_pa_deg?: number | null;
      center_ra_deg?: number | null;
      center_dec_deg?: number | null;
    }>;
  }) =>
    request<{ plan: NightPlan; curves_by_target: Record<string, TargetVisibility> }>(
      "/api/planner/evaluate",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  listSessions: () => request<SavedSession[]>("/api/planner/sessions"),
  saveSession: (session: Omit<SavedSession, "id" | "created_at">) =>
    request<SavedSession>("/api/planner/sessions", {
      method: "POST",
      body: JSON.stringify({ ...session, id: "", created_at: "" }),
    }),
  deleteSession: (id: string) => request<void>(`/api/planner/sessions/${id}`, { method: "DELETE" }),

  // Weather
  getWeekAhead: (siteId: string, startDate: string, twilightMode: TwilightMode = "astronomical") =>
    request<WeekAhead>(
      `/api/weather/week?site_id=${siteId}&start_date=${startDate}&twilight_mode=${twilightMode}`,
    ),
  getWeather: (
    siteId: string,
    nightDate: string,
    twilightMode: TwilightMode = "astronomical",
    includeAerosols = false,
  ) =>
    request<WeatherForecast>(
      `/api/weather?site_id=${siteId}&night_date=${nightDate}&twilight_mode=${twilightMode}${
        includeAerosols ? "&include_aerosols=true" : ""
      }`,
    ),

  // Journal
  listProjects: () => request<ObservationProject[]>("/api/journal/projects"),
  createProject: (payload: {
    target_id: string;
    status: ProjectStatus;
    goal_hours: number;
    notes: string;
  }) =>
    request<ObservationProject>("/api/journal/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  upsertProject: (
    targetId: string,
    payload: { status: ProjectStatus; goal_hours: number; notes: string },
  ) =>
    request<ObservationProject>(`/api/journal/projects/${encodeURIComponent(targetId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteProject: (targetId: string) =>
    request<void>(`/api/journal/projects/${encodeURIComponent(targetId)}`, { method: "DELETE" }),
  addLog: (log: Omit<ObservationLog, "id" | "total_minutes">) =>
    request<ObservationProject>("/api/journal/logs", {
      method: "POST",
      body: JSON.stringify({ ...log, id: "", total_minutes: 0 }),
    }),
  deleteLog: (logId: string) =>
    request<void>(`/api/journal/logs/${logId}`, { method: "DELETE" }),
  parseFitsHeaders: (files: FitsHeaderInput[]) =>
    request<ParseFitsResponse>("/api/journal/parse-fits", {
      method: "POST",
      body: JSON.stringify({ files }),
    }),
  getJournalSeasonAlerts: (
    siteId: string,
    referenceDate?: string,
    twilightMode: TwilightMode = "astronomical",
  ) => {
    const sp = new URLSearchParams({ site_id: siteId, twilight_mode: twilightMode });
    if (referenceDate) sp.set("reference_date", referenceDate);
    return request<ProjectSeasonAlert[]>(`/api/journal/season-alerts?${sp.toString()}`);
  },
  getJournalCollections: (
    siteId?: string,
    nightDate?: string,
    twilightMode: TwilightMode = "astronomical",
  ) => {
    const sp = new URLSearchParams({ twilight_mode: twilightMode });
    if (siteId) sp.set("site_id", siteId);
    if (nightDate) sp.set("night_date", nightDate);
    return request<ChallengeCollection[]>(`/api/journal/collections?${sp.toString()}`);
  },

  // Cibles personnalisées & Comètes
  listCustomTargets: () => request<CustomTarget[]>("/api/custom-targets"),
  createCustomTarget: (payload: Omit<CustomTarget, "id" | "created_at">) =>
    request<CustomTarget>("/api/custom-targets", {
      method: "POST",
      body: JSON.stringify({ ...payload, id: "", created_at: "" }),
    }),
  updateCustomTarget: (id: string, payload: Omit<CustomTarget, "id" | "created_at">) =>
    request<CustomTarget>(`/api/custom-targets/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ ...payload, id, created_at: "" }),
    }),
  deleteCustomTarget: (id: string) =>
    request<void>(`/api/custom-targets/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listComets: (params: {
    siteId: string;
    nightDate: string;
    twilightMode?: TwilightMode;
    maxMagnitude?: number;
    visibleOnly?: boolean;
    q?: string;
  }) => {
    const sp = new URLSearchParams({
      site_id: params.siteId,
      night_date: params.nightDate,
      twilight_mode: params.twilightMode ?? "astronomical",
      max_magnitude: String(params.maxMagnitude ?? 14),
      visible_only: String(params.visibleOnly ?? false),
      q: params.q ?? "",
    });
    return request<CometsNightResponse>(`/api/comets?${sp.toString()}`);
  },
  syncCometsMpc: () =>
    request<CometSyncResponse>("/api/comets/sync-mpc", {
      method: "POST",
      body: "{}",
    }),
  importCometsText: (text: string, replaceExisting = false) =>
    request<CometSyncResponse>("/api/comets/import-text", {
      method: "POST",
      body: JSON.stringify({ text, replace_existing: replaceExisting }),
    }),
  deleteComet: (cometId: string) =>
    request<void>(`/api/comets/${encodeURIComponent(cometId)}`, { method: "DELETE" }),

  // System / Versioning / MAJ / Logs
  getHealth: () => request<{ status: string; version: string }>("/api/health"),
  getVersion: (refresh = false) =>
    request<VersionInfo>(`/api/system/version${refresh ? "?refresh=true" : ""}`),
  applyUpdate: () => request<UpdateApplyResult>("/api/system/update", { method: "POST" }),
  downloadLogsZip: async () => {
    logClientEvent("logs_export", "Téléchargement de l'archive logs.zip demandé");
    await flushClientLogs();
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    await downloadFile("/api/system/logs/export", `astroplan-logs-${stamp}.zip`);
  },

  // Exports
  exportSession: (
    format: "pdf" | "json" | "csv",
    payload: {
      site_id: string;
      rig_id: string;
      night_date: string;
      twilight_mode: TwilightMode;
      plan: NightPlan;
    },
  ) =>
    downloadFile(`/api/exports/${format}`, `astroplan_${payload.night_date}.${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};
