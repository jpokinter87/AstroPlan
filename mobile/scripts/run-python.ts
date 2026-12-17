/**
 * Exécute un fichier Python dans le moteur Pyodide embarqué (sous Node) et affiche le JSON
 * renvoyé par sa coroutine `run(app)`. Sert au test croisé PC ⇄ Pyodide (tests/mobile_cross).
 *
 *   node scripts/run-python.ts <fichier.py>
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import tzlookup from "@photostructure/tz-lookup";
import { bootPython, type LoadPyodide, type Manifest } from "../src/engine/boot.ts";

const here = dirname(fileURLToPath(import.meta.url));
const baseDir = resolve(here, "../public/pyodide") + "/";
const manifest = JSON.parse(readFileSync(baseDir + "manifest.json", "utf8")) as Manifest;
const { loadPyodide } = (await import(pathToFileURL(baseDir + "pyodide.mjs").href)) as {
  loadPyodide: LoadPyodide;
};

const py = await bootPython({ loadPyodide, baseUrl: baseDir, manifest, tzLookup: tzlookup });
// Roues chargées à la demande dans l'application (openpyxl) : ici d'emblée, pour le scénario.
await py.loadPackage((manifest.onDemand ?? []).map((w) => baseDir + w));
py.runPython(readFileSync(process.argv[2], "utf8"));
const out = await py.runPythonAsync("import json\njson.dumps(await run(_app))");
process.stdout.write(String(out));
