import { describe, expect, it } from "vitest";
import { checkForUpdate, isNewer, pickUpdate } from "./update";

const release = (tag: string, names: string[]) => ({
  tag_name: tag,
  assets: names.map((name) => ({ name, browser_download_url: `https://dl/${name}` })),
});

describe("isNewer", () => {
  it("compare les trois nombres, pas le texte", () => {
    expect(isNewer("v0.10.0", "0.9.9")).toBe(true);
    expect(isNewer("0.47.1", "0.47.0")).toBe(true);
    expect(isNewer("v0.47.0", "0.47.0")).toBe(false);
    expect(isNewer("0.46.9", "0.47.0")).toBe(false);
    expect(isNewer("nightly", "0.47.0")).toBe(false);
  });
});

describe("pickUpdate", () => {
  it("annonce une Release plus récente qui porte un APK", () => {
    expect(pickUpdate(release("v0.48.0", ["astroplan-0.48.0.apk"]), "0.47.0")).toEqual({
      version: "0.48.0",
      apkUrl: "https://dl/astroplan-0.48.0.apk",
    });
  });

  it("ignore une Release sans APK (construction en cours) ou pas plus récente", () => {
    expect(pickUpdate(release("v0.48.0", []), "0.47.0")).toBeNull();
    expect(pickUpdate(release("v0.47.0", ["astroplan-0.47.0.apk"]), "0.47.0")).toBeNull();
    expect(pickUpdate({ message: "Not Found" }, "0.47.0")).toBeNull();
  });
});

describe("checkForUpdate", () => {
  it("reste muet hors ligne ou en cas de refus", async () => {
    const offline = () => Promise.reject(new TypeError("Failed to fetch"));
    const refused = () => Promise.resolve(new Response("{}", { status: 403 }));
    expect(await checkForUpdate("0.47.0", offline as typeof fetch)).toBeNull();
    expect(await checkForUpdate("0.47.0", refused as typeof fetch)).toBeNull();
  });

  it("lit la dernière Release", async () => {
    const ok = () => Promise.resolve(Response.json(release("v1.0.0", ["astroplan-1.0.0.apk"])));
    expect((await checkForUpdate("0.47.0", ok as typeof fetch))?.version).toBe("1.0.0");
  });
});
