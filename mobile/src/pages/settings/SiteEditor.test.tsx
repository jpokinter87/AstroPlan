// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Site } from "@shared/types/astro";
import { SiteEditor } from "./SiteEditor";

// Natif et canvas sans rapport avec le tableau numérique.
vi.mock("@capacitor/geolocation", () => ({ Geolocation: {} }));
vi.mock("./HorizonChart", () => ({ HorizonChart: () => null }));
vi.mock("./sight/HorizonSight", () => ({ HorizonSight: () => null }));
// jsdom n'a pas ResizeObserver (titre ajusté de l'en-tête).
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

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

afterEach(cleanup);

describe("SiteEditor — tableau des points", () => {
  it("garde le focus dans le champ Azimut pendant la frappe (audit M6)", () => {
    render(
      <SiteEditor
        sites={[SITE]}
        siteId="jardin"
        onSaved={async () => {}}
        onDeleted={async () => {}}
        onBack={() => {}}
      />,
    );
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
