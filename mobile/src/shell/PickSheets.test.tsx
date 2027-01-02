// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIsoDate } from "@shared/utils/format";
import { DateSheet } from "./PickSheets";

afterEach(cleanup);

describe("DateSheet (Lot M1)", () => {
  it("affiche le raccourci Nouvelle Lune et sélectionne sa date", () => {
    const onPick = vi.fn();
    render(
      <DateSheet
        nightDate="2027-01-02"
        nextNewMoonDate="2027-01-07"
        onPick={onPick}
        onClose={() => undefined}
      />,
    );

    const nmBtn = screen.getByRole("button", { name: /Nouvelle Lune/i });
    expect(nmBtn.textContent).toContain("7 janv. 2027");
    fireEvent.click(nmBtn);
    expect(onPick).toHaveBeenCalledWith("2027-01-07");
  });

  it("désactive « Cette nuit » quand on est déjà sur la date du jour", () => {
    render(
      <DateSheet
        nightDate={todayIsoDate()}
        nextNewMoonDate={null}
        onPick={() => undefined}
        onClose={() => undefined}
      />,
    );

    expect((screen.getByRole("button", { name: "Cette nuit" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: /Nouvelle Lune/i })).toBeNull();
  });
});
