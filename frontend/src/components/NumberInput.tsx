import { useEffect, useState, type InputHTMLAttributes } from "react";
import { parseNumberInput } from "../utils/format";

type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: number;
  onChange: (value: number) => void;
};

/**
 * Champ numérique contrôlé qui conserve le texte en cours de frappe.
 *
 * Un `<input type="number" value={nombre}>` alimenté par `Number(e.target.value)` réécrit le
 * champ dès qu'il est transitoirement vide ou invalide (ex. « 355. » → « 0 »), ce qui rend la
 * saisie manuelle impossible. Ici, le texte tapé reste affiché et seule une valeur valide est
 * propagée ; une modification externe (préréglage, rechargement) resynchronise le texte.
 */
export function NumberInput({ value, onChange, ...rest }: NumberInputProps) {
  const [text, setText] = useState(() => String(value));

  useEffect(() => {
    setText((prev) => (parseNumberInput(prev) === value ? prev : String(value)));
  }, [value]);

  return (
    <input
      {...rest}
      type="number"
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = parseNumberInput(raw);
        if (parsed !== null) onChange(parsed);
      }}
    />
  );
}
