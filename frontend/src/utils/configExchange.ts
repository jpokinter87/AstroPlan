import type { ImportReport } from "../types/astro";

function names(list: string[]): string {
  return list.length > 3 ? `${list.slice(0, 3).join(", ")}…` : list.join(", ");
}

function part(count: number, one: string, many: string, list: string[] = []): string | null {
  if (count === 0) return null;
  const label = `${count} ${count > 1 ? many : one}`;
  return list.length > 0 ? `${label} (${names(list)})` : label;
}

/** Résumé en phrases d'un import de configuration, pour l'aperçu avant confirmation. */
export function describeImportReport(r: ImportReport): string[] {
  const lines: string[] = [];
  const line = (title: string, parts: (string | null)[]) => {
    const kept = parts.filter((p): p is string => p !== null);
    if (kept.length > 0) lines.push(`${title} : ${kept.join(", ")}`);
  };
  line("Sites", [
    part(r.sites_new.length, "nouveau", "nouveaux", r.sites_new),
    part(r.sites_updated.length, "modifié", "modifiés", r.sites_updated),
  ]);
  line("Matériel", [
    part(r.rigs_new.length, "nouveau", "nouveaux", r.rigs_new),
    part(r.rigs_updated.length, "modifié", "modifiés", r.rigs_updated),
  ]);
  line("Orientations du capteur", [
    part(r.orientations_new, "nouvelle", "nouvelles"),
    part(r.orientations_updated, "modifiée", "modifiées"),
  ]);
  if (r.default_site_name) lines.push(`Site par défaut : ${r.default_site_name}`);
  if (r.default_rig_name) lines.push(`Matériel par défaut : ${r.default_rig_name}`);
  return lines;
}
