/**
 * Appel de l'application Python et sauvegarde IndexedDB, sans effet de bord au chargement
 * (contrairement à worker.ts) pour pouvoir être testés.
 */
import type { PyodideAPI } from "pyodide";
import type { PyProxy } from "pyodide/ffi";
import type { EngineRequest } from "./protocol";

export type AppResponse = [status: number, headers: [string, string][], body: Uint8Array, writes: boolean];

/** Chaque proxy créé pour la requête est détruit, même en cas d'erreur (m8). */
export async function callApp(py: PyodideAPI, req: EngineRequest): Promise<AppResponse> {
  const fn = py.globals.get("handle_js_request") as PyProxy & ((...a: unknown[]) => Promise<PyProxy>);
  const app = py.globals.get("_app") as PyProxy;
  const headers = py.toPy(req.headers) as PyProxy;
  try {
    const result = await fn(app, req.method, req.path, headers, req.body);
    try {
      return result.toJs({ create_pyproxies: false }) as AppResponse;
    } finally {
      result.destroy();
    }
  } finally {
    headers.destroy();
    app.destroy();
    fn.destroy();
  }
}

/**
 * `now` sauvegarde tout de suite (après une écriture) et annule la sauvegarde différée en attente ;
 * `later` la diffère. Les sauvegardes s'enchaînent, jamais deux à la fois (m8).
 */
export function syncScheduler(sync: () => Promise<void>, delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain = Promise.resolve();
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const now = (): Promise<void> => {
    cancel();
    chain = chain.then(sync);
    return chain;
  };
  const later = (): void => {
    cancel();
    timer = setTimeout(() => void now(), delayMs);
  };
  return { now, later };
}
