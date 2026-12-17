import { describe, expect, it } from "vitest";
import { clampView, doubleTapView, IDENTITY, panView, pinchView } from "./photoGestures";

describe("gestes de la Photo HD", () => {
  it("écarter deux doigts zoome sans déplacer le point sous leur milieu", () => {
    const v = pinchView(IDENTITY, { x: 40, y: 0 }, { x: 80, y: 0 }, { x: 20, y: 0 }, { x: 100, y: 0 });
    expect(v.z).toBe(2);
    // Le point de l'image sous x = 60 (milieu) y reste : 60 = x + 2 × 60.
    expect(v.x).toBe(-60);
    expect(v.y).toBe(0);
  });

  it("borne le zoom entre 1 et 6", () => {
    const tiny = pinchView(IDENTITY, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(tiny.z).toBe(1);
    const huge = pinchView(IDENTITY, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 500, y: 0 });
    expect(huge.z).toBe(6);
  });

  it("ne laisse pas l'image agrandie sortir de la zone", () => {
    expect(clampView({ z: 2, x: 500, y: -500 }, 400, 300)).toEqual({ z: 2, x: 200, y: -150 });
    expect(clampView({ z: 1, x: 30, y: 30 }, 400, 300)).toEqual(IDENTITY);
  });

  it("un doigt fait glisser l'image", () => {
    expect(panView({ z: 3, x: 10, y: 0 }, { x: 0, y: 0 }, { x: 25, y: -5 })).toEqual({
      z: 3,
      x: 35,
      y: -5,
    });
  });

  it("le double toucher zoome sur le point touché puis revient à l'image entière", () => {
    const zoomed = doubleTapView(IDENTITY, { x: 100, y: -40 });
    expect(zoomed).toEqual({ z: 2.5, x: -150, y: 60 });
    expect(doubleTapView(zoomed, { x: 0, y: 0 })).toEqual(IDENTITY);
  });
});
