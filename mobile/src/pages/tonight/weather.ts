/** Météo de « Ce soir » : fonctions pures, testées par vitest. */
import { formatLocalTime } from "@shared/utils/format";

/** « Prévision de 14:10, il y a 4 h · hors ligne » : de quand date la prévision affichée. */
export function forecastAgeLabel(
  fetchedAtUtc: string | null,
  stale: boolean,
  timeZone: string,
  now: Date = new Date(),
): string | null {
  if (!fetchedAtUtc) return null;
  const fetched = new Date(fetchedAtUtc);
  const minutes = Math.max(0, Math.floor((now.getTime() - fetched.getTime()) / 60000));
  const time = formatLocalTime(fetchedAtUtc, timeZone);
  let label: string;
  if (minutes >= 24 * 60) {
    const day = new Intl.DateTimeFormat("fr-FR", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone,
    }).format(fetched);
    label = `Prévision du ${day} à ${time}`;
  } else {
    const age =
      minutes < 1
        ? "à l'instant"
        : minutes < 60
          ? `il y a ${minutes} min`
          : `il y a ${Math.floor(minutes / 60)} h`;
    label = `Prévision de ${time}, ${age}`;
  }
  return stale ? `${label} · hors ligne` : label;
}
