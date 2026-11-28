import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { FramingAnalysis, OpticsSummary, Target } from "../types/astro";
import { FRAMING_STATUS_LABELS, formatDecDms, formatRaHms } from "../utils/format";

interface MosaicPreviewProps {
  target: Target;
  rigId: string;
  optics: OpticsSummary;
  initialFraming: FramingAnalysis;
  slotMinutes?: number | null;
}

export function MosaicPreview({
  target,
  rigId,
  optics,
  initialFraming,
  slotMinutes = null,
}: MosaicPreviewProps) {
  const [framing, setFraming] = useState<FramingAnalysis>(initialFraming);
  const [paDeg, setPaDeg] = useState<number>(Math.round(initialFraming.camera_pa_deg));
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setFraming(initialFraming);
    setPaDeg(Math.round(initialFraming.camera_pa_deg));
    setImgFailed(false);
  }, [target.id, rigId, initialFraming]);

  const handlePaChange = async (nextPa: number) => {
    setPaDeg(nextPa);
    try {
      const updated = await api.previewFraming({
        target_id: target.id,
        rig_id: rigId,
        custom_pa_deg: nextPa,
        slot_minutes: slotMinutes,
      });
      setFraming(updated);
    } catch {
      // conserve le dernier cadrage valide
    }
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
  const skyUrl = `/api/catalog/sky-preview?ra_deg=${target.ra_deg.toFixed(4)}&dec_deg=${target.dec_deg.toFixed(4)}&fov_deg=${skyFovDeg.toFixed(3)}&size_px=512`;

  const S = 440;
  const pxPerDeg = S / skyFovDeg;
  const panelW = optics.fov_width_deg * pxPerDeg;
  const panelH = optics.fov_height_deg * pxPerDeg;
  const stepW = panelW * (1 - framing.overlap_pct / 100);
  const stepH = panelH * (1 - framing.overlap_pct / 100);

  const objMajPx = (target.major_axis_arcmin / 60) * pxPerDeg;
  const objMinPx = (target.minor_axis_arcmin / 60) * pxPerDeg;
  const objPa = target.position_angle_deg ?? 0;

  return (
    <div className="col">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <span className="badge badge-accent">{FRAMING_STATUS_LABELS[framing.status]}</span>
          <span className="badge mono">
            Grille {framing.rows}×{framing.cols} ({framing.total_panels} pan.)
          </span>
          {framing.minutes_per_panel && framing.total_panels > 1 && (
            <span className="badge mono">~{Math.round(framing.minutes_per_panel)} min/panneau</span>
          )}
        </div>
        <span className="muted mono">Champ aperçu : {skyFovDeg.toFixed(2)}°</span>
      </div>

      <div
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
        }}
      >
        {!imgFailed && (
          <img
            src={skyUrl}
            alt={`Aperçu ciel ${target.id}`}
            className="sky-photo"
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
                    strokeWidth={0.8}
                  />
                  <line
                    x1={0}
                    y1={(S / 4) * k}
                    x2={S}
                    y2={(S / 4) * k}
                    stroke="var(--chart-grid)"
                    strokeWidth={0.8}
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
            rx={Math.max(4, objMinPx / 2)}
            ry={Math.max(4, objMajPx / 2)}
            transform={`rotate(${-objPa} ${S / 2} ${S / 2})`}
            fill="none"
            stroke="var(--warning)"
            strokeWidth={1.4}
            strokeDasharray="4 3"
          />

          {/* Grille FOV / Mosaïque orientée selon PA caméra */}
          <g transform={`translate(${S / 2}, ${S / 2}) rotate(${-framing.camera_pa_deg})`}>
            {Array.from({ length: framing.rows }, (_, r) =>
              Array.from({ length: framing.cols }, (_, c) => {
                const idx = r * framing.cols + c + 1;
                const cx = (c - (framing.cols - 1) / 2) * stepW;
                const cy = (r - (framing.rows - 1) / 2) * stepH;
                return (
                  <g key={`${r}-${c}`}>
                    <rect
                      x={cx - panelW / 2}
                      y={cy - panelH / 2}
                      width={panelW}
                      height={panelH}
                      fill="var(--mosaic-fill)"
                      stroke="var(--mosaic-stroke)"
                      strokeWidth={1.6}
                    />
                    <text
                      x={cx}
                      y={cy + 4}
                      textAnchor="middle"
                      fill="var(--mosaic-stroke)"
                      fontSize={12}
                      fontWeight={700}
                      className="mono"
                    >
                      P{idx}
                    </text>
                  </g>
                );
              }),
            )}
          </g>

          {/* Boussole Nord / Est */}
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
        </svg>
      </div>

      {/* Contrôle interactif d'angle de rotation PA */}
      <label className="field">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span>Angle de rotation capteur (PA)</span>
          <span className="mono">{paDeg}°</span>
        </div>
        <input
          type="range"
          min={0}
          max={179}
          step={5}
          value={paDeg}
          onChange={(e) => void handlePaChange(Number(e.target.value))}
        />
      </label>

      <div className="muted">{framing.note_fr}</div>

      {framing.total_panels > 1 && (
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
