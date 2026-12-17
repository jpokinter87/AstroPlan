import type { ThemeChoice } from "@shared/utils/theme";

const THEMES: ReadonlyArray<readonly [ThemeChoice, string]> = [
  ["auto", "Auto"],
  ["night", "Nuit"],
  ["dusk", "Crépuscule"],
  ["day", "Jour"],
];

export function SettingsPage(props: {
  themeChoice: ThemeChoice;
  onThemeChange: (choice: ThemeChoice) => void;
}) {
  return (
    <section className="m-page">
      <h1 className="m-page-title">Réglages</h1>
      <h2 className="m-section-title">Thème</h2>
      <div className="m-segmented" role="group" aria-label="Thème d'affichage">
        {THEMES.map(([choice, label]) => (
          <button
            key={choice}
            type="button"
            aria-pressed={props.themeChoice === choice}
            onClick={() => props.onThemeChange(choice)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="m-muted">
        Auto suit la hauteur du Soleil au site choisi. Sites, matériel et configuration : lot 4.
      </p>
      <p className="m-muted">AstroPlan v{__APP_VERSION__}</p>
    </section>
  );
}
