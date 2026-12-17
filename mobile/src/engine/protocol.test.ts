import { describe, expect, it } from "vitest";
import { toEngineRequest, toResponse } from "./protocol";

describe("protocole interface ⇄ moteur", () => {
  it("encode méthode, en-têtes et corps JSON", () => {
    const req = toEngineRequest(7, "/api/sites", {
      method: "post",
      headers: { "Content-Type": "application/json", "X-AstroPlan": "1" },
      body: JSON.stringify({ name: "Jardin" }),
    });
    expect(req).toMatchObject({ kind: "request", id: 7, method: "POST", path: "/api/sites" });
    expect(req.headers).toEqual({ "content-type": "application/json", "x-astroplan": "1" });
    expect(new TextDecoder().decode(req.body!)).toBe('{"name":"Jardin"}');
  });

  it("GET sans corps par défaut", () => {
    expect(toEngineRequest(1, "/api/health")).toMatchObject({ method: "GET", body: null });
  });

  it("refuse un corps binaire inattendu", () => {
    expect(() => toEngineRequest(1, "/x", { method: "POST", body: new Blob(["a"]) })).toThrow();
  });

  it("reconstruit une Response lisible par le client API", async () => {
    const res = toResponse(200, [["content-type", "application/json"]], new TextEncoder().encode("[1]"));
    expect(res.ok).toBe(true);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual([1]);
  });

  it("204 sans corps", () => {
    expect(toResponse(204, [], new Uint8Array()).status).toBe(204);
  });
});
