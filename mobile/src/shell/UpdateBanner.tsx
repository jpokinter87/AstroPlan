import type { AvailableUpdate } from "./update";

/** Annonce d'une nouvelle version ; le lien ouvre le navigateur, qui télécharge l'APK. */
export function UpdateBanner(props: { update: AvailableUpdate; onLater: () => void }) {
  return (
    <div className="m-update" role="status">
      <span>Version {props.update.version} disponible</span>
      <a className="m-btn m-btn-primary" href={props.update.apkUrl}>
        Télécharger
      </a>
      <button type="button" className="m-btn" onClick={props.onLater}>
        Plus tard
      </button>
    </div>
  );
}
