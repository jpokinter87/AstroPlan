// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { HorizonPoint } from "../types/astro";
import { HorizonEditor } from "./HorizonEditor";

// jsdom n'implémente pas PointerEvent : sans lui, fireEvent perd clientX/clientY.
if (typeof window.PointerEvent === "undefined") {
  class PointerEventStub extends MouseEvent {}
  window.PointerEvent = PointerEventStub as unknown as typeof PointerEvent;
}

// Géométrie de l'éditeur (W=720, H=260, marges 42/16/14/32) avec un SVG affiché à l'échelle 1.
const clientX = (az: number) => 42 + (az / 360) * 662;
const clientY = (alt: number) => 14 + (1 - alt / 90) * 214;

function Harness({ initial, spy }: { initial: HorizonPoint[]; spy: (p: HorizonPoint[]) => void }) {
  const [points, setPoints] = useState(initial);
  return (
    <HorizonEditor
      points={points}
      minUsefulAltitudeDeg={10}
      onChange={(next) => {
        spy(next);
        setPoints(next);
      }}
    />
  );
}

describe("HorizonEditor (m7 : glisser un point au-delà de son voisin)", () => {
  it("déplace le point saisi sans toucher au voisin franchi", () => {
    const spy = vi.fn();
    const { container } = render(
      <Harness
        initial={[
          { azimuth_deg: 100, altitude_deg: 10 },
          { azimuth_deg: 120, altitude_deg: 20 },
        ]}
        spy={spy}
      />,
    );
    const svg = container.querySelector("svg")!;
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 720, height: 260, right: 720, bottom: 260, x: 0, y: 0 }) as DOMRect;

    const first = container.querySelector('circle[data-point-index="0"]')!;
    fireEvent.pointerDown(first, { button: 0, clientX: clientX(100), clientY: clientY(10) });
    fireEvent.pointerMove(svg, { clientX: clientX(130), clientY: clientY(30) });
    fireEvent.pointerMove(svg, { clientX: clientX(140), clientY: clientY(30) });
    fireEvent.pointerUp(svg, { clientX: clientX(140), clientY: clientY(30) });

    expect(spy).toHaveBeenLastCalledWith([
      { azimuth_deg: 120, altitude_deg: 20 },
      { azimuth_deg: 140, altitude_deg: 30 },
    ]);
  });
});
