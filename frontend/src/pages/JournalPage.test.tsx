// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JournalPage } from "./JournalPage";

const api = vi.hoisted(() => ({
  listProjects: vi.fn(() => Promise.reject(new Error("Backend injoignable"))),
}));
vi.mock("../api/client", () => ({ api }));

afterEach(cleanup);

describe("JournalPage (I3 : erreur de chargement affichée)", () => {
  it("affiche l'échec du chargement des projets au lieu d'un rejet non géré", async () => {
    render(<JournalPage sites={[]} rigs={[]} presets={null} />);
    expect(await screen.findByText(/Backend injoignable/)).toBeTruthy();
  });
});
