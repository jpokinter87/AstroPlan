import { useEffect, useRef, useState } from "react";
import { api } from "@shared/api/client";
import {
  buildSurveyImageUrl,
  pickInitialImageSource,
  SURVEY_LABELS,
  type ImageSourceTab,
} from "@shared/components/TargetImageModal";
import type { Target, TargetReferenceImage } from "@shared/types/astro";
import { useApiImage } from "./apiImages";
import {
  clampView,
  doubleTapView,
  IDENTITY,
  panView,
  pinchView,
  type Point,
  type View,
} from "./photoGestures";

const SURVEY_SIZE_PX = 1280;
const DOUBLE_TAP_MS = 300;

/** Photo HD plein écran : photo libre ou relevé du ciel, pincer pour zoomer, glisser. */
export function PhotoViewer(props: { target: Target; onClose: () => void }) {
  const { target } = props;
  const [meta, setMeta] = useState<TargetReferenceImage | null>(null);
  const [metaFailed, setMetaFailed] = useState<string | null>(null);
  const [source, setSource] = useState<ImageSourceTab>("dss2");
  const [view, setView] = useState<View>(IDENTITY);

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

  // Doigts posés (relatifs au centre de la zone) et état au début du geste en cours.
  const areaRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ view: View; points: Point[] }>({ view: IDENTITY, points: [] });
  const lastTap = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  const toLocal = (e: React.PointerEvent): Point => {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const clamp = (v: View) => {
    const r = areaRef.current!.getBoundingClientRect();
    return clampView(v, r.width, r.height);
  };
  const restart = () => {
    gesture.current = { view: viewRef.current, points: [...pointers.current.values()] };
  };

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, toLocal(e));
    restart();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, toLocal(e));
    const now = [...pointers.current.values()];
    const { view: start, points } = gesture.current;
    if (now.length >= 2 && points.length >= 2) {
      setView(clamp(pinchView(start, points[0], points[1], now[0], now[1])));
    } else if (now.length === 1 && points.length === 1 && start.z > 1) {
      setView(clamp(panView(start, points[0], now[0])));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const still = p && g.points.length === 1 && Math.hypot(p.x - g.points[0].x, p.y - g.points[0].y) < 10;
    if (still && pointers.current.size === 0) {
      if (e.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
        setView((v) => clamp(doubleTapView(v, p)));
        lastTap.current = 0;
      } else {
        lastTap.current = e.timeStamp;
      }
    }
    restart();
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
        <h1 className="m-page-title">
          {target.id}
          {target.common_name_fr ? ` · ${target.common_name_fr}` : ""}
        </h1>
      </header>
      <div
        ref={areaRef}
        className="m-photo-area"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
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
