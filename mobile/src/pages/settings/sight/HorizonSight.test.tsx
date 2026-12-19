// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pointing } from "./pointing";
import type { OrientationSource } from "./useOrientation";
import { HorizonSight } from "./HorizonSight";

// Capteur simulé : on pousse les lectures et on change de source à la main.
type Orientation = { source: OrientationSource; live: boolean };
const orient = vi.hoisted(() => ({
  cb: null as ((p: Pointing, t: number) => void) | null,
  set: null as ((o: Orientation) => void) | null,
}));
vi.mock("./useOrientation", async () => {
  const { useState } = await import("react");
  return {
    useOrientation: (cb: (p: Pointing, t: number) => void) => {
      orient.cb = cb;
      const [o, set] = useState<Orientation>({ source: "gyro", live: true });
      orient.set = set;
      return o;
    },
  };
});
vi.mock("@capacitor/geolocation", () => ({
  Geolocation: { getCurrentPosition: () => new Promise(() => undefined) },
}));
vi.mock("../../../shell/systemBars", () => ({ hideSystemBars: () => undefined, applySystemBars: () => undefined }));

const P: Pointing = { azDeg: 10, altDeg: 5 };
const read = (t: number) => act(() => orient.cb!(P, t));
const switchSourceTo = (source: OrientationSource) => act(() => orient.set!({ source, live: true }));
const switchSource = () => switchSourceTo("compass-sensor");

beforeEach(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: () => new Promise(() => undefined) },
  });
});
afterEach(cleanup);

function show() {
  render(<HorizonSight latDeg={45.76} lonDeg={4.84} onDone={() => undefined} onCancel={() => undefined} />);
  read(performance.now());
  switchSourceTo("gyro"); // simple nouveau rendu : le bouton Caler voit la première lecture
}

function calibrate() {
  fireEvent.click(screen.getByText("Caler"));
  read(performance.now());
  read(performance.now() + 5000);
}

describe("HorizonSight (I4 : changement de capteur en pleine action)", () => {
  it("une visée de calage commencée avec l'ancien capteur ne cale pas l'azimut", () => {
    show();
    fireEvent.click(screen.getByText("Caler"));
    read(performance.now());
    switchSource();
    read(performance.now() + 5000); // fin de la visée commencée avant le changement
    expect(screen.queryByText("● Démarrer le tracé")).toBeNull();
    expect(screen.getByText("Capteur changé : recalez l'azimut.")).toBeTruthy();
  });

  it("un tracé en cours est arrêté : il ne reprend pas tout seul après le recalage", () => {
    show();
    calibrate();
    fireEvent.click(screen.getByText("● Démarrer le tracé"));
    switchSource();
    calibrate();
    expect(screen.getByText("● Démarrer le tracé")).toBeTruthy();
    expect(screen.queryByText("■ Arrêter le tracé")).toBeNull();
  });
});
