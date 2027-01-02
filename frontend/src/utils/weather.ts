/** Niveaux de couleur de la grille météo horaire (seuils indicatifs pour l'imagerie). */
export type WeatherMetric =
  | "cloud"
  | "dew_spread"
  | "gusts"
  | "rain"
  | "visibility"
  | "jet_stream"
  | "aod"
  | "dust";
export type WeatherLevel = "good" | "mid" | "bad" | "na";

// [seuil « bon », seuil « moyen »] ; `higherIsBetter` inverse le sens de comparaison.
const THRESHOLDS: Record<WeatherMetric, { good: number; mid: number; higherIsBetter: boolean }> = {
  cloud: { good: 30, mid: 60, higherIsBetter: false },
  gusts: { good: 30, mid: 45, higherIsBetter: false },
  rain: { good: 20, mid: 50, higherIsBetter: false },
  dew_spread: { good: 5, mid: 3, higherIsBetter: true },
  visibility: { good: 10, mid: 5, higherIsBetter: true },
  jet_stream: { good: 70, mid: 125, higherIsBetter: false },
  aod: { good: 0.15, mid: 0.35, higherIsBetter: false },
  dust: { good: 20, mid: 50, higherIsBetter: false },
};

export function weatherLevel(
  metric: WeatherMetric,
  value: number | null | undefined,
  rigMaxWindKmh?: number | null,
): WeatherLevel {
  if (value === null || value === undefined) return "na";
  if (metric === "gusts" && rigMaxWindKmh != null && rigMaxWindKmh > 0) {
    if (value <= rigMaxWindKmh * 0.7) return "good";
    return value <= rigMaxWindKmh ? "mid" : "bad";
  }
  const t = THRESHOLDS[metric];
  if (t.higherIsBetter) {
    if (value >= t.good) return "good";
    return value >= t.mid ? "mid" : "bad";
  }
  if (value <= t.good) return "good";
  return value <= t.mid ? "mid" : "bad";
}

export interface RigWindCheck {
  exceeded: boolean;
  peakKmh: number | null;
  source: "gusts" | "wind" | null;
}

/** Vérifie si le vent ou les rafales nocturnes dépassent la limite configurée sur le rig. */
export function checkRigWindLimit(
  maxWindKmh: number | null | undefined,
  maxGustsKmh: number | null | undefined,
  rigMaxWindKmh: number | null | undefined,
): RigWindCheck {
  const gusts = maxGustsKmh ?? null;
  const wind = maxWindKmh ?? null;
  let peakKmh: number | null = null;
  let source: "gusts" | "wind" | null = null;
  if (gusts !== null && (wind === null || gusts >= wind)) {
    peakKmh = gusts;
    source = "gusts";
  } else if (wind !== null) {
    peakKmh = wind;
    source = "wind";
  }
  if (rigMaxWindKmh == null || rigMaxWindKmh <= 0 || peakKmh === null) {
    return { exceeded: false, peakKmh, source };
  }
  return { exceeded: peakKmh > rigMaxWindKmh, peakKmh, source };
}

/** Classe de badge pour le niveau de seeing estimé via le jet-stream. */
export function seeingBadgeClass(meanJetKmh: number | null | undefined): string {
  const lvl = weatherLevel("jet_stream", meanJetKmh);
  if (lvl === "good") return "badge-success";
  if (lvl === "mid") return "badge-warning";
  if (lvl === "bad") return "badge-danger";
  return "";
}

/** Classe de badge pour la transparence (AOD / poussières). */
export function transparencyBadgeClass(
  meanAod: number | null | undefined,
  maxDustUgM3: number | null | undefined,
): string {
  const lAod = weatherLevel("aod", meanAod);
  const lDust = weatherLevel("dust", maxDustUgM3);
  if (lAod === "bad" || lDust === "bad") return "badge-danger";
  if (lAod === "mid" || lDust === "mid") return "badge-warning";
  if (lAod === "good" || lDust === "good") return "badge-success";
  return "";
}

/** Icône de couverture nuageuse moyenne d'une nuit (· si inconnue). */
export function cloudIcon(pct: number | null): string {
  if (pct === null) return "·";
  if (pct <= 15) return "☀";
  if (pct <= 35) return "🌤";
  if (pct <= 65) return "⛅";
  return "☁";
}

/** Niveau de l'accord entre modèles météo selon l'écart de couverture moyenne (points). */
export function modelAgreementLevel(spreadPct: number): {
  level: "success" | "warning" | "danger";
  label: string;
} {
  if (spreadPct <= 20) return { level: "success", label: "Prévision fiable" };
  if (spreadPct <= 45) return { level: "warning", label: "Prévision à confirmer" };
  return { level: "danger", label: "Prévision incertaine" };
}
