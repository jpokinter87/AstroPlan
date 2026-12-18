/**
 * Préchargement hors ligne : dès qu'un programme est affiché, le moteur télécharge l'image du
 * ciel de chaque cible avec le chemin exact de l'aperçu de cadrage, donc dans le même fichier de
 * cache (persisté). Sur le terrain, sans réseau, l'aperçu la retrouve.
 */
import { send } from "@shared/api/transport";
import type { NightPlan, OpticsSummary } from "@shared/types/astro";
import { skyFieldDeg, skyPreviewPath } from "@shared/utils/framing";
import { createLimiter } from "../targets/apiImages";

/** Chemins des images du ciel des cibles du programme, sans doublon. */
export function planSkyPaths(slots: NightPlan["slots"], optics: OpticsSummary): string[] {
  const paths = slots.map((s) => skyPreviewPath(s.target, skyFieldDeg(s.target, s.framing, optics)));
  return [...new Set(paths)];
}

const run = createLimiter(2);
/** Chemins obtenus (ou en cours) depuis le lancement de l'application. */
const requested = new Set<string>();

/** Télécharge les images pas encore obtenues ; un échec (hors ligne) sera retenté plus tard. */
export async function prefetchSkyImages(paths: string[]): Promise<void> {
  const fresh = paths.filter((p) => !requested.has(p));
  fresh.forEach((p) => requested.add(p));
  await Promise.all(
    fresh.map((p) =>
      run(() => send(p))
        .then((res) => {
          if (res.status !== 200) requested.delete(p);
        })
        .catch(() => requested.delete(p)),
    ),
  );
}
