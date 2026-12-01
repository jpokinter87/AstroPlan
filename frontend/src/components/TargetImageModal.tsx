import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { SkySurveyId, Target, TargetReferenceImage } from "../types/astro";
import { formatDecDms, formatRaHms } from "../utils/format";

export type ImageSourceTab = "wikimedia" | SkySurveyId;

const SURVEY_LABELS: Record<SkySurveyId, { name: string; credit: string }> = {
  panstarrs: {
    name: "Pan-STARRS HD",
    credit: "Pan-STARRS1 DR1 couleur via CDS Strasbourg (accès libre)",
  },
  legacy: {
    name: "Legacy Survey HD",
    credit: "DESI Legacy Imaging Surveys DR10 via CDS Strasbourg (domaine public)",
  },
  dss2: {
    name: "DSS2 couleur",
    credit: "Digitized Sky Survey 2 via CDS Strasbourg (accès libre, 100 % du ciel)",
  },
};

export function pickInitialImageSource(ref: TargetReferenceImage): ImageSourceTab {
  return ref.available && ref.image_url ? "wikimedia" : ref.recommended_survey;
}

export function buildSurveyImageUrl(
  target: Pick<Target, "ra_deg" | "dec_deg">,
  fovDeg: number,
  survey: SkySurveyId,
  sizePx: number = 1280,
): string {
  const params = new URLSearchParams({
    ra_deg: target.ra_deg.toFixed(4),
    dec_deg: target.dec_deg.toFixed(4),
    fov_deg: fovDeg.toFixed(3),
    size_px: String(sizePx),
    survey,
  });
  return `/api/catalog/sky-preview?${params.toString()}`;
}

interface TargetImageModalProps {
  target: Target;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

export function TargetImageModal({ target, onClose }: TargetImageModalProps) {
  const [meta, setMeta] = useState<TargetReferenceImage | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [source, setSource] = useState<ImageSourceTab>("dss2");
  const [imgLoading, setImgLoading] = useState(true);
  const [imgError, setImgError] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    setMeta(null);
    setImgError(false);
    setImgLoading(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    api
      .getTargetReferenceImage(target.id)
      .then((res) => {
        if (cancelled) return;
        setMeta(res);
        setSource(pickInitialImageSource(res));
      })
      .catch(() => {
        if (cancelled) return;
        const fallbackFov = Math.max(0.15, Math.min(6.0, ((target.major_axis_arcmin || 15) / 60) * 2.2));
        setMeta({
          target_id: target.id,
          available: false,
          image_url: null,
          original_url: null,
          page_url: null,
          title: null,
          author: null,
          license: null,
          license_url: null,
          width: null,
          height: null,
          recommended_fov_deg: Number(fallbackFov.toFixed(3)),
          recommended_survey: target.dec_deg > -28 && fallbackFov <= 1.2 ? "panstarrs" : "dss2",
          aladin_url: `https://aladin.cds.unistra.fr/AladinLite/?target=${encodeURIComponent(`${target.ra_deg.toFixed(4)} ${target.dec_deg >= 0 ? "+" : ""}${target.dec_deg.toFixed(4)}`)}&fov=${fallbackFov.toFixed(2)}`,
          offline: true,
        });
        setSource("dss2");
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target.id, target.ra_deg, target.dec_deg, target.major_axis_arcmin]);

  // Fermeture au clavier (Échap)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Zoom roulette natif sans défiler la page derrière
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoom((prev) => {
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev * factor).toFixed(2))));
        if (next <= 1.01) {
          setPan({ x: 0, y: 0 });
          return 1;
        }
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const selectSource = (next: ImageSourceTab) => {
    if (next === source) return;
    setSource(next);
    setImgLoading(true);
    setImgError(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const adjustZoom = (factor: number) => {
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev * factor).toFixed(2))));
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
        return 1;
      }
      return next;
    });
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragOriginRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragOriginRef.current) return;
    const dx = (e.clientX - dragOriginRef.current.x) / zoom;
    const dy = (e.clientY - dragOriginRef.current.y) / zoom;
    const limit = ((zoom - 1) / (2 * zoom)) * 720;
    setPan({
      x: Math.max(-limit, Math.min(limit, dragOriginRef.current.panX + dx)),
      y: Math.max(-limit, Math.min(limit, dragOriginRef.current.panY + dy)),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragOriginRef.current = null;
  };

  const fovDeg = meta?.recommended_fov_deg ?? 0.5;
  const activeUrl =
    source === "wikimedia"
      ? meta?.image_url ?? null
      : buildSurveyImageUrl(target, fovDeg, source, 1280);
  const panstarrsUnavailable = target.dec_deg <= -30;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-box hd-modal-box col" onClick={(e) => e.stopPropagation()}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">
              Photo HD — {target.id}
              {target.common_name_fr ? ` (${target.common_name_fr})` : ""}
            </h3>
            <div className="muted mono" style={{ fontSize: "0.78rem" }}>
              AD {formatRaHms(target.ra_deg)} · Déc {formatDecDms(target.dec_deg)} ·{" "}
              {target.major_axis_arcmin.toFixed(1)}' × {target.minor_axis_arcmin.toFixed(1)}'
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Fermer
          </button>
        </div>

        {/* Sélecteur de source libre + contrôles de zoom */}
        <div className="row" style={{ justifyContent: "space-between", gap: "0.5rem" }}>
          <div className="segmented">
            <button
              type="button"
              className={source === "wikimedia" ? "active" : ""}
              disabled={loadingMeta || !meta?.available}
              title={
                meta?.available
                  ? "Photo libre de droits (Wikimedia Commons / NASA / ESA / ESO)"
                  : meta?.offline
                    ? "Mode hors ligne : recherche Wikimedia indisponible"
                    : "Aucune photo dédiée trouvée sur Wikimedia pour cet objet — utilisez un relevé HD"
              }
              onClick={() => selectSource("wikimedia")}
            >
              Photo libre {meta?.available ? "" : "(indisp.)"}
            </button>
            <button
              type="button"
              className={source === "panstarrs" ? "active" : ""}
              disabled={panstarrsUnavailable}
              title={
                panstarrsUnavailable
                  ? "Pan-STARRS1 couvre uniquement le ciel au nord de Déc −30°"
                  : "Relevé Pan-STARRS1 DR1 haute résolution (CDS Strasbourg)"
              }
              onClick={() => selectSource("panstarrs")}
            >
              Pan-STARRS HD
            </button>
            <button
              type="button"
              className={source === "legacy" ? "active" : ""}
              title="Relevé DESI Legacy Survey DR10 couleur (CDS Strasbourg)"
              onClick={() => selectSource("legacy")}
            >
              Legacy Survey HD
            </button>
            <button
              type="button"
              className={source === "dss2" ? "active" : ""}
              title="Relevé Digitized Sky Survey 2 couleur (100 % du ciel)"
              onClick={() => selectSource("dss2")}
            >
              DSS2 couleur
            </button>
          </div>

          <div className="row" style={{ gap: "0.3rem" }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => adjustZoom(1 / 1.35)}
              title="Dézoomer"
            >
              −
            </button>
            <button
              type="button"
              className="btn btn-sm mono"
              disabled={zoom <= MIN_ZOOM}
              onClick={resetZoom}
              title="Réinitialiser le zoom"
            >
              {Math.round(zoom * 100)} %
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => adjustZoom(1.35)}
              title="Zoomer"
            >
              +
            </button>
          </div>
        </div>

        {/* Zone image HD avec zoom roulette et pan */}
        <div
          ref={viewportRef}
          className={`hd-viewport${zoom > 1 ? (dragging ? " grabbing" : " grabbable") : ""}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {loadingMeta ? (
            <div className="muted">Recherche de la meilleure image libre HD…</div>
          ) : !activeUrl || imgError ? (
            <div className="col" style={{ alignItems: "center", textAlign: "center", padding: "1.5rem" }}>
              <div className="muted">
                Impossible de charger cette image (connexion hors ligne ou zone hors couverture du relevé).
              </div>
              {source !== "dss2" && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => selectSource("dss2")}
                >
                  Essayer DSS2 couleur (couverture 100 % du ciel)
                </button>
              )}
            </div>
          ) : (
            <>
              {imgLoading && <div className="hd-loading muted">Chargement de l'image HD…</div>}
              <img
                key={activeUrl}
                src={activeUrl}
                alt={`${target.id}${target.common_name_fr ? ` — ${target.common_name_fr}` : ""}`}
                draggable={false}
                className="hd-image"
                style={{
                  transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
                  opacity: imgLoading ? 0.25 : 1,
                }}
                onLoad={() => setImgLoading(false)}
                onError={() => {
                  setImgLoading(false);
                  setImgError(true);
                }}
              />
            </>
          )}
        </div>

        {/* Pied de modale : crédit / licence libre + liens plein format */}
        <div className="row" style={{ justifyContent: "space-between", fontSize: "0.8rem", gap: "0.6rem" }}>
          <div className="muted" style={{ flex: "1 1 320px" }}>
            {source === "wikimedia" && meta?.available ? (
              <>
                <strong>Crédit :</strong> {meta.author ?? "Wikimedia Commons"}
                {meta.license && (
                  <>
                    {" · "}
                    {meta.license_url ? (
                      <a href={meta.license_url} target="_blank" rel="noreferrer">
                        {meta.license}
                      </a>
                    ) : (
                      <span>{meta.license}</span>
                    )}
                  </>
                )}
                {meta.width && meta.height && (
                  <span className="mono">
                    {" "}
                    · {meta.width} × {meta.height} px
                  </span>
                )}
              </>
            ) : (
              <>
                <strong>Source :</strong>{" "}
                {source !== "wikimedia" ? SURVEY_LABELS[source].credit : "Relevé du ciel libre"}
                <span className="mono"> · Champ {fovDeg.toFixed(2)}° (1280 × 1280 px)</span>
              </>
            )}
          </div>

          <div className="row" style={{ gap: "0.4rem" }}>
            {source === "wikimedia" && meta?.original_url && (
              <a
                className="btn btn-sm btn-primary"
                href={meta.original_url}
                target="_blank"
                rel="noreferrer"
              >
                Ouvrir l'original HD ↗
              </a>
            )}
            {source === "wikimedia" && meta?.page_url && (
              <a className="btn btn-sm" href={meta.page_url} target="_blank" rel="noreferrer">
                Fiche Wikimedia ↗
              </a>
            )}
            {source !== "wikimedia" && activeUrl && (
              <a
                className="btn btn-sm"
                href={activeUrl}
                download={`${target.id}_${source}.jpg`}
              >
                Télécharger JPG
              </a>
            )}
            {meta?.aladin_url && (
              <a className="btn btn-sm" href={meta.aladin_url} target="_blank" rel="noreferrer">
                Aladin Lite ↗
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
