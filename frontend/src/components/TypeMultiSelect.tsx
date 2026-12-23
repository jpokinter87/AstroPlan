import type { ObjectType } from "../types/astro";
import {
  ALL_OBJECT_TYPES,
  OBJECT_TYPE_LABELS,
  objectTypesLabel,
  toggleObjectType,
} from "../utils/format";
import { MultiSelect } from "./MultiSelect";

/** Choix cumulable des types d'objet (liste vide = tous). */
export function TypeMultiSelect({
  value,
  onChange,
}: {
  value: ObjectType[];
  onChange: (types: ObjectType[]) => void;
}) {
  return (
    <MultiSelect
      summary={objectTypesLabel(value)}
      allLabel="Tous les types"
      options={ALL_OBJECT_TYPES.map((t) => [t, `${OBJECT_TYPE_LABELS[t]} (${t})`] as const)}
      value={value}
      onToggle={(t) => onChange(toggleObjectType(value, t))}
      onClear={() => onChange([])}
    />
  );
}
