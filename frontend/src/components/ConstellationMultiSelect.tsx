import {
  ALL_CONSTELLATIONS,
  constellationName,
  constellationsLabel,
  toggleConstellation,
} from "../utils/constellations";
import { MultiSelect } from "./MultiSelect";

/** Choix cumulable des constellations (liste vide = toutes). */
export function ConstellationMultiSelect({
  value,
  onChange,
}: {
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  return (
    <MultiSelect
      summary={constellationsLabel(value)}
      allLabel="Toutes les constellations"
      options={ALL_CONSTELLATIONS.map((c) => [c, `${constellationName(c)} (${c})`] as const)}
      value={value}
      onToggle={(c) => onChange(toggleConstellation(value, c))}
      onClear={() => onChange([])}
    />
  );
}
