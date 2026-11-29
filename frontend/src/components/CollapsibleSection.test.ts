import { afterEach, describe, expect, it, vi } from "vitest";
import { readCollapseState, writeCollapseState } from "./CollapsibleSection";

describe("CollapsibleSection storage helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retourne defaultOpen sans storageKey ou sans stockage navigateur", () => {
    expect(readCollapseState(undefined, true)).toBe(true);
    expect(readCollapseState(undefined, false)).toBe(false);
    expect(readCollapseState("planner-weather-group", false)).toBe(false);
  });

  it("mémorise et relit l'état ouvert/replié dans localStorage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });

    expect(readCollapseState("planner-weather-group", false)).toBe(false);
    writeCollapseState("planner-weather-group", true);
    expect(readCollapseState("planner-weather-group", false)).toBe(true);
    writeCollapseState("planner-weather-group", false);
    expect(readCollapseState("planner-weather-group", true)).toBe(false);
  });
});
