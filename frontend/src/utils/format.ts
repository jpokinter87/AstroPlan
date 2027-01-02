import type {
  ExposureAdvice,
  FramingStatus,
  ObjectType,
  ProjectStatus,
  SkyLevel,
  TargetRequirements,
  TargetSeason,
} from "../types/astro";

export const OBJECT_TYPE_LABELS: Record<ObjectType, string> = {
  HII: "Nébuleuse en émission",
  SNR: "Rémanent de supernova",
  PN: "Nébuleuse planétaire",
  RN: "Nébuleuse par réflexion",
  DN: "Nébuleuse obscure",
  G: "Galaxie",
  GCl: "Amas globulaire",
  OCl: "Amas ouvert",
  MIX: "Nébuleuse mixte",
  COMET: "Comète",
};

export const ALL_OBJECT_TYPES: ObjectType[] = [
  "HII",
  "SNR",
  "PN",
  "RN",
  "DN",
  "G",
  "GCl",
  "OCl",
  "MIX",
];

/** Coche ou décoche un type (choix cumulable) ; liste vide = tous les types. */
export function toggleObjectType(types: ObjectType[], type: ObjectType): ObjectType[] {
  const next = ALL_OBJECT_TYPES.filter((t) => (t === type ? !types.includes(t) : types.includes(t)));
  return next.length === ALL_OBJECT_TYPES.length ? [] : next;
}

export function objectTypesLabel(types: ObjectType[]): string {
  if (types.length === 0) return "Tous les types";
  if (types.length === 1) return OBJECT_TYPE_LABELS[types[0]];
  return `${types.length} types : ${types.join(", ")}`;
}

export const FRAMING_STATUS_LABELS: Record<FramingStatus, string> = {
  OPTIMAL: "Optimal (1 panneau)",
  TIGHT: "Serré (1 panneau)",
  MOSAIC_REQUIRED: "Mosaïque conseillée",
  MOSAIC_TOO_LARGE: "Mosaïque hors limite",
  TOO_SMALL: "Très petit pour ce rig",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  todo: "À faire",
  in_progress: "En cours",
  completed: "Terminé",
};

export function todayIsoDate(now: Date = new Date()): string {
  // Entre 00:00 et 05:59 heure locale, la nuit d'observation en cours est celle de la veille.
  const ref = new Date(now.getTime());
  if (ref.getHours() < 6) {
    ref.setDate(ref.getDate() - 1);
  }
  const y = ref.getFullYear();
  const m = String(ref.getMonth() + 1).padStart(2, "0");
  const d = String(ref.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatLocalTime(isoUtc: string | null | undefined, timeZone: string): string {
  if (!isoUtc) return "—";
  try {
    const dt = new Date(isoUtc);
    return new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timeZone || "UTC",
    }).format(dt);
  } catch {
    return isoUtc.slice(11, 16);
  }
}

export function formatDuration(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

export function formatRaHms(raDeg: number): string {
  // Arrondi à la seconde AVANT décomposition : jamais « 60s » (m6).
  const totalSec = Math.round(((((raDeg % 360) + 360) % 360) / 15) * 3600) % 86400;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = String(totalSec % 60).padStart(2, "0");
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${s}s`;
}

export function formatCardinal(azDeg: number): string {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
  const norm = ((azDeg % 360) + 360) % 360;
  return dirs[Math.round(norm / 22.5) % 16];
}

export function formatDecDms(decDeg: number): string {
  const sign = decDeg >= 0 ? "+" : "-";
  const abs = Math.abs(decDeg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  const s = Math.floor(((abs - d) * 60 - m) * 60);
  return `${sign}${String(d).padStart(2, "0")}° ${String(m).padStart(2, "0")}' ${String(s).padStart(2, "0")}"`;
}

/** Convertit le texte d'un champ numérique (point ou virgule décimale) ; `null` si vide ou invalide. */
export function parseNumberInput(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export type CatalogSort = "default" | "moon" | "exposure";

export const CATALOG_SORT_LABELS: Record<CatalogSort, string> = {
  default: "Sélection AstroPlan",
  moon: "Le plus loin de la Lune",
  exposure: "Pose réalisable cette nuit",
};

/**
 * Tri « loin de la Lune » : Lune couchée d'abord (aucune gêne), non visibles en dernier.
 * Tri « pose réalisable » : cibles dont le temps de pose tient dans la nuit d'abord (dans
 * l'ordre de la sélection), puis par part réalisable décroissante.
 */
export function sortCatalogItems<
  T extends {
    total_visible_minutes: number;
    min_moon_separation_deg: number | null;
    exposure: { tonight_pct: number };
  },
>(items: T[], sort: CatalogSort): T[] {
  if (sort === "default") return items;
  const rank = (i: T) =>
    sort === "exposure"
      ? i.exposure.tonight_pct
      : i.total_visible_minutes > 0
        ? (i.min_moon_separation_deg ?? 180)
        : -1;
  return [...items].sort((a, b) => rank(b) - rank(a));
}

/** Plafond du moteur (`MAX_TOTAL_HOURS`) : au-delà, le chiffre n'a plus de sens pratique. */
const MAX_EXPOSURE_HOURS = 100;

export function formatExposureHours(hours: number): string {
  return hours >= MAX_EXPOSURE_HOURS ? "100 h ou plus" : formatDuration(hours * 60);
}

/** Temps de pose d'une ligne de liste, ex. « Pose 4 h 30 » ou « Pose 12 h (2 nuits) ». */
export function exposureLabel(exposure: ExposureAdvice): string {
  const nights = exposure.nights !== null && exposure.nights > 1 ? ` (${exposure.nights} nuits)` : "";
  // Espaces insécables : la durée ne se coupe pas en fin de ligne
  return `Pose ${formatExposureHours(exposure.total_hours)}${nights}`.replaceAll(" ", "\u00a0");
}

/** Ce que cette nuit permet, ex. « Créneau conseillé : 21:40 → 01:10 (3 h 30). ». */
export function exposureTonight(exposure: ExposureAdvice, timeZone: string): string {
  if (exposure.remaining_hours <= 0) return "Temps conseillé déjà atteint (journal).";
  if (exposure.nights === null) return "Non visible cette nuit.";
  const slot =
    `Créneau conseillé : ${formatLocalTime(exposure.slot_start_utc, timeZone)} → ` +
    `${formatLocalTime(exposure.slot_end_utc, timeZone)} (${formatDuration(exposure.slot_minutes)})`;
  if (exposure.nights === 1) return `${slot}. Réalisable cette nuit.`;
  return (
    `${slot}, soit ${exposure.tonight_pct.toFixed(0)}\u00a0% du temps : ` +
    `compter ${exposure.nights} nuits comme celle-ci.`
  );
}

/** Rappel affiché quand la Lune allonge la pose, ex. « Sans Lune : 21 h ». */
export function moonlessHint(exposure: ExposureAdvice): string | null {
  return exposure.moonless_hours < exposure.total_hours
    ? `Sans Lune : ${formatExposureHours(exposure.moonless_hours)}`
    : null;
}

/** Part du temps de pose restant que couvre un créneau du programme. */
export function slotExposureShare(slot: {
  duration_minutes: number;
  exposure?: ExposureAdvice | null;
}): string | null {
  if (!slot.exposure) return null;
  const needed = slot.exposure.remaining_hours * 60;
  if (needed <= 0) return "Temps conseillé déjà atteint (journal)";
  const pct = Math.round((slot.duration_minutes / needed) * 100);
  return pct >= 95 ? "Ce créneau suffit" : `Ce créneau en couvre ${pct}\u00a0%`;
}

/** « Lune à 97° » pendant la visibilité de la cible, ou « sans Lune » ; vide si non visible. */
export function moonDistanceLabel(item: {
  total_visible_minutes: number;
  min_moon_separation_deg: number | null;
}): string {
  if (item.total_visible_minutes <= 0) return "";
  return item.min_moon_separation_deg === null
    ? "sans Lune"
    : `Lune à ${item.min_moon_separation_deg.toFixed(0)}°`;
}

export type MosaicFilter = "all" | "single" | "mosaic";

/** Filtre de cadrage du catalogue : un seul champ (`single`), mosaïque (`mosaic`) ou tous. */
export function matchesMosaicFilter(totalPanels: number, filter: MosaicFilter): boolean {
  if (filter === "single") return totalPanels <= 1;
  if (filter === "mosaic") return totalPanels > 1;
  return true;
}

/**
 * Vrai si l'interface est plus récente que le serveur : mise à jour installée (UI recompilée)
 * mais serveur pas encore redémarré. Comparaison numérique (0.10.0 > 0.9.2).
 */
export function isFrontendAheadOfServer(buildVersion: string, serverVersion: string): boolean {
  if (!buildVersion || !serverVersion) return false;
  const a = buildVersion.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const b = serverVersion.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

/** Vrai si l'interface chargée est d'une autre version que le serveur (onglet à recharger). */
export function isStaleFrontend(buildVersion: string, serverVersion: string): boolean {
  return Boolean(buildVersion && serverVersion && buildVersion !== serverVersion);
}

/** Échelle des ciels, du moins exigeant au plus exigeant. */
export const SKY_LEVELS: SkyLevel[] = ["CITY", "SUBURBAN", "RURAL", "DARK"];

export const SKY_LEVEL_LABELS: Record<SkyLevel, string> = {
  CITY: "Ville",
  SUBURBAN: "Périurbain",
  RURAL: "Campagne",
  DARK: "Ciel noir",
};

/** Vrai si un site de cette classe de Bortle convient aux exigences de la cible. */
export function fitsSky(requirements: TargetRequirements, bortleClass: number): boolean {
  return bortleClass <= requirements.max_bortle;
}

/** Fourchette d'heures d'intégration, ex. « 3–6 h » ou « 6–22,5 h ». */
export function formatHoursRange([low, high]: [number, number]): string {
  const fmt = (h: number) => String(h).replace(".", ",");
  return `${fmt(low)}–${fmt(high)} h`;
}

export const MONTH_NAMES_FR = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

/** Phrase de saison d'une cible pour le mois courant (1–12). */
/** Clic sur la carte → (latitude, longitude) valides pour un site, arrondies à 1e-4°. */
export function normalizeMapClick(lat: number, lng: number): [number, number] {
  const round4 = (v: number) => Math.round(v * 10_000) / 10_000;
  const latitude = Math.max(-90, Math.min(90, lat));
  const longitude = ((((lng + 180) % 360) + 360) % 360) - 180;
  return [round4(latitude), round4(longitude)];
}

/**
 * Filtre « Saison » : ne masque aucune cible pendant le chargement initial (ou si la saison
 * d'une cible n'a pas pu être calculée).
 */
export function matchesSeason(
  seasons: Record<string, TargetSeason> | null,
  targetId: string,
  month: number | null,
): boolean {
  const season = seasons?.[targetId];
  return month === null || season === undefined || season.good_months.includes(month);
}

export function seasonSentence(season: TargetSeason, currentMonth: number): string {
  const best = season.best_month;
  if (best === null) return "Jamais bien placée depuis ce site.";
  if (best === currentMonth) return "Meilleure période : maintenant.";
  const bestName = MONTH_NAMES_FR[best - 1];
  if (season.good_months.includes(currentMonth)) {
    return `Bonne période : maintenant (idéal en ${bestName}).`;
  }
  return `Revenir en ${bestName}.`;
}

/** Huit directions de 45°, centrées sur N (337,5°–22,5°), NE, E… */
export const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export function azimuthSector(azDeg: number): Direction {
  const norm = ((azDeg % 360) + 360) % 360;
  return DIRECTIONS[Math.floor(((norm + 22.5) % 360) / 45)];
}

/** Filtre direction du catalogue : une cible jamais visible ne correspond à aucune direction. */
export function matchesDirection(bestAzimuthDeg: number | null, filter: Direction | "all"): boolean {
  if (filter === "all") return true;
  return bestAzimuthDeg !== null && azimuthSector(bestAzimuthDeg) === filter;
}

/** Repères cardinaux d'une trajectoire : premier point levé puis chaque changement de secteur. */
export function sectorCrossings(
  azimuths: number[],
  altitudes: number[],
): Array<{ index: number; label: Direction }> {
  const marks: Array<{ index: number; label: Direction }> = [];
  let previous: Direction | null = null;
  azimuths.forEach((az, i) => {
    if ((altitudes[i] ?? -1) < 0) {
      previous = null;
      return;
    }
    const sector = azimuthSector(az);
    if (sector !== previous) marks.push({ index: i, label: sector });
    previous = sector;
  });
  return marks;
}

/** Ciel décrit en mots : Bortle réglé par chaque choix (page Sites). */
export const SKY_CHOICES: Array<{ level: SkyLevel; bortle: number; description: string }> = [
  { level: "CITY", bortle: 8, description: "Centre-ville, éclairage public direct, Voie lactée invisible." },
  { level: "SUBURBAN", bortle: 6, description: "Banlieue ou bourg, halo lumineux, Voie lactée à peine devinée." },
  { level: "RURAL", bortle: 4, description: "Campagne, quelques halos à l'horizon, Voie lactée bien visible." },
  { level: "DARK", bortle: 2, description: "Site isolé, aucune lumière, Voie lactée structurée et projetant des ombres." },
];

/** Niveau de ciel d'un Bortle, sur les mêmes plages que les exigences des cibles. */
export function skyLevelForBortle(bortle: number): SkyLevel {
  if (bortle <= 2) return "DARK";
  if (bortle <= 4) return "RURAL";
  if (bortle <= 7) return "SUBURBAN";
  return "CITY";
}

/**
 * Angle affiché par l'ASIAIR pour un cadrage : PA du haut du capteur − 90°, modulo 180°
 * (relevé terrain NGC 3432, 05/12/2026 : AstroPlan 125°, ASIAIR 35°).
 * L'ASIAIR compte sur 0–360° : il peut afficher cette valeur + 180° (même cadrage).
 */
export function asiairAngleDeg(cameraPaDeg: number): number {
  return (((cameraPaDeg - 90) % 180) + 180) % 180;
}

/** Inverse de asiairAngleDeg : PA du haut du capteur (0–179°) pour un angle ASIAIR. */
export function paFromAsiairDeg(asiairDeg: number): number {
  return (((asiairDeg + 90) % 180) + 180) % 180;
}
