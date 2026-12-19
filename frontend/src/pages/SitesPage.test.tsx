// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { Site } from "../types/astro";
import { SitesPage } from "./SitesPage";

// Composants lourds (carte, canvas) sans rapport avec le tableau numérique.
vi.mock("../components/SiteMap", () => ({ SiteMap: () => null }));
vi.mock("../components/HorizonEditor", () => ({ HorizonEditor: () => null }));
vi.mock("../components/PanoramaHorizonModal", () => ({ PanoramaHorizonModal: () => null }));

const SITE: Site = {
  id: "jardin",
  name: "Jardin",
  latitude_deg: 45.76,
  longitude_deg: 4.84,
  elevation_m: 200,
  timezone: "Europe/Paris",
  bortle_class: 5,
  min_useful_altitude_deg: 20,
  horizon_points: [
    { azimuth_deg: 0, altitude_deg: 15 },
    { azimuth_deg: 90, altitude_deg: 20 },
  ],
  is_default: true,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SitesPage — tableau des points d'horizon", () => {
  it("garde le focus dans le champ Azimut pendant la frappe d'un nombre à plusieurs chiffres (audit M6)", () => {
    render(<SitesPage sites={[SITE]} onRefresh={async () => {}} onRefreshRigs={async () => {}} />);
    fireEvent.click(screen.getByText(/Tableau des points d'horizon/));
    const input = screen.getByDisplayValue("90") as HTMLInputElement;
    input.focus();
    for (const text of ["1", "18", "180"]) {
      fireEvent.change(input, { target: { value: text } });
      expect(input.isConnected).toBe(true);
      expect(document.activeElement).toBe(input);
    }
    expect(input.value).toBe("180");
  });
});

describe("SitesPage — export .hrz (I3)", () => {
  it("affiche l'échec de l'export au lieu d'un rejet non géré", async () => {
    vi.spyOn(api, "exportHrz").mockRejectedValue(new Error("Export impossible"));
    render(<SitesPage sites={[SITE]} onRefresh={async () => {}} onRefreshRigs={async () => {}} />);
    fireEvent.click(screen.getByText("Exporter .hrz"));
    expect(await screen.findByText(/Export impossible/)).toBeTruthy();
  });
});
