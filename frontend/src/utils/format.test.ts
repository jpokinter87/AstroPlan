import { describe, expect, it } from "vitest";
import { formatCardinal, formatDecDms, formatDuration, formatRaHms } from "./format";

describe("format utils", () => {
  it("formats RA and Dec accurately", () => {
    expect(formatRaHms(15)).toBe("01h 00m 00s");
    expect(formatRaHms(83.8221)).toBe("05h 35m 17s");
    expect(formatDecDms(-5.5)).toBe("-05° 30' 00\"");
    expect(formatDecDms(41.2687)).toBe("+41° 16' 07\"");
  });

  it("formats durations in French", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(135)).toBe("2 h 15");
  });

  it("formats cardinal compass directions accurately", () => {
    expect(formatCardinal(0)).toBe("N");
    expect(formatCardinal(359)).toBe("N");
    expect(formatCardinal(56)).toBe("NE");
    expect(formatCardinal(70)).toBe("ENE");
    expect(formatCardinal(180)).toBe("S");
    expect(formatCardinal(290)).toBe("ONO");
    expect(formatCardinal(313)).toBe("NO");
  });
});
