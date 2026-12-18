import { useEffect, useRef, useState } from "react";
import { api } from "@shared/api/client";
import type { FramingAnalysis, OpticsSummary, Target } from "@shared/types/astro";
import {
  asiairAngleDeg,
  FRAMING_STATUS_LABELS,
  formatDecDms,
  formatRaHms,
  paFromAsiairDeg,
} from "@shared/utils/format";
import {
  framingLayout,
  orientationPresets,
  skyFieldDeg,
  skyPreviewPath,
} from "@shared/utils/framing";
import { useApiImage } from "./apiImages";
import { usePinchZoom } from "./usePinchZoom";
import { FitTitle } from "../../shell/FitTitle";

const S = 440;

/** Aperçu de cadrage plein écran : image du ciel, cadre du capteur et mosaïque du rig courant. */
export function FramingViewer(props: {
  target: Target;
  framing: FramingAnalysis;
  optics: OpticsSummary;
  rigId: string;
  rigName: string;
  allowRotation: boolean;
  slotMinutes: number | null;
  /** Appelé dès que l'angle est changé (null = Auto). */
  onOrientationChange: () => void;
  onClose: () => void;
}) {
  const { target, optics, rigId, allowRotation } = props;
  const [framing, setFraming] = useState(props.framing);
  // Champ fixé à l'ouverture : l'image ne se recharge pas (hors ligne, elle disparaîtrait).
  const [fieldDeg] = useState(() => skyFieldDeg(target, props.framing, optics));
  const image = useApiImage(skyPreviewPath(target, fieldDeg));
  const [showMosaic, setShowMosaic] = useState(true);
  const { view, areaRef, handlers } = usePinchZoom();

  // Orientation mémorisée pour ce rig + cible : null = Auto, undefined = en cours de lecture.
  const [savedPa, setSavedPa] = useState<number | null | undefined>(undefined);
  const reqId = useRef(0);
  const pendingSave = useRef<{ timer: number; run: () => void } | null>(null);

  useEffect(() => {
    if (!allowRotation) return;
    let cancelled = false;
    api
      .getOrientation(rigId, target.id)
      .then((r) => !cancelled && setSavedPa(r.camera_pa_deg))
      .catch(() => !cancelled && setSavedPa(null));
    return () => {
      cancelled = true;
    };
  }, [rigId, target.id, allowRotation]);

  const flushSave = () => {
    const pending = pendingSave.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingSave.current = null;
    pending.run();
  };
  // Un enregistrement différé encore en attente part à la fermeture.
  useEffect(() => flushSave, []);

  const applyOrientation = (nextPa: number | null, saveDelayMs = 0) => {
    const id = ++reqId.current;
    if (nextPa !== null) setFraming((f) => ({ ...f, camera_pa_deg: nextPa }));
    setSavedPa(nextPa);
    props.onOrientationChange();
    api
      .previewFraming({
        target_id: target.id,
        rig_id: rigId,
        custom_pa_deg: nextPa,
        slot_minutes: props.slotMinutes,
      })
      .then((updated) => id === reqId.current && setFraming(updated))
      .catch(() => undefined); // garde le dernier cadrage valide
    if (pendingSave.current) window.clearTimeout(pendingSave.current.timer);
    const run = () => {
      pendingSave.current = null;
      const op =
        nextPa === null
          ? api.clearOrientation(rigId, target.id)
          : api.saveOrientation(rigId, target.id, nextPa);
      op.catch(() => undefined); // l'angle sera simplement recalculé au prochain affichage
    };
    pendingSave.current = { timer: window.setTimeout(run, saveDelayMs), run };
  };
  const { landscapePa, portraitPa } = orientationPresets(optics);
  const asiair = asiairAngleDeg(Math.round(framing.camera_pa_deg));
  const close = () => {
    flushSave();
    props.onClose();
  };

  const { panelW, panelH, hasMosaic, mosaicActive, panels, objMajPx, objMinPx, objPa } =
    framingLayout(target, framing, optics, fieldDeg, S, showMosaic);
  const stroke = 1 / Math.sqrt(view.z);
  const status = image.failed
    ? "Image du ciel indisponible hors ligne"
    : !image.url
      ? "Chargement de l'image du ciel…"
      : null;

  return (
    <div className="m-photo" role="dialog" aria-modal="true" aria-label={`Cadrage de ${target.id}`}>
      <header className="m-subheader">
        <button type="button" className="m-back" onClick={close} aria-label="Fermer">
          ‹
        </button>
        <FitTitle>
          {target.id} · {props.rigName}
        </FitTitle>
      </header>
      <div ref={areaRef} className="m-photo-area m-framing-area" {...handlers}>
        <div
          className="m-framing-sky"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
        >
          {image.url && (
            <img src={image.url} alt={`Ciel autour de ${target.id}`} draggable={false} />
          )}
          <svg viewBox={`0 0 ${S} ${S}`}>
            {!image.url &&
              [1, 2, 3].map((k) => (
                <g key={k} stroke="var(--chart-grid)" strokeWidth={0.8 * stroke}>
                  <line x1={(S / 4) * k} y1={0} x2={(S / 4) * k} y2={S} />
                  <line x1={0} y1={(S / 4) * k} x2={S} y2={(S / 4) * k} />
                </g>
              ))}
            <ellipse
              cx={S / 2}
              cy={S / 2}
              rx={Math.max(3, objMinPx / 2)}
              ry={Math.max(3, objMajPx / 2)}
              transform={`rotate(${-objPa} ${S / 2} ${S / 2})`}
              fill="none"
              stroke="var(--warning)"
              strokeWidth={1.4 * stroke}
              strokeDasharray={`${4 * stroke} ${3 * stroke}`}
            />
            <g transform={`translate(${S / 2}, ${S / 2}) rotate(${-framing.camera_pa_deg})`}>
              {panels.map(({ label, cx, cy }) => (
                <g key={label}>
                  <rect
                    x={cx - panelW / 2}
                    y={cy - panelH / 2}
                    width={panelW}
                    height={panelH}
                    fill="var(--mosaic-fill)"
                    stroke="var(--mosaic-stroke)"
                    strokeWidth={1.6 * stroke}
                  />
                  {mosaicActive && (
                    <text
                      x={cx}
                      y={cy + 4 * stroke}
                      textAnchor="middle"
                      fill="var(--mosaic-stroke)"
                      fontSize={12 * stroke}
                      fontWeight={700}
                    >
                      {label}
                    </text>
                  )}
                </g>
              ))}
            </g>
          </svg>
        </div>
        {/* Boussole et champ : fixes, hors du zoom */}
        <svg className="m-framing-overlay" viewBox={`0 0 ${S} ${S}`}>
          <g transform="translate(36, 36)">
            <line x1={0} y1={0} x2={0} y2={-18} stroke="#fff" strokeWidth={1.4} />
            <text x={0} y={-22} textAnchor="middle" fill="#fff" fontSize={12} fontWeight={700}>
              N
            </text>
            <line x1={0} y1={0} x2={-18} y2={0} stroke="#ccc" strokeWidth={1.2} />
            <text x={-26} y={4} textAnchor="middle" fill="#ccc" fontSize={12}>
              E
            </text>
          </g>
          <text x={S - 10} y={S - 10} textAnchor="end" fill="#ccc" fontSize={12}>
            Champ {(fieldDeg / view.z).toFixed(2)}°
          </text>
        </svg>
        {status && <p className="m-framing-status">{status}</p>}
      </div>
      <div className="m-photo-foot m-framing-foot">
        <div className="m-target-badges">
          <span className="m-badge">
            {mosaicActive || !hasMosaic
              ? FRAMING_STATUS_LABELS[framing.status]
              : "Champ natif (1 pose)"}
          </span>
          <span className="m-badge">
            {mosaicActive
              ? `Grille ${framing.rows}×${framing.cols} (${framing.total_panels} pan.)`
              : `1×1 (${optics.fov_width_deg.toFixed(2)}°×${optics.fov_height_deg.toFixed(2)}°)`}
          </span>
          {mosaicActive && framing.minutes_per_panel && (
            <span className="m-badge">~{Math.round(framing.minutes_per_panel)} min/panneau</span>
          )}
        </div>
        {hasMosaic && (
          <div className="m-chips" role="group" aria-label="Affichage">
            <button type="button" aria-pressed={mosaicActive} onClick={() => setShowMosaic(true)}>
              Mosaïque {framing.rows}×{framing.cols}
            </button>
            <button type="button" aria-pressed={!mosaicActive} onClick={() => setShowMosaic(false)}>
              Champ natif
            </button>
          </div>
        )}
        {allowRotation ? (
          <div className="m-stack m-framing-orient">
            <div className="m-chips" role="group" aria-label="Orientation du capteur">
              <button
                type="button"
                aria-pressed={savedPa === null}
                onClick={() => applyOrientation(null)}
              >
                Auto
              </button>
              <button
                type="button"
                aria-pressed={savedPa === landscapePa}
                onClick={() => applyOrientation(landscapePa)}
              >
                Paysage
              </button>
              <button
                type="button"
                aria-pressed={savedPa === portraitPa}
                onClick={() => applyOrientation(portraitPa)}
              >
                Portrait
              </button>
            </div>
            <label className="m-framing-angle">
              <span>
                Angle du capteur (ASIAIR) <strong>{asiair}°</strong>
              </span>
              <input
                type="range"
                min={0}
                max={179}
                step={5}
                value={asiair}
                onChange={(e) => applyOrientation(paFromAsiairDeg(Number(e.target.value)), 400)}
              />
            </label>
            <p className="m-muted">
              {savedPa === null
                ? "Auto : angle optimal calculé pour cette cible."
                : savedPa !== undefined
                  ? `Angle mémorisé pour ${target.id} avec ce rig (repris dans le plan).`
                  : "\u00a0"}
            </p>
          </div>
        ) : (
          <p className="m-muted">
            Cadrage fixe (0° — ce rig ne dispose pas de rotation du capteur).
          </p>
        )}
        {framing.note_fr && <p className="m-muted">{framing.note_fr}</p>}
        {mosaicActive && (
          <details className="m-details">
            <summary>Coordonnées des panneaux ({framing.panels.length})</summary>
            <table className="m-table m-framing-table">
              <thead>
                <tr>
                  <th>Panneau</th>
                  <th>AD (J2000)</th>
                  <th>Déc (J2000)</th>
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
          </details>
        )}
        <p className="m-muted m-photo-credit">
          DSS2 couleur · Pincez pour zoomer, touchez deux fois pour revenir.
        </p>
      </div>
    </div>
  );
}
