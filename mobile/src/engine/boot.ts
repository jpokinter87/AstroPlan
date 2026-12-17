/**
 * Démarrage du moteur Python (Pyodide) : partagé par le Worker du téléphone et par le
 * lanceur Node du test croisé. Tout vient de `baseUrl` (fichiers embarqués, aucun CDN).
 */
import type { PyodideAPI } from "pyodide";

export interface Manifest {
  pyodide: string;
  packages: string[];
  wheels: string[];
  /** Roues chargées à la demande (openpyxl, pour l'import d'horizon .xlsx). */
  onDemand?: string[];
}

export type LoadPyodide = (options: { indexURL: string }) => Promise<PyodideAPI>;

export interface BootOptions {
  loadPyodide: LoadPyodide;
  baseUrl: string;
  manifest: Manifest;
  tzLookup: (lat: number, lng: number) => string;
  onProgress?: (step: string) => void;
  /** Avant la création de l'application : montage du stockage persistant sur /data. */
  beforeApp?: (py: PyodideAPI) => Promise<void>;
}

export async function bootPython(o: BootOptions): Promise<PyodideAPI> {
  o.onProgress?.("Python");
  const py = await o.loadPyodide({ indexURL: o.baseUrl });
  o.onProgress?.("Bibliothèques");
  const quiet = { messageCallback: () => undefined };
  await py.loadPackage(o.manifest.packages, quiet);
  await py.loadPackage(o.manifest.wheels.map((w) => o.baseUrl + w), quiet);
  py.registerJsModule("tz_lookup", { lookup: o.tzLookup });
  if (o.beforeApp) {
    o.onProgress?.("Données");
    await o.beforeApp(py);
  }
  o.onProgress?.("Application");
  await py.runPythonAsync(
    'from astroplan.mobile import create_mobile_app, handle_js_request\n_app = create_mobile_app("/data")',
  );
  return py;
}
