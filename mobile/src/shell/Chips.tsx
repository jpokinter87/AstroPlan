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
