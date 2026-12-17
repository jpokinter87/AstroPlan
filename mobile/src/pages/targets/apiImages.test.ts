import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTransport } from "@shared/api/transport";
import { createLimiter, fetchImageUrl, loadThumbnail } from "./apiImages";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createLimiter", () => {
  it("ne lance jamais plus de tâches que la limite", async () => {
    const run = createLimiter(2);
    const gates = [deferred(), deferred(), deferred()];
    let active = 0;
    let peak = 0;
    const done = gates.map((g) =>
      run(async () => {
        active++;
        peak = Math.max(peak, active);
        await g.promise;
        active--;
      }),
    );
    await flush();
    expect(active).toBe(2);
    gates.forEach((g) => g.resolve());
    await Promise.all(done);
    expect(peak).toBe(2);
  });

  it("abandonne une tâche annulée avant son tour", async () => {
    const run = createLimiter(1);
    const gate = deferred();
    const first = run(() => gate.promise);
    const ctrl = new AbortController();
    const task = vi.fn(async () => "x");
    const second = run(task, ctrl.signal);
    ctrl.abort();
    await expect(second).rejects.toThrow("Annulé");
    gate.resolve();
    await first;
    await flush();
    expect(task).not.toHaveBeenCalled();
  });
});

describe("images de l'API", () => {
  let created = 0;
  beforeEach(() => {
    created = 0;
    vi.stubGlobal("URL", {
      createObjectURL: () => `blob:${++created}`,
      revokeObjectURL: vi.fn(),
    });
  });
  afterEach(() => {
    setTransport(null);
    vi.unstubAllGlobals();
  });

  it("passe par le transport et rend une URL blob", async () => {
    const calls: string[] = [];
    setTransport(async (path) => {
      calls.push(path);
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    });
    await expect(fetchImageUrl("/api/catalog/M31/thumbnail")).resolves.toBe("blob:1");
    expect(calls).toEqual(["/api/catalog/M31/thumbnail"]);
  });

  it("échoue hors ligne (204) ou si l'image est vide", async () => {
    setTransport(async () => new Response(null, { status: 204 }));
    await expect(fetchImageUrl("/a")).rejects.toThrow("204");
    setTransport(async () => new Response(new Uint8Array(), { status: 200 }));
    await expect(fetchImageUrl("/b")).rejects.toThrow();
  });

  it("garde la miniature en cache, mais pas un échec", async () => {
    let calls = 0;
    let online = false;
    setTransport(async () => {
      calls++;
      return online
        ? new Response(new Uint8Array([1]), { status: 200 })
        : new Response(null, { status: 204 });
    });
    await expect(loadThumbnail("/t/NGC3718")).rejects.toThrow();
    online = true;
    await expect(loadThumbnail("/t/NGC3718")).resolves.toBe("blob:1");
    await expect(loadThumbnail("/t/NGC3718")).resolves.toBe("blob:1");
    expect(calls).toBe(2);
  });
});
