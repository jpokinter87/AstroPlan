import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { FramingAnalysis, OpticsSummary, Target } from "../types/astro";
import {
  FRAMING_STATUS_LABELS,
  asiairAngleDeg,
  formatDecDms,
  formatRaHms,
  paFromAsiairDeg,
} from "../utils/format";

interface MosaicPreviewProps {
  target: Target;
  rigId: string;
  optics: OpticsSummary;
  initialFraming: FramingAnalysis;
  allowCameraRotation?: boolean;
  slotMinutes?: number | null;
  /** Appelé dès que l'utilisateur change l'orientation (null = Auto). */
  onOrientationChange?: (paDeg: number | null) => void;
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
}: MosaicPreviewProps) {
  const [framing, setFraming] = useState<FramingAnalysis>(initialFraming);
  const [paDeg, setPaDeg] = useState<number>(Math.round(initialFraming.camera_pa_deg));
  const [showMosaic, setShowMosaic] = useState(true);
  const [imgFailed, setImgFailed] = useState(false);

  // Zoom (roulette) + déplacement (pan) dans l'aperçu
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const paReqIdRef = useRef(0);
  // Angle mémorisé pour ce rig + cible : null = Auto, undefined = en cours de lecture
  const [savedPa, setSavedPa] = useState<number | null | undefined>(undefined);
  const pendingSaveRef = useRef<{ timer: number; run: () => void } | null>(null);

  useEffect(() => {
    paReqIdRef.current += 1;
    setFraming(initialFraming);
    setPaDeg(Math.round(initialFraming.camera_pa_deg));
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
    setPan(clampPan(dragOriginRef.current.panX + dx, dragOriginRef.current.panY + dy, zoom));
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragOriginRef.current = null;
  };

  const handlePaChange = async (nextPa: number | null) => {
    const reqId = ++paReqIdRef.current;
    if (nextPa !== null) setPaDeg(nextPa);
    try {
      const updated = await api.previewFraming({
        target_id: target.id,
        rig_id: rigId,
        custom_pa_deg: nextPa,
        slot_minutes: slotMinutes,
      });
      if (reqId !== paReqIdRef.current) return;
      setFraming(updated);
      setPaDeg(Math.round(updated.camera_pa_deg));
    } catch {
      // conserve le dernier cadrage valide
    }
  };

  // Paysage = grand côté du capteur Est–Ouest ; Portrait = grand côté Nord–Sud
  const landscapePa = optics.fov_width_deg >= optics.fov_height_deg ? 0 : 90;
  const portraitPa = 90 - landscapePa;

  // Choix d'orientation : aperçu immédiat, mémorisation (différée pour le curseur)
  const applyOrientation = (nextPa: number | null, saveDelayMs = 0) => {
    void handlePaChange(nextPa);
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

  // Champ de la vignette DSS : englobe la mosaïque complète + l'objet avec 45 % de marge
  const objDeg = target.major_axis_arcmin / 60;
  const spanDeg = Math.max(
    framing.effective_fov_width_deg,
    framing.effective_fov_height_deg,
    objDeg,
    optics.fov_diagonal_deg,
  );
  const skyFovDeg = Math.min(12, Math.max(0.25, spanDeg * 1.45));
  const skyUrl = `/api/catalog/sky-preview?ra_deg=${target.ra_deg.toFixed(4)}&dec_deg=${target.dec_deg.toFixed(4)}&fov_deg=${skyFovDeg.toFixed(3)}&size_px=768`;

  const S = 440;
  const pxPerDeg = S / skyFovDeg;
  const panelW = optics.fov_width_deg * pxPerDeg;
  const panelH = optics.fov_height_deg * pxPerDeg;
  const stepW = panelW * (1 - framing.overlap_pct / 100);
  const stepH = panelH * (1 - framing.overlap_pct / 100);

  const hasMosaic = framing.total_panels > 1;
  const mosaicActive = hasMosaic && showMosaic;
  const displayRows = mosaicActive ? framing.rows : 1;
  const displayCols = mosaicActive ? framing.cols : 1;

  const objMajPx = (target.major_axis_arcmin / 60) * pxPerDeg;
  const objMinPx = (target.minor_axis_arcmin / 60) * pxPerDeg;
  const objPa = target.position_angle_deg ?? 0;
  const strokeScale = 1 / Math.sqrt(zoom);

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
        <div className="row" style={{ gap: "0.3rem" }}>
          {hasMosaic && (
            <div className="row" style={{ gap: "0.2rem", marginRight: "0.25rem" }}>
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
          border: "1px solid var(--border-strong)",
          background: "var(--chart-bg)",
          cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in",
          userSelect: "none",
          touchAction: "none",
        }}
        title="Molette pour zoomer (1× à 8×), cliquer-glisser pour déplacer, double-clic pour réinitialiser"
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

            {/* Ellipse réelle de l'objet */}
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

            {/* Grille FOV / Mosaïque orientée selon PA caméra */}
            <g transform={`translate(${S / 2}, ${S / 2}) rotate(${-framing.camera_pa_deg})`}>
              {Array.from({ length: displayRows }, (_, r) =>
                Array.from({ length: displayCols }, (_, c) => {
                  const idx = r * displayCols + c + 1;
                  const cx = (c - (displayCols - 1) / 2) * stepW;
                  const cy = (r - (displayRows - 1) / 2) * stepH;
                  return (
                    <g key={`${r}-${c}`}>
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
                          P{idx}
                        </text>
                      )}
                    </g>
                  );
                }),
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
        Molette de la souris pour zoomer (1×–8×) · Cliquer-glisser pour explorer · Double-clic pour
        réinitialiser
      </div>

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
