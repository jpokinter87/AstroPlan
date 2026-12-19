import type { PyodideAPI } from "pyodide";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineRequest } from "./protocol";
import { callApp, syncScheduler } from "./request";

const req: EngineRequest = { kind: "request", id: 1, method: "GET", path: "/api/sites", headers: {}, body: null };

function fakePy(fail: boolean) {
  const proxy = () => ({ destroy: vi.fn() });
  const result = {
    destroy: vi.fn(),
    toJs: () => [200, [], new Uint8Array(), false],
  };
  const fn = Object.assign(
    vi.fn(async () => {
      if (fail) throw new Error("boom");
      return result;
    }),
    { destroy: vi.fn() },
  );
  const app = proxy();
  const headers = proxy();
  const py = {
    globals: { get: (name: string) => (name === "handle_js_request" ? fn : app) },
    toPy: () => headers,
  } as unknown as PyodideAPI;
  return { py, created: [fn, app, headers], result };
}

describe("callApp (m8 : proxies Pyodide détruits)", () => {
  it("détruit chaque proxy créé pour la requête", async () => {
    const { py, created, result } = fakePy(false);
    await expect(callApp(py, req)).resolves.toEqual([200, [], new Uint8Array(), false]);
    for (const p of [...created, result]) expect(p.destroy).toHaveBeenCalledOnce();
  });

  it("les détruit aussi quand Python lève une erreur", async () => {
    const { py, created } = fakePy(true);
    await expect(callApp(py, req)).rejects.toThrow("boom");
    for (const p of created) expect(p.destroy).toHaveBeenCalledOnce();
  });
});

describe("syncScheduler (m8 : sauvegarde différée annulée par une écriture)", () => {
  afterEach(() => vi.useRealTimers());

  it("une sauvegarde immédiate annule la sauvegarde différée en attente", async () => {
    vi.useFakeTimers();
    const sync = vi.fn(async () => {});
    const s = syncScheduler(sync, 2000);
    s.later();
    await s.now();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sync).toHaveBeenCalledOnce();
  });

  it("n'exécute jamais deux sauvegardes à la fois", async () => {
    let running = 0;
    let overlap = false;
    const sync = vi.fn(async () => {
      running += 1;
      overlap ||= running > 1;
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
    });
    const s = syncScheduler(sync, 2000);
    await Promise.all([s.now(), s.now()]);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(overlap).toBe(false);
  });
});
