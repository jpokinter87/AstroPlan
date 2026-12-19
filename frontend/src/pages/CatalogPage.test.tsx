// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogPage } from "./CatalogPage";

const api = vi.hoisted(() => ({
  catalogTonight: vi.fn(() => Promise.reject(new Error("Backend injoignable"))),
  getSeason: vi.fn(() => new Promise(() => undefined)),
  getTargetDetail: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("../api/client", () => ({ api }));

afterEach(cleanup);

describe("CatalogPage (I3 : erreur de chargement affichée)", () => {
  it("affiche l'échec du calcul du catalogue au lieu d'un rejet non géré", async () => {
    render(
      <CatalogPage
        sites={[]}
        rigs={[]}
        activeSiteId="jardin"
        activeRigId="r1"
        activeRigAllowRotation={false}
        nightDate="2026-10-01"
        twilightMode="astronomical"
        pinnedTargetIds={[]}
        onChangeRig={() => undefined}
        onTogglePin={() => undefined}
      />,
    );
    expect(await screen.findByText(/Backend injoignable/)).toBeTruthy();
  });
});
