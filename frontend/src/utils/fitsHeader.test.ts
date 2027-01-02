import { describe, expect, it } from "vitest";
import { extractFitsHeaderText, isFitsFilename, readFitsHeadersFromFiles } from "./fitsHeader";

function padCard(text: string): string {
  return text.padEnd(80, " ").slice(0, 80);
}

function encodeAscii(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

describe("isFitsFilename", () => {
  it("reconnaît .fit, .fits et .fts sans tenir compte de la casse", () => {
    expect(isFitsFilename("Light_M42.fit")).toBe(true);
    expect(isFitsFilename("Stacked_M31.FITS")).toBe(true);
    expect(isFitsFilename("frame.fts")).toBe(true);
    expect(isFitsFilename("image.jpg")).toBe(false);
    expect(isFitsFilename("notes.txt")).toBe(false);
  });
});

describe("extractFitsHeaderText", () => {
  it("s'arrête à la carte END et ignore les octets de pixels qui suivent", () => {
    const headerStr =
      padCard("SIMPLE  =                    T") +
      padCard("OBJECT  = 'M 42    '") +
      padCard("EXPTIME =                 60.0") +
      padCard("END");
    const fakePixels = "X".repeat(4000);
    const extracted = extractFitsHeaderText(encodeAscii(headerStr + fakePixels));
    expect(extracted).not.toBeNull();
    expect(extracted).toContain("OBJECT  = 'M 42    '");
    expect(extracted).toContain("END");
    expect(extracted).not.toContain("XXXX");
    expect(extracted?.length).toBe(4 * 80);
  });

  it("retourne null pour un fichier non FITS", () => {
    expect(extractFitsHeaderText(encodeAscii("PNG image data not fits"))).toBeNull();
  });
});

describe("readFitsHeadersFromFiles", () => {
  it("ne lit que les fichiers FITS et compte les fichiers ignorés", async () => {
    const validHeader = padCard("SIMPLE  =                    T") + padCard("END");
    const f1 = new File([validHeader], "Light_M31.fit");
    const f2 = new File(["hello"], "readme.txt");
    const res = await readFitsHeadersFromFiles([f1, f2]);
    expect(res.skippedNonFits).toBe(1);
    expect(res.headers).toHaveLength(1);
    expect(res.headers[0].filename).toBe("Light_M31.fit");
    expect(res.headers[0].header_text).toContain("SIMPLE");
  });
});
