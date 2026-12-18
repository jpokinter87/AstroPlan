import { afterEach, describe, expect, it } from "vitest";
import { setTransport } from "@shared/api/transport";
import type { NightPlan, OpticsSummary } from "@shared/types/astro";
import { skyFieldDeg, skyPreviewPath } from "@shared/utils/framing";
import { planSkyPaths, prefetchSkyImages } from "./prefetch";

const optics = { fov_width_deg: 2, fov_height_deg: 1, fov_diagonal_deg: 2.24 } as OpticsSummary;
const slot = (id: string, ra: number) => ({
  target: { id, ra_deg: ra, dec_deg: 10, major_axis_arcmin: 60 },
  framing: { effective_fov_width_deg: 3, effective_fov_height_deg: 1 },
});
const slots = [slot("M31", 10), slot("M42", 83), slot("M31", 10)] as unknown as NightPlan["slots"];

describe("planSkyPaths", () => {
  it("donne le chemin exact de l'aperçu de cadrage, sans doublon", () => {
    const s = slots[0];
    expect(planSkyPaths(slots, optics)).toEqual([
      skyPreviewPath(s.target, skyFieldDeg(s.target, s.framing, optics)),
      skyPreviewPath(slots[1].target, skyFieldDeg(slots[1].target, slots[1].framing, optics)),
    ]);
  });
});

describe("prefetchSkyImages", () => {
  afterEach(() => setTransport(null));

  it("demande chaque image une seule fois, et redemande après un échec", async () => {
    const calls: string[] = [];
    let online = false;
    setTransport(async (path) => {
      calls.push(path);
      return new Response(online ? new Uint8Array([1]) : null, { status: online ? 200 : 204 });
    });
    await prefetchSkyImages(["/a", "/b"]);
    online = true;
    await prefetchSkyImages(["/a", "/b"]);
    await prefetchSkyImages(["/a", "/b"]);
    expect(calls).toEqual(["/a", "/b", "/a", "/b"]);
  });

  it("ignore une erreur du transport", async () => {
    setTransport(async () => {
      throw new Error("hors ligne");
    });
    await expect(prefetchSkyImages(["/c"])).resolves.toBeUndefined();
  });
});
