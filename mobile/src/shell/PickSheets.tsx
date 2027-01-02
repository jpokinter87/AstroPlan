import { todayIsoDate } from "@shared/utils/format";
import { formatShortDateFr } from "@shared/utils/liveNight";
import type { RigWithOptics, Site } from "@shared/types/astro";
import { Sheet } from "./Sheet";

function Choices(props: {
  items: ReadonlyArray<{ id: string; label: string }>;
  selected: string;
  onPick: (id: string) => void;
  onManage: () => void;
}) {
  return (
    <>
      <ul className="m-list">
        {props.items.map((it) => (
          <li key={it.id}>
            <button
              type="button"
              aria-pressed={it.id === props.selected}
              onClick={() => props.onPick(it.id)}
            >
              {it.label}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="m-link" onClick={props.onManage}>
        Gérer…
      </button>
    </>
  );
}

export function SiteSheet(props: {
  sites: Site[];
  selected: string;
  onPick: (id: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Site" onClose={props.onClose}>
      <Choices
        items={props.sites.map((s) => ({ id: s.id, label: s.name }))}
        selected={props.selected}
        onPick={props.onPick}
        onManage={props.onManage}
      />
    </Sheet>
  );
}

export function RigSheet(props: {
  rigs: RigWithOptics[];
  selected: string;
  onPick: (id: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Matériel" onClose={props.onClose}>
      <Choices
        items={props.rigs.map((r) => ({ id: r.rig.id, label: r.rig.name }))}
        selected={props.selected}
        onPick={props.onPick}
        onManage={props.onManage}
      />
    </Sheet>
  );
}

export function DateSheet(props: {
  nightDate: string;
  nextNewMoonDate?: string | null;
  onPick: (isoDate: string) => void;
  onClose: () => void;
}) {
  const today = todayIsoDate();
  return (
    <Sheet title="Nuit du" onClose={props.onClose}>
      <input
        className="m-input"
        type="date"
        value={props.nightDate}
        onChange={(e) => e.target.value && props.onPick(e.target.value)}
      />
      <button
        type="button"
        className="m-btn"
        disabled={props.nightDate === today}
        onClick={() => props.onPick(today)}
      >
        Cette nuit
      </button>
      {props.nextNewMoonDate && (
        <button
          type="button"
          className="m-btn"
          onClick={() => props.onPick(props.nextNewMoonDate!)}
        >
          🌑 Nouvelle Lune · {formatShortDateFr(props.nextNewMoonDate)}
        </button>
      )}
    </Sheet>
  );
}
