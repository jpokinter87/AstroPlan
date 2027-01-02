import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { FramingAnalysis, NearbyTarget, OpticsSummary, Target } from "../types/astro";
import {
  FRAMING_STATUS_LABELS,
  OBJECT_TYPE_LABELS,
  asiairAngleDeg,
  formatDecDms,
  formatRaHms,
  paFromAsiairDeg,
} from "../utils/format";
import {
  framingLayout,
  isPointInFrame,
  orientationPresets,
  radecToTangentDeg,
  skyFieldDeg,
  skyPreviewPath,
  tangentDegToRadec,
} from "../utils/framing";

export interface CustomFramingCenter {
  raDeg: number;
  decDeg: number;
}

interface MosaicPreviewProps {
  target: Target;
  rigId: string;
  optics: OpticsSummary;
  initialFraming: FramingAnalysis;
  allowCameraRotation?: boolean;
  slotMinutes?: number | null;
  /** Appelé dès que l'utilisateur change l'orientation (null = Auto). */
  onOrientationChange?: (paDeg: number | null) => void;
  /** Appelé dès que l'utilisateur décentre ou recentre le cadre (null = centré sur la cible). */
  onCenterChange?: (center: CustomFramingCenter | null) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

export function MosaicPreview({
  target,
  rigId,
  optics,
  initialFraming,
  allowCameraRotation = true,
  slotMinutes = null,
  onOrientationChange,
  onCenterChange,
}: MosaicPreviewProps) {
  const [framing, setFraming] = useState<FramingAnalysis>(initialFraming);
  const [paDeg, setPaDeg] = useState<number>(Math.round(initialFraming.camera_pa_deg));
  const [showMosaic, setShowMosaic] = useState(true);
  const [imgFailed, setImgFailed] = useState(false);

  // Décentrage du cadre (AD/Déc J2000) + voisins détectés dans le champ
  const [customCenter, setCustomCenter] = useState<CustomFramingCenter | null>(() =>
    initialFraming.center_ra_deg != null && initialFraming.center_dec_deg != null
      ? { raDeg: initialFraming.center_ra_deg, decDeg: initialFraming.center_dec_deg }
      : null,
  );
  const [moveFrameMode, setMoveFrameMode] = useState(false);
  const [nearby, setNearby] = useState<NearbyTarget[]>([]);
  const [copiedCenter, setCopiedCenter] = useState(false);

  // Zoom (roulette) + déplacement (pan ou glissement du cadre) dans l'aperçu
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    mode: "pan" | "frame";
    x: number;
    y: number;
    panX: number;
    panY: number;
    xiDeg: number;
    etaDeg: number;
    rectWidth: number;
  } | null>(null);
  const liveCenterRef = useRef<CustomFramingCenter | null>(customCenter);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const paReqIdRef = useRef(0);
  // Angle mémorisé pour ce rig + cible : null = Auto, undefined = en cours de lecture
  const [savedPa, setSavedPa] = useState<number | null | undefined>(undefined);
  const pendingSaveRef = useRef<{ timer: number; run: () => void } | null>(null);

  useEffect(() => {
    paReqIdRef.current += 1;
    setFraming(initialFraming);
    setPaDeg(Math.round(initialFraming.camera_pa_deg));
    const initCenter =
      initialFraming.center_ra_deg != null && initialFraming.center_dec_deg != null
        ? { raDeg: initialFraming.center_ra_deg, decDeg: initialFraming.center_dec_deg }
        : null;
    setCustomCenter(initCenter);
    liveCenterRef.current = initCenter;
    setMoveFrameMode(false);
    setShowMosaic(true);
    setImgFailed(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [target.id, rigId, initialFraming]);

  useEffect(() => {
    setSavedPa(undefined);
    if (allowCameraRotation) {
      api
        .getOrientation(rigId, target.id)
        .then((r) => setSavedPa(r.camera_pa_deg))
        .catch(() => setSavedPa(null));
    }
    api
      .getFramingCenter(rigId, target.id)
      .then((r) => {
        const next =
          r.center_ra_deg != null && r.center_dec_deg != null
            ? { raDeg: r.center_ra_deg, decDeg: r.center_dec_deg }
            : null;
        setCustomCenter(next);
        liveCenterRef.current = next;
      })
      .catch(() => undefined);
    // Un enregistrement différé encore en attente part avant de changer de cible ou de fermer
    return () => {
      const pending = pendingSaveRef.current;
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingSaveRef.current = null;
        pending.run();
      }
    };
  }, [target.id, rigId, allowCameraRotation]);

  const skyFovDeg = skyFieldDeg(target, framing, optics);

  // Charge les objets du catalogue voisins dans l'aperçu courant
  useEffect(() => {
    let cancelled = false;
    const radius = Math.min(8, Math.max(0.6, skyFovDeg * 0.65));
    api
      .getNearbyTargets(target.id, radius, 12)
      .then((list) => {
        if (!cancelled) setNearby(list);
      })
      .catch(() => {
        if (!cancelled) setNearby([]);
      });
    return () => {
      cancelled = true;
    };
  }, [target.id, Math.round(skyFovDeg * 10)]);

  // Listener natif non-passif pour empêcher le scroll de page pendant le zoom roulette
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

  const clampPan = (x: number, y: number, curZoom: number) => {
    const maxOffset = ((curZoom - 1) / (2 * curZoom)) * 440;
    return {
      x: Math.max(-maxOffset, Math.min(maxOffset, x)),
      y: Math.max(-maxOffset, Math.min(maxOffset, y)),
    };
  };

  const adjustZoom = (factor: number) => {
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev * factor).toFixed(2))));
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
        return 1;
      }
      setPan((p) => clampPan(p.x, p.y, next));
      return next;
    });
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const refreshFramingPreview = async (
    nextPa: number | null,
    nextCenter: CustomFramingCenter | null,
  ) => {
    const reqId = ++paReqIdRef.current;
    if (nextPa !== null) setPaDeg(nextPa);
    try {
      const updated = await api.previewFraming({
        target_id: target.id,
        rig_id: rigId,
        custom_pa_deg: nextPa,
        slot_minutes: slotMinutes,
        center_ra_deg: nextCenter?.raDeg ?? null,
        center_dec_deg: nextCenter?.decDeg ?? null,
      });
      if (reqId !== paReqIdRef.current) return;
      setFraming(updated);
      setPaDeg(Math.round(updated.camera_pa_deg));
    } catch {
      // conserve le dernier cadrage valide
    }
  };

  const applyCustomCenter = (nextCenter: CustomFramingCenter | null) => {
    setCustomCenter(nextCenter);
    liveCenterRef.current = nextCenter;
    const paArg = allowCameraRotation ? (savedPa === undefined ? paDeg : savedPa) : null;
    void refreshFramingPreview(paArg, nextCenter);
    onCenterChange?.(nextCenter);
    const op =
      nextCenter === null
        ? api.clearFramingCenter(rigId, target.id)
        : api.saveFramingCenter(rigId, target.id, nextCenter.raDeg, nextCenter.decDeg);
    op.catch(() => undefined);
  };

  const S = 440;
  const { pxPerDeg, panelW, panelH, hasMosaic, mosaicActive, panels, objMajPx, objMinPx, objPa } =
    framingLayout(target, framing, optics, skyFovDeg, S, showMosaic);
  const strokeScale = 1 / Math.sqrt(zoom);

  const centerTangent = customCenter
    ? (radecToTangentDeg(target.ra_deg, target.dec_deg, customCenter.raDeg, customCenter.decDeg) ?? {
        xiDeg: 0,
        etaDeg: 0,
      })
    : { xiDeg: 0, etaDeg: 0 };
  const frameCx = S / 2 - centerTangent.xiDeg * pxPerDeg;
  const frameCy = S / 2 - centerTangent.etaDeg * pxPerDeg;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode: "pan" | "frame" | null = moveFrameMode ? "frame" : zoom > 1 ? "pan" : null;
    if (!mode) return;
    const rectWidth = viewportRef.current?.getBoundingClientRect().width ?? S;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragOriginRef.current = {
      mode,
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      xiDeg: centerTangent.xiDeg,
      etaDeg: centerTangent.etaDeg,
      rectWidth,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!dragging || !origin) return;
    if (origin.mode === "pan") {
      const dx = (e.clientX - origin.x) / zoom;
      const dy = (e.clientY - origin.y) / zoom;
      setPan(clampPan(origin.panX + dx, origin.panY + dy, zoom));
      return;
    }
    const svgScale = S / Math.max(1, origin.rectWidth * zoom);
    const dSvgX = (e.clientX - origin.x) * svgScale;
    const dSvgY = (e.clientY - origin.y) * svgScale;
    const maxShift = skyFovDeg * 0.45;
    const nextXi = Math.max(-maxShift, Math.min(maxShift, origin.xiDeg - dSvgX / pxPerDeg));
    const nextEta = Math.max(-maxShift, Math.min(maxShift, origin.etaDeg - dSvgY / pxPerDeg));
    const next = tangentDegToRadec(target.ra_deg, target.dec_deg, nextXi, nextEta);
    setCustomCenter(next);
    liveCenterRef.current = next;
  };

  const handlePointerUp = () => {
    const origin = dragOriginRef.current;
    setDragging(false);
    dragOriginRef.current = null;
    if (origin?.mode === "frame" && liveCenterRef.current) {
      applyCustomCenter(liveCenterRef.current);
    }
  };

  const { landscapePa, portraitPa } = orientationPresets(optics);

  // Choix d'orientation : aperçu immédiat, mémorisation (différée pour le curseur)
  const applyOrientation = (nextPa: number | null, saveDelayMs = 0) => {
    void refreshFramingPreview(nextPa, customCenter);
    setSavedPa(nextPa);
    onOrientationChange?.(nextPa);
    const pending = pendingSaveRef.current;
    if (pending) window.clearTimeout(pending.timer);
    const run = () => {
      pendingSaveRef.current = null;
      const op =
        nextPa === null
          ? api.clearOrientation(rigId, target.id)
          : api.saveOrientation(rigId, target.id, nextPa);
      op.catch(() => {
        // l'aperçu reste juste ; l'angle sera simplement recalculé au prochain affichage
      });
    };
    pendingSaveRef.current = { timer: window.setTimeout(run, saveDelayMs), run };
  };

  const skyUrl = skyPreviewPath(target, skyFovDeg);
  const effW = mosaicActive ? framing.effective_fov_width_deg : optics.fov_width_deg;
  const effH = mosaicActive ? framing.effective_fov_height_deg : optics.fov_height_deg;

  const copyCenterCoords = () => {
    const ra = customCenter?.raDeg ?? target.ra_deg;
    const dec = customCenter?.decDeg ?? target.dec_deg;
    const text = `AD ${formatRaHms(ra)}  Déc ${formatDecDms(dec)}`;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedCenter(true);
      window.setTimeout(() => setCopiedCenter(false), 1800);
    }).catch(() => undefined);
  };

  return (
    <div className="col">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.4rem" }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <span className="badge badge-accent">
            {mosaicActive || !hasMosaic
              ? FRAMING_STATUS_LABELS[framing.status]
              : "Champ natif (1 pose)"}
          </span>
          <span className="badge mono">
            {mosaicActive
              ? `Grille ${framing.rows}×${framing.cols} (${framing.total_panels} pan.)`
              : `1×1 (${optics.fov_width_deg.toFixed(2)}°×${optics.fov_height_deg.toFixed(2)}°)`}
          </span>
          {mosaicActive && framing.minutes_per_panel && (
            <span className="badge mono">~{Math.round(framing.minutes_per_panel)} min/panneau</span>
          )}
        </div>
        <div className="row" style={{ gap: "0.3rem", flexWrap: "wrap" }}>
          {hasMosaic && (
            <div className="row" style={{ gap: "0.2rem", marginRight: "0.2rem" }}>
              <button
                type="button"
                className={`btn btn-sm ${mosaicActive ? "btn-primary" : ""}`}
                onClick={() => setShowMosaic(true)}
                title="Afficher la grille de mosaïque recommandée"
              >
                Mosaïque {framing.rows}×{framing.cols}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${!mosaicActive ? "btn-primary" : ""}`}
                onClick={() => setShowMosaic(false)}
                title="Désactiver la mosaïque pour voir le champ natif en 1 seule pose"
              >
                Champ natif
              </button>
            </div>
          )}
          <button
            type="button"
            className={`btn btn-sm ${moveFrameMode ? "btn-primary" : ""}`}
            onClick={() => setMoveFrameMode((m) => !m)}
            title="Activer pour déplacer librement le cadre du capteur à la souris"
          >
            ✥ Décentrer
          </button>
          {customCenter && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyCustomCenter(null)}
              title="Revenir au centrage sur la cible"
            >
              Recentrer
            </button>
          )}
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
            onClick={resetZoom}
            title="Réinitialiser le zoom (double-clic sur l'image)"
          >
            {zoom.toFixed(1)}×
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

      <div
        ref={viewportRef}
        onDoubleClick={resetZoom}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          position: "relative",
          width: "100%",
          maxWidth: S,
          aspectRatio: "1 / 1",
          margin: "0 auto",
          borderRadius: 10,
          overflow: "hidden",
          border: `1px solid ${moveFrameMode ? "var(--accent)" : "var(--border-strong)"}`,
          background: "var(--chart-bg)",
          cursor: moveFrameMode
            ? dragging
              ? "grabbing"
              : "move"
            : zoom > 1
              ? dragging
                ? "grabbing"
                : "grab"
              : "zoom-in",
          userSelect: "none",
          touchAction: "none",
        }}
        title={
          moveFrameMode
            ? "Cliquer-glisser pour décentrer le cadre du capteur"
            : "Molette pour zoomer (1× à 8×), cliquer-glisser pour déplacer, double-clic pour réinitialiser"
        }
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
            transformOrigin: "center center",
            transition: dragging ? "none" : "transform 0.08s ease-out",
          }}
        >
          {!imgFailed && (
            <img
              src={skyUrl}
              alt={`Aperçu ciel ${target.id}`}
              className="sky-photo"
              draggable={false}
              onError={() => setImgFailed(true)}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
              }}
            />
          )}

          <svg
            viewBox={`0 0 ${S} ${S}`}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          >
            {/* Repli schématique propre si hors-ligne */}
            {imgFailed && (
              <g>
                {[1, 2, 3].map((k) => (
                  <g key={k}>
                    <line
                      x1={(S / 4) * k}
                      y1={0}
                      x2={(S / 4) * k}
                      y2={S}
                      stroke="var(--chart-grid)"
                      strokeWidth={0.8 * strokeScale}
                    />
                    <line
                      x1={0}
                      y1={(S / 4) * k}
                      x2={S}
                      y2={(S / 4) * k}
                      stroke="var(--chart-grid)"
                      strokeWidth={0.8 * strokeScale}
                    />
                  </g>
                ))}
                <text x={12} y={S - 12} fill="var(--text-muted)" fontSize={11}>
                  Aperçu schématique (mode hors-ligne)
                </text>
              </g>
            )}

            {/* Objets voisins détectés dans le champ DSS2 */}
            {nearby.map((n) => {
              const nx = S / 2 - n.xi_deg * pxPerDeg;
              const ny = S / 2 - n.eta_deg * pxPerDeg;
              if (nx < 8 || nx > S - 8 || ny < 8 || ny > S - 8) return null;
              const r = Math.max(3.5 * strokeScale, ((n.major_axis_arcmin / 60) * pxPerDeg) / 2);
              const inFrame = isPointInFrame(
                n.xi_deg,
                n.eta_deg,
                centerTangent.xiDeg,
                centerTangent.etaDeg,
                effW,
                effH,
                framing.camera_pa_deg,
              );
              return (
                <g key={n.id} style={{ pointerEvents: "none" }}>
                  <circle
                    cx={nx}
                    cy={ny}
                    r={r}
                    fill="none"
                    stroke={inFrame ? "var(--success)" : "var(--chart-2)"}
                    strokeWidth={1.1 * strokeScale}
                    strokeDasharray={`${3 * strokeScale} ${2 * strokeScale}`}
                    opacity={0.85}
                  />
                  <text
                    x={nx}
                    y={ny - r - 3 * strokeScale}
                    textAnchor="middle"
                    fill={inFrame ? "var(--success)" : "var(--chart-2)"}
                    fontSize={9.5 * strokeScale}
                    fontWeight={600}
                    className="mono"
                  >
                    {n.id}
                  </text>
                </g>
              );
            })}

            {/* Ellipse réelle de la cible principale */}
            <ellipse
              cx={S / 2}
              cy={S / 2}
              rx={Math.max(3, objMinPx / 2)}
              ry={Math.max(3, objMajPx / 2)}
              transform={`rotate(${-objPa} ${S / 2} ${S / 2})`}
              fill="none"
              stroke="var(--warning)"
              strokeWidth={1.4 * strokeScale}
              strokeDasharray={`${4 * strokeScale} ${3 * strokeScale}`}
            />

            {/* Grille FOV / Mosaïque orientée selon PA caméra et centrée sur le centre retenu */}
            <g transform={`translate(${frameCx}, ${frameCy}) rotate(${-framing.camera_pa_deg})`}>
              {panels.map(({ label, cx, cy }) => (
                <g key={label}>
                  <rect
                    x={cx - panelW / 2}
                    y={cy - panelH / 2}
                    width={panelW}
                    height={panelH}
                    fill="var(--mosaic-fill)"
                    stroke="var(--mosaic-stroke)"
                    strokeWidth={1.6 * strokeScale}
                  />
                  {mosaicActive && (
                    <text
                      x={cx}
                      y={cy + 4 * strokeScale}
                      textAnchor="middle"
                      fill="var(--mosaic-stroke)"
                      fontSize={12 * strokeScale}
                      fontWeight={700}
                      className="mono"
                    >
                      {label}
                    </text>
                  )}
                </g>
              ))}
              {/* Croix au centre réel si décentré */}
              {customCenter && (
                <g stroke="var(--mosaic-stroke)" strokeWidth={1.1 * strokeScale} opacity={0.9}>
                  <line x1={-6 * strokeScale} y1={0} x2={6 * strokeScale} y2={0} />
                  <line x1={0} y1={-6 * strokeScale} x2={0} y2={6 * strokeScale} />
                </g>
              )}
            </g>
          </svg>
        </div>

        {/* Boussole Nord / Est fixe au premier plan */}
        <svg
          viewBox={`0 0 ${S} ${S}`}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        >
          <g transform="translate(36, 36)">
            <line x1={0} y1={0} x2={0} y2={-18} stroke="var(--text)" strokeWidth={1.4} />
            <text x={0} y={-22} textAnchor="middle" fill="var(--text)" fontSize={10} fontWeight={700}>
              N
            </text>
            <line x1={0} y1={0} x2={-18} y2={0} stroke="var(--text-muted)" strokeWidth={1.2} />
            <text x={-24} y={3.5} textAnchor="middle" fill="var(--text-muted)" fontSize={10}>
              E
            </text>
          </g>
          <text
            x={S - 10}
            y={S - 10}
            textAnchor="end"
            fill="var(--text-muted)"
            fontSize={10}
            className="mono"
          >
            Champ : {(skyFovDeg / zoom).toFixed(2)}°
          </text>
        </svg>
      </div>

      <div className="muted" style={{ textAlign: "center", fontSize: "0.78rem" }}>
        {moveFrameMode
          ? "Mode Décentrer actif : glissez dans l'image pour composer votre cadrage (mémorisé pour ce rig)."
          : "Molette pour zoomer (1×–8×) · Cliquer-glisser pour explorer · « ✥ Décentrer » pour déplacer le cadre"}
      </div>

      {/* Coordonnées du centre personnalisé (même en 1×1) */}
      {customCenter && (
        <div
          className="stat-box row"
          style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.4rem" }}
        >
          <div className="mono" style={{ fontSize: "0.8rem" }}>
            <span className="muted">Centre cadrage J2000 : </span>
            <strong>
              AD {formatRaHms(customCenter.raDeg)} · Déc {formatDecDms(customCenter.decDeg)}
            </strong>
          </div>
          <button type="button" className="btn btn-sm" onClick={copyCenterCoords}>
            {copiedCenter ? "Copié ✓" : "Copier AD/Déc"}
          </button>
        </div>
      )}

      {/* Objets voisins détectés dans le champ / à portée */}
      {nearby.length > 0 && (
        <div className="stat-box col" style={{ gap: "0.35rem" }}>
          <div className="stat-label">Objets voisins dans le champ / à portée ({nearby.length})</div>
          <div className="col" style={{ gap: "0.25rem" }}>
            {nearby.slice(0, 6).map((n) => {
              const inFrame = isPointInFrame(
                n.xi_deg,
                n.eta_deg,
                centerTangent.xiDeg,
                centerTangent.etaDeg,
                effW,
                effH,
                framing.camera_pa_deg,
              );
              return (
                <div
                  key={n.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    fontSize: "0.8rem",
                    gap: "0.4rem",
                    flexWrap: "wrap",
                  }}
                >
                  <span className="row" style={{ gap: "0.35rem" }}>
                    <strong className="mono">{n.id}</strong>
                    {n.common_name_fr && <span className="muted">{n.common_name_fr}</span>}
                    <span className="muted mono">
                      ({OBJECT_TYPE_LABELS[n.object_type]} · {n.separation_arcmin.toFixed(0)}′)
                    </span>
                    {inFrame && <span className="badge badge-success">Dans le champ</span>}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title={`Centrer le cadre à mi-chemin entre ${target.id} et ${n.id}`}
                    onClick={() =>
                      applyCustomCenter({ raDeg: n.mid_ra_deg, decDeg: n.mid_dec_deg })
                    }
                  >
                    Centrer duo
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Orientation du capteur mémorisée par rig + cible (masquée si le rig ne tourne pas) */}
      {allowCameraRotation ? (
        <div className="col" style={{ gap: "0.35rem" }}>
          <div
            className="row"
            style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "0.4rem" }}
          >
            <span>Orientation du capteur</span>
            <div className="row" style={{ gap: "0.2rem" }}>
              <button
                type="button"
                className={`btn btn-sm ${savedPa === null ? "btn-primary" : ""}`}
                onClick={() => applyOrientation(null)}
                title="Angle optimal calculé automatiquement pour cette cible"
              >
                Auto
              </button>
              <button
                type="button"
                className={`btn btn-sm ${savedPa === landscapePa ? "btn-primary" : ""}`}
                onClick={() => applyOrientation(landscapePa)}
                title={`Grand côté du capteur orienté Est–Ouest (angle ASIAIR ${asiairAngleDeg(landscapePa)}°)`}
              >
                Paysage
              </button>
              <button
                type="button"
                className={`btn btn-sm ${savedPa === portraitPa ? "btn-primary" : ""}`}
                onClick={() => applyOrientation(portraitPa)}
                title={`Grand côté du capteur orienté Nord–Sud (angle ASIAIR ${asiairAngleDeg(portraitPa)}°)`}
              >
                Portrait
              </button>
            </div>
          </div>
          <label
            className="field"
            title={`Angle lu sur l'ASIAIR après résolution : ${asiairAngleDeg(paDeg)}° ou ${asiairAngleDeg(paDeg) + 180}° (même cadrage)`}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span>Angle du capteur (ASIAIR)</span>
              <span className="mono">{asiairAngleDeg(paDeg)}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={179}
              step={5}
              value={asiairAngleDeg(paDeg)}
              onChange={(e) => applyOrientation(paFromAsiairDeg(Number(e.target.value)), 400)}
            />
          </label>
          <div className="muted" style={{ fontSize: "0.78rem" }}>
            {savedPa === null
              ? "Auto : angle optimal calculé pour cette cible."
              : savedPa !== undefined
                ? `Angle mémorisé pour ${target.id} avec ce rig (repris dans le plan et les exports).`
                : "\u00a0"}
          </div>
        </div>
      ) : (
        <div className="muted mono" style={{ fontSize: "0.78rem" }}>
          Cadrage fixe (0° — ce rig ne dispose pas de rotation du capteur).
        </div>
      )}

      <div className="muted">{framing.note_fr}</div>

      {mosaicActive && (
        <table className="data-table mono">
          <thead>
            <tr>
              <th>Panneau</th>
              <th>Ascension droite (J2000)</th>
              <th>Déclinaison (J2000)</th>
            </tr>
          </thead>
          <tbody>
            {framing.panels.map((p) => (
              <tr key={p.label}>
                <td>{p.label}</td>
                <td>{formatRaHms(p.ra_deg)}</td>
                <td>{formatDecDms(p.dec_deg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
