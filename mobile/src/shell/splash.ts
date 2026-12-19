/** Écran de démarrage : liste des étapes de chargement et condition de sortie. */

export interface BootStep {
  label: string;
  startMs: number;
  endMs: number | null; // null : étape en cours
}

/** Durée de l'animation du logo : l'écran reste au moins ce temps. */
export const SPLASH_MIN_MS = 3000;

const LABELS: Record<string, string> = {
  Python: "Moteur Python",
  Bibliothèques: "Bibliothèques de calcul",
  Données: "Données enregistrées",
};

/** Ajoute une étape (libellé du moteur) en refermant la précédente. */
export function addStep(steps: BootStep[], step: string, ms: number): BootStep[] {
  const label = LABELS[step] ?? step;
  const last = steps[steps.length - 1];
  if (last && last.label === label && last.endMs === null) return steps;
  return [...finishSteps(steps, ms), { label, startMs: ms, endMs: null }];
}

/** Referme l'étape en cours. */
export function finishSteps(steps: BootStep[], ms: number): BootStep[] {
  return steps.map((s) => (s.endMs === null ? { ...s, endMs: ms } : s));
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

export function splashCanLeave(ready: boolean, elapsedMs: number): boolean {
  return ready && elapsedMs >= SPLASH_MIN_MS;
}
