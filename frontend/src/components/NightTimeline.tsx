import type { NightBounds, PlannedSlot } from "../types/astro";
import { formatDuration, formatLocalTime } from "../utils/format";

interface NightTimelineProps {
  nightBounds: NightBounds;
  timezone: string;
  slots: PlannedSlot[];
  onShiftSlot?: (index: number, edge: "start" | "end", deltaMinutes: number) => void;
}

const SLOT_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];

export function NightTimeline({
  nightBounds,
  timezone,
  slots,
  onShiftSlot,
}: NightTimelineProps) {
  const tStart = new Date(nightBounds.night_start_utc).getTime();
  const tEnd = new Date(nightBounds.night_end_utc).getTime();
  const span = Math.max(60_000, tEnd - tStart);

  return (
    <div className="col" style={{ gap: "0.5rem" }}>
      <div
        style={{
          position: "relative",
          height: 46,
          background: "var(--chart-bg)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          overflow: "hidden",
        }}
      >
        {slots.map((slot, idx) => {
          const left = ((new Date(slot.start_utc).getTime() - tStart) / span) * 100;
          const width = ((new Date(slot.end_utc).getTime() - new Date(slot.start_utc).getTime()) / span) * 100;
          const col = SLOT_COLORS[idx % SLOT_COLORS.length];
          return (
            <div
              key={`${slot.target.id}-${idx}`}
              title={`${slot.target.id} (${formatLocalTime(slot.start_utc, timezone)} → ${formatLocalTime(slot.end_utc, timezone)})`}
              style={{
                position: "absolute",
                top: 4,
                bottom: 4,
                left: `${Math.max(0, left)}%`,
                width: `${Math.max(2, Math.min(100 - left, width))}%`,
                background: col,
                color: "var(--accent-contrast)",
                borderRadius: 7,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0 0.45rem",
                fontWeight: 700,
                fontSize: "0.8rem",
                overflow: "hidden",
                whiteSpace: "nowrap",
              }}
            >
              {slot.target.id} · {formatDuration(slot.duration_minutes)}
              {slot.meridian_flip_in_slot ? " ◆" : ""}
            </div>
          );
        })}
      </div>

      <div className="row muted mono" style={{ justifyContent: "space-between", fontSize: "0.78rem" }}>
        <span>Début nuit : {formatLocalTime(nightBounds.night_start_utc, timezone)}</span>
        <span>Durée utile : {formatDuration(nightBounds.duration_minutes)}</span>
        <span>Fin nuit : {formatLocalTime(nightBounds.night_end_utc, timezone)}</span>
      </div>

      {onShiftSlot && slots.length > 0 && (
        <div className="row" style={{ gap: "0.75rem" }}>
          {slots.map((slot, idx) => (
            <div
              key={`${slot.target.id}-ctrl-${idx}`}
              className="row"
              style={{
                background: "var(--bg)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: "0.3rem 0.55rem",
                fontSize: "0.78rem",
              }}
            >
              <strong style={{ color: SLOT_COLORS[idx % SLOT_COLORS.length] }}>
                {slot.target.id}
              </strong>
              <span className="muted">Début:</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onShiftSlot(idx, "start", -15)}
              >
                -15m
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onShiftSlot(idx, "start", 15)}
              >
                +15m
              </button>
              <span className="muted">Fin:</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onShiftSlot(idx, "end", -15)}
              >
                -15m
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onShiftSlot(idx, "end", 15)}
              >
                +15m
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
