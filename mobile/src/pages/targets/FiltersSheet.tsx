import type { ObjectType } from "@shared/types/astro";
import { DIRECTIONS, MONTH_NAMES_FR, OBJECT_TYPE_LABELS } from "@shared/utils/format";
import { Sheet } from "../../shell/Sheet";
import { DEFAULT_TARGET_FILTERS, type TargetFilters } from "./filters";

const TYPES = Object.keys(OBJECT_TYPE_LABELS) as ObjectType[];

function Chips<T extends string | number>(props: {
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

/** Feuille « Plus de filtres » : type, direction, mois favorable, catalogue. */
export function FiltersSheet(props: {
  filters: TargetFilters;
  onFilters: (patch: Partial<TargetFilters>) => void;
  onClose: () => void;
}) {
  const { filters, onFilters } = props;
  return (
    <Sheet title="Plus de filtres" onClose={props.onClose}>
      <Chips
        label="Type d'objet"
        options={[["all", "Tous"], ...TYPES.map((t) => [t, OBJECT_TYPE_LABELS[t]] as const)]}
        value={filters.objectType}
        onPick={(objectType) => onFilters({ objectType })}
      />
      <Chips
        label="Plus haute vers"
        options={[["all", "Toutes"], ...DIRECTIONS.map((d) => [d, d] as const)]}
        value={filters.direction}
        onPick={(direction) => onFilters({ direction })}
      />
      <Chips<TargetFilters["season"]>
        label="Favorable en"
        options={[
          ["all", "Tous les mois"],
          ["current", "Ce mois-ci"],
          ...MONTH_NAMES_FR.map((name, i) => [i + 1, name] as const),
        ]}
        value={filters.season}
        onPick={(season) => onFilters({ season })}
      />
      <Chips
        label="Catalogue"
        options={[
          ["curated", "Sélection astrophoto"],
          ["full", "Tout le catalogue"],
        ]}
        value={filters.curatedOnly ? "curated" : "full"}
        onPick={(v) => onFilters({ curatedOnly: v === "curated" })}
      />
      <p className="m-muted">
        La recherche porte toujours sur tout le catalogue, objets Stellarium hors sélection
        compris : épinglez-les pour les planifier.
      </p>
      <div className="m-row">
        <button
          type="button"
          className="m-btn m-grow"
          onClick={() => {
            const { query, visibleOnly, beginnerOnly, skyFitOnly } = filters;
            onFilters({ ...DEFAULT_TARGET_FILTERS, query, visibleOnly, beginnerOnly, skyFitOnly });
          }}
        >
          Réinitialiser
        </button>
        <button type="button" className="m-btn m-btn-primary m-grow" onClick={props.onClose}>
          Terminé
        </button>
      </div>
    </Sheet>
  );
}
