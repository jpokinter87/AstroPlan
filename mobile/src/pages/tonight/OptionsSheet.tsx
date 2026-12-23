import type { TwilightMode } from "@shared/types/astro";
import { Chips, ConstellationChips, TypeChips } from "../../shell/Chips";
import { Sheet } from "../../shell/Sheet";
import { DEFAULT_PLAN_OPTIONS, withTargetCount, type PlanOptions } from "./plan";

/** Feuille « Options » du programme : chaque choix relance le calcul. */
export function OptionsSheet(props: {
  options: PlanOptions;
  onOptions: (patch: Partial<PlanOptions>) => void;
  onClose: () => void;
}) {
  const { options, onOptions } = props;
  return (
    <Sheet title="Options du programme" onClose={props.onClose}>
      <Chips
        label="Durée minimale par cible"
        options={[30, 45, 60, 90, 120, 180].map((m) => [m, `${m} min`] as const)}
        value={options.minSlotMinutes}
        onPick={(minSlotMinutes) => onOptions({ minSlotMinutes })}
      />
      <Chips
        label="Transition entre deux cibles"
        options={[0, 5, 10, 15].map((m) => [m, `${m} min`] as const)}
        value={options.transitionMinutes}
        onPick={(transitionMinutes) => onOptions({ transitionMinutes })}
      />
      <Chips<TwilightMode>
        label="Début et fin de la nuit"
        options={[
          ["astronomical", "Astronomique (−18°)"],
          ["nautical", "Nautique (−12°)"],
          ["civil", "Civil (−6°)"],
        ]}
        value={options.twilightMode}
        onPick={(twilightMode) => onOptions({ twilightMode })}
      />
      <Chips
        label="Mosaïques"
        options={[
          ["yes", "Autorisées"],
          ["no", "Non"],
        ]}
        value={options.allowMosaics ? "yes" : "no"}
        onPick={(v) => onOptions({ allowMosaics: v === "yes" })}
      />
      <Chips
        label="Projets terminés"
        options={[
          ["show", "Proposés"],
          ["hide", "Masqués"],
        ]}
        value={options.excludeCompleted ? "hide" : "show"}
        onPick={(v) => onOptions({ excludeCompleted: v === "hide" })}
      />
      <TypeChips
        label="Type de cible (cumulable)"
        value={options.objectTypes}
        onChange={(objectTypes) => onOptions({ objectTypes })}
      />
      <Chips
        label="Distance à la Lune"
        options={[
          ["any", "Indifférente"],
          ["far", "Le plus loin possible"],
        ]}
        value={options.farFromMoon ? "far" : "any"}
        onPick={(v) => onOptions({ farFromMoon: v === "far" })}
      />
      <Chips
        label="Temps de pose conseillé"
        options={[
          ["any", "Indifférent"],
          ["fit", "Réalisable dans la nuit"],
        ]}
        value={options.fitExposure ? "fit" : "any"}
        onPick={(v) => onOptions({ fitExposure: v === "fit" })}
      />
      <ConstellationChips
        value={options.constellations}
        onChange={(constellations) => onOptions({ constellations })}
      />
      <div className="m-row">
        <button
          type="button"
          className="m-btn m-grow"
          onClick={() =>
            onOptions({
              ...withTargetCount(DEFAULT_PLAN_OPTIONS, options.targetCount),
              clearWindowOnly: options.clearWindowOnly, // réglée hors de la feuille
            })
          }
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
