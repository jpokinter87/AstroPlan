import type { Site } from "@shared/types/astro";
import { SKY_LEVEL_LABELS, skyLevelForBortle } from "@shared/utils/format";
import { SubHeader } from "./SubHeader";

export function SitesScreen(props: {
  sites: Site[];
  onOpen: (siteId: string) => void;
  onBack: () => void;
}) {
  return (
    <section className="m-page">
      <SubHeader title="Sites" onBack={props.onBack} />
      <ul className="m-list">
        {props.sites.map((s) => (
          <li key={s.id}>
            <button type="button" className="m-list-item" onClick={() => props.onOpen(s.id)}>
              <span>
                <strong>{s.name}</strong>
                {s.is_default && <span className="m-badge">Défaut</span>}
              </span>
              <span className="m-muted">
                {s.latitude_deg.toFixed(3)}°, {s.longitude_deg.toFixed(3)}° ·{" "}
                {SKY_LEVEL_LABELS[skyLevelForBortle(s.bortle_class)]} ·{" "}
                {s.horizon_points.length} pts d'horizon
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="m-btn m-btn-primary" onClick={() => props.onOpen("")}>
        + Nouveau site
      </button>
    </section>
  );
}
