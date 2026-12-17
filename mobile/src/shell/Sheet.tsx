import type { ReactNode } from "react";

/** Feuille montant du bas ; un appui sur le fond la ferme. */
export function Sheet(props: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="m-sheet-backdrop" onClick={props.onClose}>
      <section
        className="m-sheet"
        role="dialog"
        aria-label={props.title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="m-sheet-title">{props.title}</h2>
        {props.children}
      </section>
    </div>
  );
}
