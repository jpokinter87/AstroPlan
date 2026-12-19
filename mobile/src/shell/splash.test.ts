import { describe, expect, it } from "vitest";
import { addStep, finishSteps, formatSeconds, splashCanLeave, SPLASH_MIN_MS } from "./splash";

describe("étapes du démarrage", () => {
  it("ajoute une étape en refermant la précédente, avec un libellé lisible", () => {
    let steps = addStep([], "Démarrage", 0);
    steps = addStep(steps, "Python", 120);
    expect(steps).toEqual([
      { label: "Démarrage", startMs: 0, endMs: 120 },
      { label: "Moteur Python", startMs: 120, endMs: null },
    ]);
  });

  it("garde tel quel un libellé inconnu et ignore une étape répétée", () => {
    let steps = addStep([], "Autre chose", 0);
    steps = addStep(steps, "Autre chose", 50);
    expect(steps).toEqual([{ label: "Autre chose", startMs: 0, endMs: null }]);
  });

  it("referme la dernière étape à la fin", () => {
    const steps = finishSteps(addStep([], "Application", 900), 1500);
    expect(steps).toEqual([{ label: "Application", startMs: 900, endMs: 1500 }]);
  });

  it("écrit les secondes avec une virgule", () => {
    expect(formatSeconds(1234)).toBe("1,2 s");
  });
});

describe("sortie de l'écran de démarrage", () => {
  it("attend que le moteur soit prêt et que l'animation soit finie", () => {
    expect(splashCanLeave(false, SPLASH_MIN_MS + 1)).toBe(false);
    expect(splashCanLeave(true, SPLASH_MIN_MS - 1)).toBe(false);
    expect(splashCanLeave(true, SPLASH_MIN_MS)).toBe(true);
  });
});
