/** Niveaux de couleur de la grille météo horaire (seuils indicatifs pour l'imagerie). */
export type WeatherMetric = "cloud" | "dew_spread" | "gusts" | "rain" | "visibility";
export type WeatherLevel = "good" | "mid" | "bad" | "na";

// [seuil « bon », seuil « moyen »] ; `higherIsBetter` inverse le sens de comparaison.
const THRESHOLDS: Record<WeatherMetric, { good: number; mid: number; higherIsBetter: boolean }> = {
  cloud: { good: 30, mid: 60, higherIsBetter: false },
  gusts: { good: 30, mid: 45, higherIsBetter: false },
  rain: { good: 20, mid: 50, higherIsBetter: false },
  dew_spread: { good: 5, mid: 3, higherIsBetter: true },
  visibility: { good: 10, mid: 5, higherIsBetter: true },
};

export function weatherLevel(metric: WeatherMetric, value: number | null): WeatherLevel {
  if (value === null) return "na";
  const t = THRESHOLDS[metric];
  if (t.higherIsBetter) {
    if (value >= t.good) return "good";
    return value >= t.mid ? "mid" : "bad";
  }
  if (value <= t.good) return "good";
  return value <= t.mid ? "mid" : "bad";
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
