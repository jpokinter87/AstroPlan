/** Problème non bloquant affiché par la bannière (un seul à la fois, le plus récent). */
export interface Problem {
  message: string;
  retry?: () => void;
}

type Listener = (problem: Problem | null) => void;
const listeners = new Set<Listener>();
let current: Problem | null = null;

export function reportProblem(problem: Problem | null): void {
  current = problem;
  listeners.forEach((l) => l(problem));
}

/** S'abonne et reçoit aussitôt le problème en cours (signalé avant l'abonnement). */
export function onProblem(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}
