// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Site } from "@shared/types/astro";
import { TargetsPage } from "./TargetsPage";

const api = vi.hoisted(() => ({
  catalogTonight: vi.fn(() => new Promise(() => undefined)),
  getSeason: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("@shared/api/client", () => ({ api }));
vi.mock("./targets/Thumb", () => ({ Thumb: () => null }));

const SITE = { id: "jardin", name: "Jardin", timezone: "Europe/Paris" } as Site;

afterEach(cleanup);

describe("TargetsPage (m9)", () => {
  it("calcule le catalogue et les saisons avec le crépuscule choisi", () => {
    render(
      <TargetsPage
        site={SITE}
        rigId="r1"
        nightDate="2026-10-01"
        twilightMode="nautical"
        filters={{
          query: "",
          visibleOnly: true,
          curatedOnly: true,
          objectTypes: [],
          constellations: [],
          sort: "default",
          season: "current",
        } as never}
        onFilters={() => undefined}
        onMoreFilters={() => undefined}
        onOpen={() => undefined}
        pinnedTargetIds={[]}
      />,
    );
    expect(api.catalogTonight).toHaveBeenCalledWith(
      expect.objectContaining({ siteId: "jardin", twilightMode: "nautical" }),
    );
    expect(api.getSeason).toHaveBeenCalledWith("jardin", 2026, "nautical");
  });
});
