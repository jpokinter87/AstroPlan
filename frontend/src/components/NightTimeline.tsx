import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { NightBounds, PlannedSlot } from "../types/astro";
import { formatDuration, formatLocalTime } from "../utils/format";

export interface SlotRangeMs {
  startMs: number;
  endMs: number;
}

export interface SlotTimeRange {
  start_utc: string;
  end_utc: string;
}

export type DragHandle =
  | { kind: "divider"; leftIndex: number }
  | { kind: "start" }
  | { kind: "end" };

export const MIN_SLOT_MS = 15 * 60_000;
export const SNAP_STEP_MS = 5 * 60_000;

/**
 * Calcule les nouvelles bornes temporelles des créneaux lors du déplacement
 * d'un séparateur entre deux sessions successives (qui modifie les deux
 * simultanément en conservant le temps de transition) ou d'une borne externe.
 */
export function applyTimelineDrag(
  initialRanges: SlotRangeMs[],
  handle: DragHandle,
  deltaMs: number,
  nightStartMs: number,
  nightEndMs: number,
  snapStepMs: number = SNAP_STEP_MS,
): SlotRangeMs[] {
  if (initialRanges.length === 0) return [];
  const snappedDelta =
    snapStepMs > 0 ? Math.round(deltaMs / snapStepMs) * snapStepMs : deltaMs;
  const next = initialRanges.map((r) => ({ ...r }));

  if (handle.kind === "divider") {
    const i = handle.leftIndex;
    const j = i + 1;
    if (i < 0 || j >= next.length) return next;
    const left = initialRanges[i];
    const right = initialRanges[j];
    const gapMs = Math.max(0, right.startMs - left.endMs);
    const minLeftEnd = left.startMs + MIN_SLOT_MS;
    const maxLeftEnd = right.endMs - gapMs - MIN_SLOT_MS;
    if (minLeftEnd > maxLeftEnd) return next;
    const clampedLeftEnd = Math.max(minLeftEnd, Math.min(maxLeftEnd, left.endMs + snappedDelta));
    next[i] = { startMs: left.startMs, endMs: clampedLeftEnd };
    next[j] = { startMs: clampedLeftEnd + gapMs, endMs: right.endMs };
    return next;
  }

  if (handle.kind === "start") {
    const first = initialRanges[0];
    const maxStart = first.endMs - MIN_SLOT_MS;
    if (nightStartMs > maxStart) return next;
    const clampedStart = Math.max(nightStartMs, Math.min(maxStart, first.startMs + snappedDelta));
    next[0] = { startMs: clampedStart, endMs: first.endMs };
    return next;
  }

  const lastIdx = initialRanges.length - 1;
  const last = initialRanges[lastIdx];
  const minEnd = last.startMs + MIN_SLOT_MS;
  if (minEnd > nightEndMs) return next;
  const clampedEnd = Math.max(minEnd, Math.min(nightEndMs, last.endMs + snappedDelta));
  next[lastIdx] = { startMs: last.startMs, endMs: clampedEnd };
  return next;
}

function rangesEqual(a: SlotRangeMs[], b: SlotRangeMs[]): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => r.startMs === b[i].startMs && r.endMs === b[i].endMs)
  );
}

interface NightTimelineProps {
  nightBounds: NightBounds;
  timezone: string;
  slots: PlannedSlot[];
  onUpdateSlots?: (ranges: SlotTimeRange[]) => void | Promise<void>;
  /** Période soulignée sous les créneaux (ex. fenêtre la plus dégagée) ; ISO UTC. */
  highlight?: { start: string; end: string } | null;
  /** Instant courant (ms) pour afficher le curseur vertical « Maintenant » pendant la nuit. */
  nowMs?: number | null;
}

const SLOT_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];

interface DragState {
  handle: DragHandle;
  startClientX: number;
  trackWidth: number;
  initialRanges: SlotRangeMs[];
  pointerId: number;
}

export function NightTimeline({
  nightBounds,
  timezone,
  slots,
  onUpdateSlots,
  highlight = null,
  nowMs = null,
}: NightTimelineProps) {
  const tStart = new Date(nightBounds.night_start_utc).getTime();
  const tEnd = new Date(nightBounds.night_end_utc).getTime();
  const span = Math.max(60_000, tEnd - tStart);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const latestDraftRef = useRef<SlotRangeMs[] | null>(null);

  const [draftRanges, setDraftRanges] = useState<SlotRangeMs[] | null>(null);
  const [activeHandle, setActiveHandle] = useState<DragHandle | null>(null);

  const baseRanges: SlotRangeMs[] = slots.map((sl) => ({
    startMs: new Date(sl.start_utc).getTime(),
    endMs: new Date(sl.end_utc).getTime(),
  }));
  const activeRanges =
    draftRanges && draftRanges.length === baseRanges.length ? draftRanges : baseRanges;

  const commitRanges = (ranges: SlotRangeMs[]) => {
    if (!onUpdateSlots) return;
    setDraftRanges(ranges);
    const payload: SlotTimeRange[] = ranges.map((r) => ({
      start_utc: new Date(r.startMs).toISOString(),
      end_utc: new Date(r.endMs).toISOString(),
    }));
    void Promise.resolve(onUpdateSlots(payload)).finally(() => {
      if (!dragRef.current) setDraftRanges(null);
    });
  };

  const handlePointerDown = (handle: DragHandle) => (e: PointerEvent<HTMLDivElement>) => {
    if (!onUpdateSlots || e.button !== 0) return;
    const width = trackRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const initial = baseRanges.map((r) => ({ ...r }));
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      trackWidth: width,
      initialRanges: initial,
      pointerId: e.pointerId,
    };
    latestDraftRef.current = initial;
    setActiveHandle(handle);
    setDraftRanges(initial);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const deltaPx = e.clientX - drag.startClientX;
    const deltaMs = (deltaPx / drag.trackWidth) * span;
    const next = applyTimelineDrag(drag.initialRanges, drag.handle, deltaMs, tStart, tEnd);
    latestDraftRef.current = next;
    setDraftRanges(next);
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalRanges = latestDraftRef.current;
    dragRef.current = null;
    latestDraftRef.current = null;
    setActiveHandle(null);

    if (!cancelled && finalRanges && !rangesEqual(finalRanges, drag.initialRanges)) {
      commitRanges(finalRanges);
    } else {
      setDraftRanges(null);
    }
  };

  const handleKeyDown = (handle: DragHandle) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onUpdateSlots) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const stepMin = e.shiftKey ? 15 : 5;
    const deltaMs = (e.key === "ArrowRight" ? 1 : -1) * stepMin * 60_000;
    const next = applyTimelineDrag(baseRanges, handle, deltaMs, tStart, tEnd);
    if (!rangesEqual(next, baseRanges)) {
      commitRanges(next);
    }
  };

  const pctOf = (ms: number) => Math.max(0, Math.min(100, ((ms - tStart) / span) * 100));

  const isHandleActive = (h: DragHandle): boolean => {
    if (!activeHandle || activeHandle.kind !== h.kind) return false;
    return h.kind !== "divider" || (activeHandle.kind === "divider" && activeHandle.leftIndex === h.leftIndex);
  };

  const formatMs = (ms: number) => formatLocalTime(new Date(ms).toISOString(), timezone);

  const dragTooltip = (() => {
    if (!activeHandle || activeRanges.length === 0) return null;
    if (activeHandle.kind === "divider") {
      const l = activeRanges[activeHandle.leftIndex];
      const r = activeRanges[activeHandle.leftIndex + 1];
      if (!l || !r) return null;
      const midPct = pctOf((l.endMs + r.startMs) / 2);
      const label =
        l.endMs === r.startMs
          ? formatMs(l.endMs)
          : `${formatMs(l.endMs)} · ${formatMs(r.startMs)}`;
      return { leftPct: midPct, label };
    }
    if (activeHandle.kind === "start") {
      return { leftPct: pctOf(activeRanges[0].startMs), label: formatMs(activeRanges[0].startMs) };
    }
    const last = activeRanges[activeRanges.length - 1];
    return { leftPct: pctOf(last.endMs), label: formatMs(last.endMs) };
  })();

  const interactive = Boolean(onUpdateSlots && slots.length > 0);

  return (
    <div className="col" style={{ gap: "0.5rem" }}>
      <div className={`timeline-shell${activeHandle ? " is-dragging" : ""}`}>
        {dragTooltip && (
          <div
            className="timeline-drag-pill mono"
            style={{ left: `${Math.max(6, Math.min(94, dragTooltip.leftPct))}%` }}
          >
            {dragTooltip.label}
          </div>
        )}

        <div ref={trackRef} className="timeline-track">
          {highlight && (
            <div
              className="timeline-highlight"
              style={{
                left: `${Math.max(0, pctOf(Date.parse(highlight.start)))}%`,
                right: `${Math.max(0, 100 - pctOf(Date.parse(highlight.end)))}%`,
              }}
            />
          )}
          {slots.map((slot, idx) => {
            const range = activeRanges[idx];
            const left = ((range.startMs - tStart) / span) * 100;
            const width = ((range.endMs - range.startMs) / span) * 100;
            const durationMin = Math.round((range.endMs - range.startMs) / 60_000);
            const col = SLOT_COLORS[idx % SLOT_COLORS.length];
            return (
              <div
                key={`${slot.target.id}-${idx}`}
                className="timeline-slot"
                title={`${slot.target.id} (${formatMs(range.startMs)} → ${formatMs(range.endMs)})`}
                style={{
                  left: `${Math.max(0, left)}%`,
                  width: `${Math.max(2, Math.min(100 - Math.max(0, left), width))}%`,
                  background: col,
                }}
              >
                {slot.target.id} · {formatDuration(durationMin)}
                {slot.meridian_flip_in_slot ? " ◆" : ""}
              </div>
            );
          })}
          {nowMs !== null && nowMs >= tStart && nowMs <= tEnd && (
            <div
              className="timeline-now"
              style={{ left: `${pctOf(nowMs)}%` }}
              title={`Maintenant (${formatMs(nowMs)})`}
            />
          )}
        </div>

        {/* Poignées de redimensionnement : bords externes + séparateurs entre sessions */}
        {interactive && (
          <>
            <div
              role="slider"
              tabIndex={0}
              aria-label={`Début de ${slots[0].target.id} (${formatMs(activeRanges[0].startMs)})`}
              aria-valuemin={tStart}
              aria-valuemax={activeRanges[0].endMs - MIN_SLOT_MS}
              aria-valuenow={activeRanges[0].startMs}
              title={`Glisser pour ajuster le début de ${slots[0].target.id} (${formatMs(activeRanges[0].startMs)})`}
              className={`timeline-handle timeline-handle-edge${isHandleActive({ kind: "start" }) ? " active" : ""}`}
              style={{ left: `${pctOf(activeRanges[0].startMs)}%` }}
              onPointerDown={handlePointerDown({ kind: "start" })}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishDrag(e, false)}
              onPointerCancel={(e) => finishDrag(e, true)}
              onKeyDown={handleKeyDown({ kind: "start" })}
            >
              <span className="timeline-edge-bar" />
            </div>

            {slots.slice(0, -1).map((slot, idx) => {
              const nextSlot = slots[idx + 1];
              const leftRange = activeRanges[idx];
              const rightRange = activeRanges[idx + 1];
              const midPct = pctOf((leftRange.endMs + rightRange.startMs) / 2);
              const handle: DragHandle = { kind: "divider", leftIndex: idx };
              return (
                <div
                  key={`div-${slot.target.id}-${nextSlot.target.id}-${idx}`}
                  role="slider"
                  tabIndex={0}
                  aria-label={`Transition ${slot.target.id} → ${nextSlot.target.id} (${formatMs(leftRange.endMs)} / ${formatMs(rightRange.startMs)})`}
                  aria-valuemin={leftRange.startMs + MIN_SLOT_MS}
                  aria-valuemax={rightRange.endMs - MIN_SLOT_MS}
                  aria-valuenow={leftRange.endMs}
                  title={`Glisser pour déplacer la transition ${slot.target.id} → ${nextSlot.target.id} (${formatMs(leftRange.endMs)} → ${formatMs(rightRange.startMs)})`}
                  className={`timeline-handle timeline-handle-divider${isHandleActive(handle) ? " active" : ""}`}
                  style={{ left: `${midPct}%` }}
                  onPointerDown={handlePointerDown(handle)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={(e) => finishDrag(e, false)}
                  onPointerCancel={(e) => finishDrag(e, true)}
                  onKeyDown={handleKeyDown(handle)}
                >
                  <span className="timeline-divider-grip" />
                </div>
              );
            })}

            <div
              role="slider"
              tabIndex={0}
              aria-label={`Fin de ${slots[slots.length - 1].target.id} (${formatMs(activeRanges[activeRanges.length - 1].endMs)})`}
              aria-valuemin={activeRanges[activeRanges.length - 1].startMs + MIN_SLOT_MS}
              aria-valuemax={tEnd}
              aria-valuenow={activeRanges[activeRanges.length - 1].endMs}
              title={`Glisser pour ajuster la fin de ${slots[slots.length - 1].target.id} (${formatMs(activeRanges[activeRanges.length - 1].endMs)})`}
              className={`timeline-handle timeline-handle-edge${isHandleActive({ kind: "end" }) ? " active" : ""}`}
              style={{ left: `${pctOf(activeRanges[activeRanges.length - 1].endMs)}%` }}
              onPointerDown={handlePointerDown({ kind: "end" })}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishDrag(e, false)}
              onPointerCancel={(e) => finishDrag(e, true)}
              onKeyDown={handleKeyDown({ kind: "end" })}
            >
              <span className="timeline-edge-bar" />
            </div>
          </>
        )}
      </div>

      <div className="row muted mono" style={{ justifyContent: "space-between", fontSize: "0.78rem" }}>
        <span>Début nuit : {formatLocalTime(nightBounds.night_start_utc, timezone)}</span>
        <span>
          Durée utile : {formatDuration(nightBounds.duration_minutes)}
          {interactive
            ? slots.length > 1
              ? " · Glissez les séparateurs ou les bords pour ajuster"
              : " · Glissez les bords pour ajuster la plage"
            : ""}
        </span>
        <span>Fin nuit : {formatLocalTime(nightBounds.night_end_utc, timezone)}</span>
      </div>
    </div>
  );
}
