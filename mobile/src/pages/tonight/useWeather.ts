import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { TwilightMode, WeatherForecast, WeekAhead } from "@shared/types/astro";
import { todayIsoDate } from "@shared/utils/format";

export interface NightWeather {
  /** Prévision de la nuit choisie ; null tant qu'elle n'est pas chargée (ou en erreur). */
  forecast: WeatherForecast | null;
  /** Vrai quand `forecast` correspond au site, à la nuit et au crépuscule courants. */
  ready: boolean;
  week: WeekAhead | null;
}

/**
 * Météo de la nuit choisie et des 7 prochaines nuits. Chaque chargement avec réseau rafraîchit
 * la dernière prévision du site gardée par le moteur, relue hors ligne.
 */
export function useWeather(siteId: string, nightDate: string, twilightMode: TwilightMode): NightWeather {
  const key = `${siteId}|${nightDate}|${twilightMode}`;
  const [night, setNight] = useState<{ key: string; data: WeatherForecast | null } | null>(null);
  const [week, setWeek] = useState<WeekAhead | null>(null);

  useEffect(() => {
    if (!siteId) return;
    let cancelled = false;
    const k = `${siteId}|${nightDate}|${twilightMode}`;
    api
      .getWeather(siteId, nightDate, twilightMode)
      .then((w) => !cancelled && setNight({ key: k, data: w }))
      .catch(() => !cancelled && setNight({ key: k, data: null }));
    return () => {
      cancelled = true;
    };
  }, [siteId, nightDate, twilightMode]);

  const today = todayIsoDate();
  useEffect(() => {
    if (!siteId) return;
    let cancelled = false;
    api
      .getWeekAhead(siteId, today, twilightMode)
      .then((w) => !cancelled && setWeek(w))
      .catch(() => !cancelled && setWeek(null));
    return () => {
      cancelled = true;
    };
  }, [siteId, today, twilightMode]);

  const ready = night?.key === key;
  return { forecast: ready ? night.data : null, ready, week };
}
