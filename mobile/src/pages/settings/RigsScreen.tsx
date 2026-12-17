import type { RigWithOptics } from "@shared/types/astro";
import { SubHeader } from "./SubHeader";

export function RigsScreen(props: {
  rigs: RigWithOptics[];
  onOpen: (rigId: string) => void;
  onBack: () => void;
}) {
  return (
    <section className="m-page">
      <SubHeader title="Matériel" onBack={props.onBack} />
      <ul className="m-list">
        {props.rigs.map(({ rig, optics }) => (
          <li key={rig.id}>
            <button type="button" className="m-list-item" onClick={() => props.onOpen(rig.id)}>
              <span>
                <strong>{rig.name}</strong>
                {rig.is_default && <span className="m-badge">Défaut</span>}
              </span>
              <span className="m-muted">
                {optics.effective_focal_length_mm.toFixed(0)} mm · f/{optics.f_ratio.toFixed(1)} ·{" "}
                {optics.fov_width_deg.toFixed(2)}° × {optics.fov_height_deg.toFixed(2)}° ·{" "}
                {rig.sensor_type}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="m-btn m-btn-primary" onClick={() => props.onOpen("")}>
        + Nouveau matériel
      </button>
    </section>
  );
}
