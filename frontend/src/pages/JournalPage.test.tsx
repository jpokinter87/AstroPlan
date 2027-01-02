// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JournalPage } from "./JournalPage";

const api = vi.hoisted(() => ({
  listProjects: vi.fn<() => Promise<unknown[]>>(() =>
    Promise.reject(new Error("Backend injoignable")),
  ),
  searchCatalog: vi.fn(() => Promise.resolve([])),
  getTargetRequirements: vi.fn(() => Promise.reject(new Error("not found"))),
  getJournalSeasonAlerts: vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([])),
  getJournalCollections: vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([])),
}));
vi.mock("../api/client", () => ({ api }));

afterEach(cleanup);

describe("JournalPage (I3 : erreur de chargement affichée)", () => {
  it("affiche l'échec du chargement des projets au lieu d'un rejet non géré", async () => {
    render(<JournalPage sites={[]} rigs={[]} presets={null} />);
    expect(await screen.findByText(/Backend injoignable/)).toBeTruthy();
  });

  it("ouvre la modale pré-remplie lorsqu'un brouillon vient de Planifier", async () => {
    api.listProjects.mockResolvedValueOnce([]);
    const onClear = vi.fn();
    render(
      <JournalPage
        sites={[]}
        rigs={[]}
        presets={null}
        pendingDrafts={[
          {
            target_id: "M42",
            target_label: "M42 — Nébuleuse d'Orion",
            session_date: "2026-12-15",
            site_id: "s1",
            rig_id: "r1",
            filter_used: "DUAL_HA_OIII",
            duration_minutes: 120,
          },
        ]}
        onClearPendingDrafts={onClear}
      />,
    );
    expect(await screen.findByText(/Enregistrer une séance — M42 — Nébuleuse d'Orion/)).toBeTruthy();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("affiche l'alerte fin de saison et permet d'épingler vers Planifier", async () => {
    api.listProjects.mockResolvedValueOnce([
      {
        target_id: "M42",
        status: "in_progress",
        goal_hours: 6,
        notes: "",
        total_minutes: 120,
        progress_pct: 33.3,
        minutes_by_filter: { DUAL_HA_OIII: 120 },
        logs: [],
      },
    ]);
    api.getJournalSeasonAlerts.mockResolvedValueOnce([
      {
        target_id: "M42",
        common_name_fr: "Nébuleuse d'Orion",
        status: "in_progress",
        remaining_hours: 4,
        urgency: "ending_this_month",
        good_months: [11, 12, 1, 2],
        best_month: 12,
        next_good_month: null,
        message_fr: "Dernier mois favorable (février) — à terminer avant mars !",
      },
    ]);
    const onPin = vi.fn();
    render(
      <JournalPage
        sites={[
          {
            id: "s1",
            name: "Lyon",
            latitude_deg: 45.76,
            longitude_deg: 4.83,
            elevation_m: 200,
            timezone: "Europe/Paris",
            bortle_class: 5,
            min_useful_altitude_deg: 20,
            horizon_points: [],
            is_default: true,
          },
        ]}
        rigs={[]}
        presets={null}
        activeSiteId="s1"
        onPinToPlanner={onPin}
      />,
    );
    expect(await screen.findByText(/Fin de saison sur vos projets En cours/)).toBeTruthy();
    const pinBtn = await screen.findByText(/Épingler pour ce soir/);
    pinBtn.click();
    expect(onPin).toHaveBeenCalledWith("M42");
  });
});
