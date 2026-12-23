import { DIRECTIONS, MONTH_NAMES_FR } from "@shared/utils/format";
import { Chips, ConstellationChips, TypeChips } from "../../shell/Chips";
import { Sheet } from "../../shell/Sheet";
import { DEFAULT_TARGET_FILTERS, type TargetFilters } from "./filters";

/** Feuille « Plus de filtres » : type, tri, constellation, direction, mois favorable, catalogue. */
export function FiltersSheet(props: {
  filters: TargetFilters;
  onFilters: (patch: Partial<TargetFilters>) => void;
  onClose: () => void;
}) {
  const { filters, onFilters } = props;
  return (
    <Sheet title="Plus de filtres" onClose={props.onClose}>
      <TypeChips
        label="Type d'objet (cumulable)"
        value={filters.objectTypes}
        onChange={(objectTypes) => onFilters({ objectTypes })}
      />
      <Chips
        label="Trier par"
        options={[
          ["default", "Sélection AstroPlan"],
          ["moon", "Le plus loin de la Lune"],
        ]}
        value={filters.sort}
        onPick={(sort) => onFilters({ sort })}
      />
      <ConstellationChips
        value={filters.constellations}
        onChange={(constellations) => onFilters({ constellations })}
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
