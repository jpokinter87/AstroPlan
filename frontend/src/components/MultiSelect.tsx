import { useEffect, useRef } from "react";

/** Cases à cocher cumulables, déroulées sous le champ (aucune case = « tout »). */
export function MultiSelect<T extends string>({
  summary,
  allLabel,
  options,
  value,
  onToggle,
  onClear,
}: {
  summary: string;
  allLabel: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T[];
  onToggle: (option: T) => void;
  onClear: () => void;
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
      <summary>{summary}</summary>
      <div className="type-multi-panel">
        <label className="row">
          <input type="checkbox" checked={value.length === 0} onChange={onClear} />
          {allLabel}
        </label>
        {options.map(([option, label]) => (
          <label key={option} className="row">
            <input
              type="checkbox"
              checked={value.includes(option)}
              onChange={() => onToggle(option)}
            />
            {label}
          </label>
        ))}
      </div>
    </details>
  );
}
