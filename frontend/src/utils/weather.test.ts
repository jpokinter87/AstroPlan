import { describe, expect, it } from "vitest";
import { cloudIcon, modelAgreementLevel, weatherLevel } from "./weather";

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
