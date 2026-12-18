import { formatNightLabel, shiftNight } from "./logic";

export type SheetId = "site" | "rig" | "date" | "filters" | "options" | "weather" | "sessions";

export function TopBar(props: {
  siteName: string;
  rigName: string;
  nightDate: string;
  onOpen: (sheet: SheetId) => void;
  onNightChange: (isoDate: string) => void;
}) {
  return (
    <header className="m-topbar">
      <button type="button" className="m-chip" onClick={() => props.onOpen("site")}>
        📍 {props.siteName || "Aucun site"} ▾
      </button>
      <button type="button" className="m-chip" onClick={() => props.onOpen("rig")}>
        🔭 {props.rigName || "Aucun rig"} ▾
      </button>
      <div className="m-date">
        <button
          type="button"
          aria-label="Nuit précédente"
          onClick={() => props.onNightChange(shiftNight(props.nightDate, -1))}
        >
          ◂
        </button>
        <button type="button" className="m-date-label" onClick={() => props.onOpen("date")}>
          {formatNightLabel(props.nightDate)}
        </button>
        <button
          type="button"
          aria-label="Nuit suivante"
          onClick={() => props.onNightChange(shiftNight(props.nightDate, 1))}
        >
          ▸
        </button>
      </div>
    </header>
  );
}
