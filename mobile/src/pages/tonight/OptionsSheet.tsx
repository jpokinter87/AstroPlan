import type { TwilightMode } from "@shared/types/astro";
import { Chips, TypeChips } from "../../shell/Chips";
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
      <Chips
        label="Fenêtre de la nuit"
        options={[
          ["all", "Toute la nuit"],
          ["clear", "Seulement la fenêtre dégagée"],
        ]}
        value={options.clearWindowOnly ? "clear" : "all"}
        onPick={(v) => onOptions({ clearWindowOnly: v === "clear" })}
      />
      <TypeChips
        label="Type de cible (cumulable)"
        value={options.objectTypes}
        onChange={(objectTypes) => onOptions({ objectTypes })}
      />
      <div className="m-row">
        <button
          type="button"
          className="m-btn m-grow"
          onClick={() => onOptions(withTargetCount(DEFAULT_PLAN_OPTIONS, options.targetCount))}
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
