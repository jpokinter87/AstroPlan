import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import { setTransport } from "./transport";

afterEach(() => {
  setTransport(null);
  vi.unstubAllGlobals();
});

describe("transport injectable", () => {
  it("passe par fetch par défaut", async () => {
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await api.listSites();
    expect(fetchMock).toHaveBeenCalledWith("/api/sites", expect.anything());
  });

  it("utilise le transport injecté, en-têtes compris", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const calls: [string, RequestInit | undefined][] = [];
    setTransport(async (path, init) => {
      calls.push([path, init]);
      return new Response(JSON.stringify([{ id: "a" }]), { status: 200 });
    });
    const sites = await api.listSites();
    expect(sites).toEqual([{ id: "a" }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls[0][0]).toBe("/api/sites");
    expect((calls[0][1]?.headers as Record<string, string>)["X-AstroPlan"]).toBe("1");
  });

  it("remonte le détail d'erreur renvoyé par le transport", async () => {
    setTransport(async () => new Response(JSON.stringify({ detail: "Site introuvable." }), {
      status: 404,
    }));
    await expect(api.listSites()).rejects.toThrow("Site introuvable.");
  });
});
