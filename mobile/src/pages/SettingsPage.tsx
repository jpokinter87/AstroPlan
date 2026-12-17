import type { RigWithOptics, Site } from "@shared/types/astro";
import type { ThemeChoice } from "@shared/utils/theme";
import { parentView, SETTINGS_HOME, type SettingsView } from "../shell/logic";
import { ConfigScreen } from "./settings/ConfigScreen";
import { RigEditor } from "./settings/RigEditor";
import { RigsScreen } from "./settings/RigsScreen";
import { SiteEditor } from "./settings/SiteEditor";
import { SitesScreen } from "./settings/SitesScreen";

const THEMES: ReadonlyArray<readonly [ThemeChoice, string]> = [
  ["auto", "Auto"],
  ["night", "Nuit"],
  ["dusk", "Crépuscule"],
  ["day", "Jour"],
];

export function SettingsPage(props: {
  themeChoice: ThemeChoice;
  onThemeChange: (choice: ThemeChoice) => void;
  view: SettingsView;
  onView: (view: SettingsView) => void;
  sites: Site[];
  rigs: RigWithOptics[];
  /** Recharge sites et matériel (barre haute comprise) après une modification. */
  reload: (useDefaults?: boolean) => Promise<void>;
}) {
  const { view, onView } = props;
  const back = () => onView(parentView(view) ?? SETTINGS_HOME);

  if (view.screen === "sites") {
    return (
      <SitesScreen
        sites={props.sites}
        onOpen={(siteId) => onView({ screen: "site", siteId })}
        onBack={back}
      />
    );
  }
  if (view.screen === "site") {
    return (
      <SiteEditor
        sites={props.sites}
        siteId={view.siteId}
        onSaved={async (site) => {
          await props.reload();
          onView({ screen: "site", siteId: site.id });
        }}
        onDeleted={async () => {
          await props.reload();
          onView({ screen: "sites" });
        }}
        onBack={back}
      />
    );
  }
  if (view.screen === "rigs") {
    return (
      <RigsScreen
        rigs={props.rigs}
        onOpen={(rigId) => onView({ screen: "rig", rigId })}
        onBack={back}
      />
    );
  }
  if (view.screen === "rig") {
    return (
      <RigEditor
        rigs={props.rigs}
        rigId={view.rigId}
        onSaved={async (rig) => {
          await props.reload();
          onView({ screen: "rig", rigId: rig.id });
        }}
        onDeleted={async () => {
          await props.reload();
          onView({ screen: "rigs" });
        }}
        onBack={back}
      />
    );
  }
  if (view.screen === "config") {
    return <ConfigScreen reload={props.reload} onBack={back} />;
  }

  return (
    <section className="m-page">
      <h1 className="m-page-title">Réglages</h1>
      <ul className="m-list">
        <li>
          <button type="button" className="m-list-item" onClick={() => onView({ screen: "sites" })}>
            <strong>Sites</strong>
            <span className="m-muted">
              {props.sites.length} site{props.sites.length > 1 ? "s" : ""} · position, ciel, horizon
            </span>
          </button>
        </li>
        <li>
          <button type="button" className="m-list-item" onClick={() => onView({ screen: "rigs" })}>
            <strong>Matériel</strong>
            <span className="m-muted">
              {props.rigs.length} configuration{props.rigs.length > 1 ? "s" : ""} · optique,
              caméra, filtres
            </span>
          </button>
        </li>
        <li>
          <button type="button" className="m-list-item" onClick={() => onView({ screen: "config" })}>
            <strong>Configuration</strong>
            <span className="m-muted">Échanger sites et matériel avec le PC</span>
          </button>
        </li>
      </ul>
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
      <p className="m-muted">Auto suit la hauteur du Soleil au site choisi.</p>
      <p className="m-muted">AstroPlan v{__APP_VERSION__}</p>
    </section>
  );
}
