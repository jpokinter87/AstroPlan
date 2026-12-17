/** Titre d'un sous-écran de Réglages, avec le retour d'un niveau (comme le bouton Android). */
export function SubHeader(props: { title: string; onBack: () => void }) {
  return (
    <header className="m-subheader">
      <button type="button" className="m-back" onClick={props.onBack} aria-label="Retour">
        ‹
      </button>
      <h1 className="m-page-title">{props.title}</h1>
    </header>
  );
}
