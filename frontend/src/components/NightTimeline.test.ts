import { describe, expect, it } from "vitest";
import {
  MIN_SLOT_MS,
  SNAP_STEP_MS,
  applyTimelineDrag,
  type SlotRangeMs,
} from "./NightTimeline";

const H = 60 * 60_000;
const M = 60_000;

describe("applyTimelineDrag", () => {
  const nightStart = Date.UTC(2026, 10, 29, 18, 0);
  const nightEnd = Date.UTC(2026, 10, 30, 6, 0);

  const twoSlots: SlotRangeMs[] = [
    { startMs: nightStart, endMs: nightStart + 3 * H }, // 18:00 → 21:00
    { startMs: nightStart + 3 * H + 5 * M, endMs: nightEnd }, // 21:05 → 06:00 (transition 5 min)
  ];

  it("déplace simultanément les deux sessions successives en conservant le temps de transition", () => {
    const next = applyTimelineDrag(
      twoSlots,
      { kind: "divider", leftIndex: 0 },
      32 * M, // arrondi au pas de 5 min → +30 min
      nightStart,
      nightEnd,
    );
    expect(next[0]).toEqual({ startMs: nightStart, endMs: nightStart + 3 * H + 30 * M });
    expect(next[1]).toEqual({ startMs: nightStart + 3 * H + 35 * M, endMs: nightEnd });
  });

  it("recule simultanément le séparateur en respectant la durée minimale de 15 min", () => {
    const next = applyTimelineDrag(
      twoSlots,
      { kind: "divider", leftIndex: 0 },
      -5 * H,
      nightStart,
      nightEnd,
    );
    expect(next[0].endMs - next[0].startMs).toBe(MIN_SLOT_MS);
    expect(next[1].startMs - next[0].endMs).toBe(5 * M);
    expect(next[1].endMs).toBe(nightEnd);
  });

  it("borne le déplacement vers la droite pour garder au moins 15 min à la session suivante", () => {
    const next = applyTimelineDrag(
      twoSlots,
      { kind: "divider", leftIndex: 0 },
      12 * H,
      nightStart,
      nightEnd,
    );
    expect(next[1].endMs - next[1].startMs).toBe(MIN_SLOT_MS);
    expect(next[1].startMs - next[0].endMs).toBe(5 * M);
  });

  it("n'affecte que les deux créneaux adjacents quand il y a 3 sessions", () => {
    const threeSlots: SlotRangeMs[] = [
      { startMs: nightStart, endMs: nightStart + 3 * H },
      { startMs: nightStart + 3 * H + 5 * M, endMs: nightStart + 7 * H },
      { startMs: nightStart + 7 * H + 5 * M, endMs: nightEnd },
    ];
    const next = applyTimelineDrag(
      threeSlots,
      { kind: "divider", leftIndex: 1 },
      -45 * M,
      nightStart,
      nightEnd,
    );
    expect(next[0]).toEqual(threeSlots[0]);
    expect(next[1]).toEqual({
      startMs: threeSlots[1].startMs,
      endMs: threeSlots[1].endMs - 45 * M,
    });
    expect(next[2]).toEqual({
      startMs: threeSlots[2].startMs - 45 * M,
      endMs: nightEnd,
    });
  });

  it("permet d'ajuster le début du premier créneau et la fin du dernier sans dépasser la nuit", () => {
    const shiftedStart = applyTimelineDrag(
      twoSlots,
      { kind: "start" },
      60 * M,
      nightStart,
      nightEnd,
    );
    expect(shiftedStart[0].startMs).toBe(nightStart + 60 * M);
    expect(shiftedStart[1]).toEqual(twoSlots[1]);

    const clampedStart = applyTimelineDrag(
      shiftedStart,
      { kind: "start" },
      -3 * H,
      nightStart,
      nightEnd,
    );
    expect(clampedStart[0].startMs).toBe(nightStart);

    const shiftedEnd = applyTimelineDrag(
      twoSlots,
      { kind: "end" },
      -90 * M,
      nightStart,
      nightEnd,
    );
    expect(shiftedEnd[1].endMs).toBe(nightEnd - 90 * M);
    expect(shiftedEnd[0]).toEqual(twoSlots[0]);
  });

  it("arrondit au pas de 5 minutes (SNAP_STEP_MS)", () => {
    expect(SNAP_STEP_MS).toBe(5 * M);
    const next = applyTimelineDrag(
      twoSlots,
      { kind: "divider", leftIndex: 0 },
      7 * M,
      nightStart,
      nightEnd,
    );
    expect(next[0].endMs - twoSlots[0].endMs).toBe(5 * M);
  });
});
