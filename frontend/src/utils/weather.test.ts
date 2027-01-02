import { describe, expect, it } from "vitest";
import {
  checkRigWindLimit,
  cloudIcon,
  modelAgreementLevel,
  seeingBadgeClass,
  transparencyBadgeClass,
  weatherLevel,
} from "./weather";

describe("weatherLevel (couleurs de la grille météo horaire)", () => {
  it("nuages : ≤ 30 % bon, ≤ 60 % moyen, au-delà mauvais, inconnu n/d", () => {
    expect(weatherLevel("cloud", 30)).toBe("good");
    expect(weatherLevel("cloud", 31)).toBe("mid");
    expect(weatherLevel("cloud", 61)).toBe("bad");
    expect(weatherLevel("cloud", null)).toBe("na");
  });

  it("écart au point de rosée : < 3 °C mauvais (buée), < 5 °C moyen", () => {
    expect(weatherLevel("dew_spread", 2.9)).toBe("bad");
    expect(weatherLevel("dew_spread", 4)).toBe("mid");
    expect(weatherLevel("dew_spread", 6)).toBe("good");
  });

  it("rafales, pluie et visibilité", () => {
    expect(weatherLevel("gusts", 20)).toBe("good");
    expect(weatherLevel("gusts", 35)).toBe("mid");
    expect(weatherLevel("gusts", 50)).toBe("bad");
    expect(weatherLevel("rain", 10)).toBe("good");
    expect(weatherLevel("rain", 30)).toBe("mid");
    expect(weatherLevel("rain", 60)).toBe("bad");
    expect(weatherLevel("visibility", 20)).toBe("good");
    expect(weatherLevel("visibility", 8)).toBe("mid");
    expect(weatherLevel("visibility", 3)).toBe("bad");
  });

  it("jet-stream, AOD et poussières", () => {
    expect(weatherLevel("jet_stream", 60)).toBe("good");
    expect(weatherLevel("jet_stream", 100)).toBe("mid");
    expect(weatherLevel("jet_stream", 140)).toBe("bad");
    expect(weatherLevel("aod", 0.1)).toBe("good");
    expect(weatherLevel("aod", 0.25)).toBe("mid");
    expect(weatherLevel("aod", 0.45)).toBe("bad");
    expect(weatherLevel("dust", 10)).toBe("good");
    expect(weatherLevel("dust", 35)).toBe("mid");
    expect(weatherLevel("dust", 65)).toBe("bad");
  });

  it("rafales adaptées au seuil de vent maximal du rig", () => {
    expect(weatherLevel("gusts", 14, 20)).toBe("good");
    expect(weatherLevel("gusts", 18, 20)).toBe("mid");
    expect(weatherLevel("gusts", 22, 20)).toBe("bad");
    expect(weatherLevel("gusts", 25, null)).toBe("good");
  });
});

describe("checkRigWindLimit, seeingBadgeClass et transparencyBadgeClass", () => {
  it("détecte le dépassement par les rafales ou le vent soutenu", () => {
    expect(checkRigWindLimit(15, 28, 20)).toEqual({
      exceeded: true,
      peakKmh: 28,
      source: "gusts",
    });
    expect(checkRigWindLimit(24, null, 20)).toEqual({
      exceeded: true,
      peakKmh: 24,
      source: "wind",
    });
    expect(checkRigWindLimit(12, 18, 20).exceeded).toBe(false);
    expect(checkRigWindLimit(30, 50, null).exceeded).toBe(false);
  });

  it("choisit les classes de badges seeing et transparence", () => {
    expect(seeingBadgeClass(50)).toBe("badge-success");
    expect(seeingBadgeClass(100)).toBe("badge-warning");
    expect(seeingBadgeClass(150)).toBe("badge-danger");
    expect(transparencyBadgeClass(0.1, 10)).toBe("badge-success");
    expect(transparencyBadgeClass(0.25, 10)).toBe("badge-warning");
    expect(transparencyBadgeClass(0.1, 60)).toBe("badge-danger");
  });
});

describe("cloudIcon et modelAgreementLevel (partagés PC et mobile)", () => {
  it("icône selon la couverture moyenne", () => {
    expect(cloudIcon(null)).toBe("·");
    expect(cloudIcon(15)).toBe("☀");
    expect(cloudIcon(35)).toBe("🌤");
    expect(cloudIcon(65)).toBe("⛅");
    expect(cloudIcon(66)).toBe("☁");
  });

  it("accord des modèles : ≤ 20 fiable, ≤ 45 à confirmer, au-delà incertaine", () => {
    expect(modelAgreementLevel(20).level).toBe("success");
    expect(modelAgreementLevel(45).label).toBe("Prévision à confirmer");
    expect(modelAgreementLevel(46).level).toBe("danger");
  });
});
