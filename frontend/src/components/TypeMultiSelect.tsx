import { useEffect, useRef } from "react";
import type { ObjectType } from "../types/astro";
import {
  ALL_OBJECT_TYPES,
  OBJECT_TYPE_LABELS,
  objectTypesLabel,
  toggleObjectType,
} from "../utils/format";

/** Choix cumulable des types d'objet (liste vide = tous), déroulé sous le champ. */
export function TypeMultiSelect({
  value,
  onChange,
}: {
  value: ObjectType[];
  onChange: (types: ObjectType[]) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  // Un clic ailleurs dans la page referme la liste.
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  return (
    <details ref={ref} className="type-multi">
      <summary>{objectTypesLabel(value)}</summary>
      <div className="type-multi-panel">
        <label className="row">
          <input type="checkbox" checked={value.length === 0} onChange={() => onChange([])} />
          Tous les types
        </label>
        {ALL_OBJECT_TYPES.map((t) => (
          <label key={t} className="row">
            <input
              type="checkbox"
              checked={value.includes(t)}
              onChange={() => onChange(toggleObjectType(value, t))}
            />
            {OBJECT_TYPE_LABELS[t]} ({t})
          </label>
        ))}
      </div>
    </details>
  );
}
