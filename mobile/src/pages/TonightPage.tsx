import { formatNightLabel } from "../shell/logic";

export function TonightPage(props: { siteName: string; rigName: string; nightDate: string }) {
  return (
    <section className="m-page">
      <h1 className="m-page-title">Ce soir</h1>
      <p>
        {props.siteName || "Aucun site"} · {props.rigName || "Aucun rig"} · nuit du{" "}
        {formatNightLabel(props.nightDate)}
      </p>
      <p className="m-muted">Le programme de la nuit arrive au lot 6.</p>
    </section>
  );
}
