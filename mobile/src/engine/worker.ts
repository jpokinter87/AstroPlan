/// <reference lib="webworker" />
/// <reference types="vite/client" />
/**
 * Worker qui héberge AstroPlan (Python) : un seul fil, données persistées dans IndexedDB.
 */
import tzlookup from "@photostructure/tz-lookup";
import type { PyodideAPI } from "pyodide";
import { bootPython, type LoadPyodide, type Manifest } from "./boot";
import type { EngineMessage, EngineRequest } from "./protocol";
import { callApp, syncScheduler } from "./request";

const BASE_URL = new URL(`${import.meta.env.BASE_URL}pyodide/`, self.location.origin).href;
const SYNC_DELAY_MS = 2000;
const started = performance.now();
const queue: EngineRequest[] = [];
let py: PyodideAPI | null = null;
let onDemandWheels: string[] = [];
let onDemandLoaded: Promise<void> | null = null;

const post = (msg: EngineMessage, transfer: Transferable[] = []) => self.postMessage(msg, transfer);
const elapsed = () => Math.round(performance.now() - started);

// Pyodide exige que l'écouteur soit posé avant tout `await` de haut niveau.
self.onmessage = (event: MessageEvent<EngineRequest>) => {
  if (py) void handle(py, event.data);
  else queue.push(event.data);
};

function syncToDisk(py: PyodideAPI): Promise<void> {
  return new Promise((resolve) => {
    py.FS.syncfs(false, (err: unknown) => {
      if (err) console.error("Sauvegarde IndexedDB impossible", err);
      resolve();
    });
  });
}
const sync = syncScheduler(() => (py ? syncToDisk(py) : Promise.resolve()), SYNC_DELAY_MS);

/** openpyxl n'est chargé qu'au premier import d'un fichier d'horizon. */
function needsOnDemand(py: PyodideAPI, path: string): Promise<void> | null {
  if (!path.startsWith("/api/sites/parse-horizon") || onDemandWheels.length === 0) return null;
  onDemandLoaded ??= py
    .loadPackage(onDemandWheels.map((w) => BASE_URL + w))
    .then(() => undefined)
    .catch((err: unknown) => {
      onDemandLoaded = null; // nouvel essai au prochain import
      throw err;
    });
  return onDemandLoaded;
}

async function handle(py: PyodideAPI, req: EngineRequest): Promise<void> {
  try {
    await needsOnDemand(py, req.path);
    const [status, headers, body, writes] = await callApp(py, req);
    if (writes) {
      await sync.now(); // une écriture ne doit pas se perdre si Android coupe l'application
    } else {
      // Les lectures peuvent remplir le cache d'images : sauvegarde différée.
      sync.later();
    }
    post({ kind: "response", id: req.id, status, headers, body }, [body.buffer]);
  } catch (err) {
    post({ kind: "error", id: req.id, message: String(err) });
  }
}

async function start(): Promise<void> {
  try {
    const manifest = (await (await fetch(BASE_URL + "manifest.json")).json()) as Manifest;
    onDemandWheels = manifest.onDemand ?? [];
    const mod = (await import(/* @vite-ignore */ BASE_URL + "pyodide.mjs")) as {
      loadPyodide: LoadPyodide;
    };
    py = await bootPython({
      loadPyodide: mod.loadPyodide,
      baseUrl: BASE_URL,
      manifest,
      tzLookup: tzlookup,
      onProgress: (step) => post({ kind: "progress", step, elapsedMs: elapsed() }),
      beforeApp: async (p) => {
        p.FS.mkdirTree("/data");
        p.FS.mount(p.FS.filesystems.IDBFS, {}, "/data");
        await new Promise<void>((resolve, reject) =>
          p.FS.syncfs(true, (err: unknown) => (err ? reject(err) : resolve())),
        );
      },
    });
    post({ kind: "ready", elapsedMs: elapsed() });
    for (const req of queue.splice(0)) void handle(py, req);
  } catch (err) {
    post({ kind: "failed", message: String(err) });
  }
}

void start();
