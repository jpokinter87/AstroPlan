import { useRef, useState, type PointerEvent } from "react";
import {
  buildHorizonSegments,
  rawHorizonAt,
  sessionRuns,
  summarizeUnseenHorizon,
  type HorizonSample,
} from "@shared/components/AltitudeChart";
import type {
  MoonSummary,
  NightBounds,
  PlannedSlot,
  Site,
  WeatherHour,
} from "@shared/types/astro";
import { formatCardinal, formatLocalTime, sectorCrossings } from "@shared/utils/format";
import { cloudSegmentsForNight } from "@shared/utils/liveNight";
import type { WeatherLevel } from "@shared/utils/weather";
import { activeCurveAt, horizonText, readoutAt, type ChartCurve } from "./altitude";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
const CLOUD_LEVEL_COLOR: Record<WeatherLevel, string> = {
  good: "var(--success)",
  mid: "var(--warning)",
  bad: "var(--danger)",
  na: "var(--border-strong)",
};
const W = 360;
const ML = 28;
const MR = 8;
const MT = 10;
const PW = W - ML - MR;
const PH = 170;

/**
 * Courbe d'altitude pour le doigt : on touche ou on glisse sur la courbe, la lecture
 * (heure, cap, hauteur, obstacle, Lune, nuages) s'affiche dans un encart sous la courbe.
 */
export function TouchAltitudeChart(props: {
  site: Site;
  nightBounds: NightBounds;
  moon: MoonSummary;
  curves: ChartCurve[];
  slots?: PlannedSlot[];
  isSmartTelescope?: boolean;
  /** Instant courant (ms) pour afficher le curseur « Maintenant » pendant la nuit. */
  nowMs?: number | null;
  /** Prévisions horaires pour le ruban nuageux sous l'axe 0°. */
  weatherHours?: WeatherHour[];
}) {
  const {
    site,
    nightBounds,
    moon,
    curves,
    slots = [],
    isSmartTelescope = false,
    nowMs = null,
    weatherHours,
  } = props;
  const [cursorMs, setCursorMs] = useState<number | null>(null);
  const dragging = useRef(false);

  const tStart = Date.parse(nightBounds.night_start_utc);
  const tEnd = Date.parse(nightBounds.night_end_utc);
  const span = Math.max(60_000, tEnd - tStart);
  const cloudSegments = cloudSegmentsForNight(weatherHours, tStart, tEnd);
  const hasCloudRibbon = cloudSegments.length > 0;
  const MB = hasCloudRibbon ? 30 : 20;
  const H = MT + PH + MB;
  const showNow = nowMs !== null && nowMs >= tStart && nowMs <= tEnd;
  const xOfMs = (ms: number) => ML + Math.max(0, Math.min(1, (ms - tStart) / span)) * PW;
  const xOf = (iso: string) => xOfMs(Date.parse(iso));
  const yOf = (alt: number) => MT + (1 - Math.max(0, Math.min(90, alt)) / 90) * PH;
  const colorOf = (id: string) => COLORS[Math.max(0, curves.findIndex((c) => c.id === id)) % 4];

  const ref = curves.find((c) => c.visibility.sample_times_utc.length > 1) ?? null;
  const samples: HorizonSample[] = (ref?.visibility.sample_times_utc ?? []).map((t, i) => {
    const c = activeCurveAt(curves, slots, Date.parse(t)) ?? ref!;
    const rawAltDeg = rawHorizonAt(site, c.visibility.sample_azimuths_deg[i] ?? 0);
    const effAltDeg = Math.max(rawAltDeg, site.min_useful_altitude_deg);
    return { targetId: c.id, x: xOf(t), rawAltDeg, effAltDeg, y: yOf(effAltDeg) };
  });
  const { segments, plottedMaxRawDeg } = buildHorizonSegments(samples, yOf(0), ML, ML + PW);
  const unseen = summarizeUnseenHorizon(site, plottedMaxRawDeg);

  const polyline = (times: string[], alts: number[]) =>
    times
      .map((t, i) => ((alts[i] ?? -10) >= 0 ? `${xOf(t).toFixed(1)},${yOf(alts[i]).toFixed(1)}` : null))
      .filter((p) => p !== null)
      .join(" ");
  const moonLine = polyline(moon.sample_times_utc, moon.sample_altitudes_deg);

  const marks =
    curves.length === 1 && ref
      ? sectorCrossings(ref.visibility.sample_azimuths_deg, ref.visibility.sample_altitudes_deg).map(
          (m) => ({
            ...m,
            x: xOf(ref.visibility.sample_times_utc[m.index]),
            y: yOf(ref.visibility.sample_altitudes_deg[m.index]),
          }),
        )
      : [];

  const readout =
    cursorMs === null ? null : readoutAt(site, moon, curves, slots, cursorMs, weatherHours);

  const moveTo = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || !ref) return;
    const frac = (((e.clientX - rect.left) / rect.width) * W - ML) / PW;
    setCursorMs(tStart + Math.max(0, Math.min(1, frac)) * span);
  };

  return (
    <div className="m-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="m-chart-svg"
        role="img"
        aria-label="Courbe d'altitude de la nuit"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e);
        }}
        onPointerMove={(e) => {
          if (dragging.current) moveTo(e);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        {[0, 30, 60, 90].map((alt) => (
          <g key={alt}>
            <line x1={ML} y1={yOf(alt)} x2={ML + PW} y2={yOf(alt)} stroke="var(--chart-grid)" />
            <text x={ML - 4} y={yOf(alt) + 3.5} textAnchor="end" className="m-chart-tick">
              {alt}°
            </text>
          </g>
        ))}
        {[0, 1, 2, 3, 4].map((i) => {
          const ms = tStart + (i / 4) * span;
          return (
            <text
              key={i}
              x={xOfMs(ms)}
              y={H - 6}
              textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
              className="m-chart-tick"
            >
              {formatLocalTime(new Date(ms).toISOString(), site.timezone)}
            </text>
          );
        })}

        <rect
          x={ML}
          y={yOf(site.min_useful_altitude_deg)}
          width={PW}
          height={yOf(0) - yOf(site.min_useful_altitude_deg)}
          fill="var(--horizon-fill)"
        />
        {segments.map((seg, i) => (
          <g key={`${seg.targetId}-${i}`}>
            <path d={seg.path} fill="var(--horizon-fill)" />
            <polyline points={seg.line} fill="none" stroke="var(--horizon-stroke)" strokeWidth={1.3} />
          </g>
        ))}

        {slots.map((sl, i) => (
          <rect
            key={`${sl.target.id}-${i}`}
            x={xOf(sl.start_utc)}
            y={MT}
            width={Math.max(2, xOf(sl.end_utc) - xOf(sl.start_utc))}
            height={4}
            fill={colorOf(sl.target.id)}
          />
        ))}

        {moonLine && (
          <polyline
            points={moonLine}
            fill="none"
            stroke="var(--moon-stroke)"
            strokeWidth={1.3}
            strokeDasharray="4 4"
            opacity={0.8}
          />
        )}

        {curves.map((c) => {
          const v = c.visibility;
          const col = colorOf(c.id);
          const pts = polyline(v.sample_times_utc, v.sample_altitudes_deg);
          const windows = slots
            .filter((sl) => sl.target.id === c.id)
            .map((sl): [number, number] => [Date.parse(sl.start_utc), Date.parse(sl.end_utc)]);
          const runs = windows.length
            ? sessionRuns(v.sample_times_utc.map(Date.parse), v.sample_altitudes_deg, windows)
            : [];
          return (
            <g key={c.id}>
              {pts && (
                <polyline
                  points={pts}
                  fill="none"
                  stroke={col}
                  strokeWidth={windows.length ? 1.2 : 2.4}
                  strokeDasharray={windows.length ? "3 3" : undefined}
                  opacity={windows.length ? 0.75 : 1}
                />
              )}
              {runs.map((run, k) => (
                <polyline
                  key={k}
                  points={run.map(([ms, a]) => `${xOfMs(ms).toFixed(1)},${yOf(a).toFixed(1)}`).join(" ")}
                  fill="none"
                  stroke={col}
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              ))}
              {v.transit_utc && v.transit_altitude_deg !== null && v.transit_altitude_deg > 0 && (
                <polygon
                  transform={`translate(${xOf(v.transit_utc)}, ${yOf(v.transit_altitude_deg)})`}
                  points="0,-5 4,0 0,5 -4,0"
                  fill={col}
                  stroke="var(--bg)"
                />
              )}
            </g>
          );
        })}

        {marks.map((m) => (
          <g key={m.index}>
            <circle cx={m.x} cy={m.y} r={2.2} fill="var(--text)" />
            <text x={m.x} y={m.y - 6} textAnchor="middle" className="m-chart-mark">
              {m.label}
            </text>
          </g>
        ))}

        {hasCloudRibbon && (
          <g aria-label="Couverture nuageuse horaire">
            {cloudSegments.map((seg, i) => (
              <rect
                key={i}
                x={ML + seg.startFrac * PW}
                y={MT + PH + 4}
                width={Math.max(1, (seg.endFrac - seg.startFrac) * PW)}
                height={6}
                fill={CLOUD_LEVEL_COLOR[seg.level]}
                opacity={0.82}
              />
            ))}
          </g>
        )}

        {showNow && nowMs !== null && (() => {
          const xNow = xOfMs(nowMs);
          const labelLeft = xNow > ML + PW - 64;
          return (
            <g pointerEvents="none" className="m-chart-now">
              <line
                x1={xNow}
                y1={MT}
                x2={xNow}
                y2={MT + PH}
                stroke="var(--danger)"
                strokeWidth={1.6}
                strokeDasharray="4 2"
              />
              <text
                x={labelLeft ? xNow - 3 : xNow + 3}
                y={MT + 10}
                textAnchor={labelLeft ? "end" : "start"}
                fill="var(--danger)"
                fontSize={9}
                fontWeight={700}
              >
                Maintenant
              </text>
            </g>
          );
        })()}

        {readout && (
          <g pointerEvents="none">
            <line
              x1={xOf(readout.iso)}
              y1={MT}
              x2={xOf(readout.iso)}
              y2={MT + PH}
              stroke="var(--text-muted)"
              strokeDasharray="3 3"
            />
            {readout.altDeg >= 0 && (
              <circle
                cx={xOf(readout.iso)}
                cy={yOf(readout.altDeg)}
                r={4.5}
                fill={colorOf(readout.curve.id)}
                stroke="var(--bg)"
                strokeWidth={1.4}
              />
            )}
            <circle
              cx={xOf(readout.iso)}
              cy={yOf(readout.horizonDeg)}
              r={3.2}
              fill="var(--horizon-stroke)"
              stroke="var(--bg)"
            />
          </g>
        )}
      </svg>

      <div className="m-chart-readout" aria-live="polite">
        {readout ? (
          <>
            <strong style={{ color: colorOf(readout.curve.id) }}>
              {formatLocalTime(readout.iso, site.timezone)} · {readout.curve.id}
            </strong>
            <span>
              Cap {formatCardinal(readout.azDeg)} {Math.round(readout.azDeg)}° · hauteur{" "}
              {readout.altDeg >= 0 ? `${readout.altDeg.toFixed(0)}°` : "sous l'horizon"}
            </span>
            <span className="m-muted">
              {horizonText(site, readout)}
              {readout.moonAltDeg !== null ? ` · Lune ${readout.moonAltDeg.toFixed(0)}°` : ""}
              {readout.cloudPct !== null ? ` · Nuages ${Math.round(readout.cloudPct)} %` : ""}
            </span>
          </>
        ) : (
          <span className="m-muted">
            Touchez ou glissez sur la courbe : heure, cap, hauteur, obstacle et Lune.
          </span>
        )}
      </div>

      <div className="m-chart-legend">
        {curves.length > 1 &&
          curves.map((c) => (
            <span key={c.id}>
              <i style={{ background: colorOf(c.id) }} />
              {c.id}
            </span>
          ))}
        <span>
          <i className="m-chart-moon" />
          Lune {moon.illumination_pct.toFixed(0)} %
        </span>
        <span>◆ {isSmartTelescope ? "Culmination" : "Méridien"}</span>
        {site.horizon_points.length > 0 && (
          <span>
            <i className="m-chart-horizon" />
            Horizon dans l'axe
          </span>
        )}
        {hasCloudRibbon && (
          <span>
            <i className="m-chart-clouds" />
            Ruban nuageux
          </span>
        )}
      </div>
      {unseen && (
        <p className="m-chart-note">
          Obstacles plus hauts (jusqu'à {unseen.maxAltDeg}°
          {unseen.sectorLabel ? `, ${unseen.sectorLabel}` : ""}) hors des directions visées.
        </p>
      )}
    </div>
  );
}
