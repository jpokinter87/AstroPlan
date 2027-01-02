import { describe, expect, it } from "vitest";
import { parseDecInput, parseRaInput } from "./coordinates";

describe("parseRaInput et parseDecInput", () => {
  it("accepte les degrés décimaux (point ou virgule)", () => {
    expect(parseRaInput("83.822")).toBeCloseTo(83.822, 4);
    expect(parseRaInput("10,6847")).toBeCloseTo(10.6847, 4);
    expect(parseDecInput("-5.391")).toBeCloseTo(-5.391, 4);
    expect(parseDecInput("+41,2687")).toBeCloseTo(41.2687, 4);
  });

  it("convertit le sexagésimal HMS et DMS en degrés J2000", () => {
    // M42 : 05h 35m 17.3s / -05° 23' 28"
    expect(parseRaInput("05h 35m 17.3s")).toBeCloseTo(83.82208, 3);
    expect(parseRaInput("05:35:17.3")).toBeCloseTo(83.82208, 3);
    expect(parseRaInput("5 35 17.3")).toBeCloseTo(83.82208, 3);
    expect(parseDecInput('-05° 23\' 28"')).toBeCloseTo(-5.39111, 3);
    expect(parseDecInput("+41:16:09")).toBeCloseTo(41.26917, 3);
    expect(parseDecInput("-00° 30' 00\"")).toBeCloseTo(-0.5, 4);
  });

  it("rejette les valeurs hors bornes ou invalides", () => {
    expect(parseRaInput("360")).toBeNull();
    expect(parseRaInput("-1")).toBeNull();
    expect(parseRaInput("25:00:00")).toBeNull();
    expect(parseDecInput("95")).toBeNull();
    expect(parseDecInput("-91° 00' 00\"")).toBeNull();
    expect(parseDecInput("abc")).toBeNull();
  });
});
