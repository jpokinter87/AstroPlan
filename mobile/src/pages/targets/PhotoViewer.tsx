import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import {
  buildSurveyImageUrl,
  pickInitialImageSource,
  SURVEY_LABELS,
  type ImageSourceTab,
} from "@shared/components/TargetImageModal";
import type { Target, TargetReferenceImage } from "@shared/types/astro";
import { useApiImage } from "./apiImages";
import { IDENTITY } from "./photoGestures";
import { usePinchZoom } from "./usePinchZoom";
import { FitTitle } from "../../shell/FitTitle";

const SURVEY_SIZE_PX = 1280;

/** Photo HD plein écran : photo libre ou relevé du ciel, pincer pour zoomer, glisser. */
export function PhotoViewer(props: { target: Target; onClose: () => void }) {
  const { target } = props;
  const [meta, setMeta] = useState<TargetReferenceImage | null>(null);
  const [metaFailed, setMetaFailed] = useState<string | null>(null);
  const [source, setSource] = useState<ImageSourceTab>("dss2");
  const { view, setView, areaRef, handlers } = usePinchZoom();

  useEffect(() => {
    let cancelled = false;
    api
      .getTargetReferenceImage(target.id)
      .then((m) => {
        if (cancelled) return;
        setMeta(m);
        setSource(pickInitialImageSource(m));
      })
      .catch((err: unknown) => {
        if (!cancelled) setMetaFailed(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [target.id]);

  const fovDeg = Number((meta?.recommended_fov_deg ?? 0.5).toFixed(3));
  const path = !meta
    ? null
    : source === "wikimedia"
      ? meta.image_url
      : buildSurveyImageUrl(target, fovDeg, source, SURVEY_SIZE_PX);
  const image = useApiImage(path);

  const choose = (next: ImageSourceTab) => {
    setSource(next);
    setView(IDENTITY);
  };

  const panstarrsUnavailable = target.dec_deg <= -30;
  const sources: ReadonlyArray<readonly [ImageSourceTab, string, boolean]> = [
    ["wikimedia", "Photo libre", !meta?.available],
    ["panstarrs", SURVEY_LABELS.panstarrs.name, panstarrsUnavailable],
    ["legacy", SURVEY_LABELS.legacy.name, false],
    ["dss2", SURVEY_LABELS.dss2.name, false],
  ];

  let status: string | null = null;
  if (metaFailed) status = `Photo introuvable : ${metaFailed}`;
  else if (!meta) status = "Recherche de la meilleure photo libre…";
  else if (!path || image.failed)
    status = "Image indisponible (hors ligne ou zone hors couverture du relevé).";
  else if (!image.url) status = "Chargement de l'image HD…";

  return (
    <div className="m-photo" role="dialog" aria-modal="true" aria-label={`Photo HD de ${target.id}`}>
      <header className="m-subheader">
        <button type="button" className="m-back" onClick={props.onClose} aria-label="Fermer">
          ‹
        </button>
        <FitTitle>
          {target.id}
          {target.common_name_fr ? ` · ${target.common_name_fr}` : ""}
        </FitTitle>
      </header>
      <div
        ref={areaRef}
        className="m-photo-area"
        {...handlers}
      >
        {image.url && !status && (
          <img
            src={image.url}
            alt={`${target.id}${target.common_name_fr ? ` — ${target.common_name_fr}` : ""}`}
            draggable={false}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
          />
        )}
        {status && (
          <div className="m-photo-status">
            <p className="m-muted">{status}</p>
            {meta && image.failed && source !== "dss2" && (
              <button type="button" className="m-btn" onClick={() => choose("dss2")}>
                Essayer DSS2 couleur (tout le ciel)
              </button>
            )}
          </div>
        )}
      </div>
      <div className="m-photo-foot">
        <div className="m-chips" role="group" aria-label="Source de l'image">
          {sources.map(([id, label, disabled]) => (
            <button
              key={id}
              type="button"
              aria-pressed={source === id}
              disabled={disabled || !meta}
              onClick={() => choose(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="m-muted m-photo-credit">
          {source === "wikimedia" && meta?.available ? (
            <>
              Crédit : {meta.author ?? "Wikimedia Commons"}
              {meta.license ? ` · ${meta.license}` : ""}
              {meta.width && meta.height ? ` · ${meta.width} × ${meta.height} px` : ""}
            </>
          ) : (
            <>
              {source === "wikimedia" ? "Relevé du ciel libre" : SURVEY_LABELS[source].credit} ·
              champ {fovDeg.toFixed(2)}°
            </>
          )}
          {" · Pincez pour zoomer, touchez deux fois pour revenir."}
        </p>
      </div>
    </div>
  );
}
