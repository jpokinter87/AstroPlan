import type { ObjectType } from "@shared/types/astro";
import {
  ALL_CONSTELLATIONS,
  constellationName,
  constellationsLabel,
  toggleConstellation,
} from "@shared/utils/constellations";
import { ALL_OBJECT_TYPES, OBJECT_TYPE_LABELS, toggleObjectType } from "@shared/utils/format";

/** Choix unique par puces (pas de `<select>` : fenêtre système blanche en Nuit). */
export function Chips<T extends string | number>(props: {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <>
      <h3 className="m-section-title">{props.label}</h3>
      <div className="m-chips" role="group" aria-label={props.label}>
        {props.options.map(([value, text]) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={props.value === value}
            onClick={() => props.onPick(value)}
          >
            {text}
          </button>
        ))}
      </div>
    </>
  );
}

/** Types d'objet cumulables : « Tous » efface le choix. */
export function TypeChips(props: {
  label: string;
  value: ObjectType[];
  onChange: (types: ObjectType[]) => void;
}) {
  return (
    <>
      <h3 className="m-section-title">{props.label}</h3>
      <div className="m-chips" role="group" aria-label={props.label}>
        <button
          type="button"
          aria-pressed={props.value.length === 0}
          onClick={() => props.onChange([])}
        >
          Tous
        </button>
        {ALL_OBJECT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={props.value.includes(t)}
            onClick={() => props.onChange(toggleObjectType(props.value, t))}
          >
            {OBJECT_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
    </>
  );
}

/** Constellations cumulables, repliées (88 puces) : le choix en cours reste lisible. */
export function ConstellationChips(props: {
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  return (
    <>
      <h3 className="m-section-title">Constellation (cumulable)</h3>
      <details className="m-details">
        <summary>{constellationsLabel(props.value)}</summary>
        <div className="m-chips" role="group" aria-label="Constellation">
          <button
            type="button"
            aria-pressed={props.value.length === 0}
            onClick={() => props.onChange([])}
          >
            Toutes
          </button>
          {ALL_CONSTELLATIONS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={props.value.includes(c)}
              onClick={() => props.onChange(toggleConstellation(props.value, c))}
            >
              {constellationName(c)}
            </button>
          ))}
        </div>
      </details>
    </>
  );
}
