import { useEffect, useMemo, useState } from "react";
import type {
  MoonSummary,
  NightBounds,
  PlannedSlot,
  Site,
  TargetVisibility,
} from "../types/astro";
import {
  aboveHorizonRuns,
  buildHorizonMaskPath,
  interpolateAltAz,
  polarPoint,
} from "../utils/allSky";
import { formatCardinal, formatLocalTime } from "../utils/format";
import { rawHorizonAt } from "./AltitudeChart";

interface AllSkyChartProps {
  site: Site;
  nightBounds: NightBounds;
  moon: MoonSummary;
  slots?: PlannedSlot[];
  curves: Array<{
    id: string;
    label: string;
    visibility: TargetVisibility;
    color?: string;
  }>;
  isSmartTelescope?: boolean;
  nowMs?: number | null;
  compact?: boolean;
}

const SERIES_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];
const CARDINALS: Array<{ az: number; label: string; major: boolean }> = [
  { az: 0, label: "N", major: true },
  { az: 45, label: "NE", major: false },
  { az: 90, label: "E", major: true },
  { az: 135, label: "SE", major: false },
  { az: 180, label: "S", major: true },
  { az: 225, label: "SO", major: false },
  { az: 270, label: "O", major: true },
  { az: 315, label: "NO", major: false },
];

export function AllSkyChart({
  site,
  nightBounds,
  moon,
  slots = [],
  curves,
  isSmartTelescope = false,
  nowMs = null,
  compact = false,
}: AllSkyChartProps) {
  const tStart = Date.parse(nightBounds.night_start_utc);
  const tEnd = Date.parse(nightBounds.night_end_utc);
  const spanMs = Math.max(60_000, tEnd - tStart);
  const isLiveNow = nowMs !== null && nowMs >= tStart && nowMs <= tEnd;

  const initialMs = () => (isLiveNow && nowMs !== null ? nowMs : tStart + spanMs * 0.5);

  const [cursorMs, setCursorMs] = useState<number>(initialMs);
  const [playing, setPlaying] = useState(false);

  // Recale le curseur quand la nuit change
  useEffect(() => {
    setPlaying(false);
    setCursorMs(isLiveNow && nowMs !== null ? nowMs : tStart + spanMs * 0.5);
  }, [nightBounds.night_start_utc, nightBounds.night_end_utc]);

  // Animation douce à travers la nuit (pas de 10 min toutes les 120 ms)
  useEffect(() => {
    if (!playing) return;
    const stepMs = 10 * 60_000;
    const id = window.setInterval(() => {
      setCursorMs((prev) => {
        const next = prev + stepMs;
        return next > tEnd ? tStart : next;
      });
    }, 120);
    return () => window.clearInterval(id);
  }, [playing, tStart, tEnd]);

  const S = 380;
  const cx = S / 2;
  const cy = S / 2;
  const R = 152;

  const horizonMask = useMemo(
    () => buildHorizonMaskPath(site, cx, cy, R, 2),
    [site, cx, cy, R],
  );

  const minAltRadius = R * (1 - Math.max(0, Math.min(89, site.min_useful_altitude_deg)) / 90);
  const moonRuns = useMemo(
    () => aboveHorizonRuns(moon.sample_times_utc, moon.sample_altitudes_deg, moon.sample_azimuths_deg),
    [moon],
  );
  const moonNow = interpolateAltAz(
    moon.sample_times_utc,
    moon.sample_altitudes_deg,
    moon.sample_azimuths_deg,
    cursorMs,
  );

  const curveViews = curves.map((c, idx) => {
    const color = c.color ?? SERIES_COLORS[idx % SERIES_COLORS.length];
    const v = c.visibility;
    const fullRuns = aboveHorizonRuns(
      v.sample_times_utc,
      v.sample_altitudes_deg,
      v.sample_azimuths_deg,
    );
    const slotWindows = slots
      .filter((sl) => sl.target.id === c.id)
      .map((sl): [number, number] => [Date.parse(sl.start_utc), Date.parse(sl.end_utc)]);
    const activeRuns = slotWindows.flatMap((win) =>
      aboveHorizonRuns(v.sample_times_utc, v.sample_altitudes_deg, v.sample_azimuths_deg, win),
    );
    const pos = interpolateAltAz(
      v.sample_times_utc,
      v.sample_altitudes_deg,
      v.sample_azimuths_deg,
      cursorMs,
    );
    const transitPos =
      v.transit_utc && v.transit_altitude_deg !== null && v.transit_altitude_deg > 0
        ? interpolateAltAz(
            v.sample_times_utc,
            v.sample_altitudes_deg,
            v.sample_azimuths_deg,
            Date.parse(v.transit_utc),
          )
        : null;
    const isActiveInSlot = slotWindows.some(([s, e]) => cursorMs >= s && cursorMs <= e);
    const obsAlt = pos ? Math.max(rawHorizonAt(site, pos.azDeg), site.min_useful_altitude_deg) : 0;
    const marginDeg = pos ? pos.altDeg - obsAlt : -90;
    return {
      ...c,
      color,
      fullRuns,
      activeRuns,
      hasSlots: slotWindows.length > 0,
      pos,
      transitPos,
      isActiveInSlot,
      obsAlt,
      marginDeg,
    };
  });

  const toPolyline = (pts: Array<{ altDeg: number; azDeg: number }>) =>
    pts
      .map((p) => {
        const xy = polarPoint(p.altDeg, p.azDeg, cx, cy, R);
        return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
      })
      .join(" ");

  const cursorIso = new Date(cursorMs).toISOString();

  return (
    <div className="col" style={{ gap: "0.55rem" }}>
      <div className={compact ? "col" : "allsky-layout"}>
        <div className="allsky-svg-wrap">
          <svg
            viewBox={`0 0 ${S} ${S}`}
            className="allsky-svg"
            role="img"
            aria-label={`Carte polaire du ciel 360° à ${formatLocalTime(cursorIso, site.timezone)}`}
          >
            {/* Disque ciel */}
            <circle
              cx={cx}
              cy={cy}
              r={R}
              fill="var(--chart-bg)"
              stroke="var(--border-strong)"
              strokeWidth={1.2}
            />

            {/* Plancher d'altitude minimale utile (anneau extérieur) */}
            {site.min_useful_altitude_deg > 0 && (
              <>
                <path
                  d={`M ${cx},${cy - R} A ${R},${R} 0 1,0 ${cx},${cy + R} A ${R},${R} 0 1,0 ${cx},${cy - R} Z M ${cx},${cy - minAltRadius} A ${minAltRadius},${minAltRadius} 0 1,0 ${cx},${cy + minAltRadius} A ${minAltRadius},${minAltRadius} 0 1,0 ${cx},${cy - minAltRadius} Z`}
                  fill="var(--horizon-fill)"
                  fillRule="evenodd"
                  opacity={0.55}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={minAltRadius}
                  fill="none"
                  stroke="var(--floor-stroke)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
              </>
            )}

            {/* Masque d'horizon réel sur 360° */}
            {site.horizon_points.length > 0 && (
              <>
                <path
                  d={horizonMask.maskPath}
                  fill="var(--horizon-fill)"
                  fillRule="evenodd"
                  opacity={0.9}
                />
                <path
                  d={horizonMask.outlinePath}
                  fill="none"
                  stroke="var(--horizon-stroke)"
                  strokeWidth={1.4}
                />
              </>
            )}

            {/* Cercles d'altitude 30° et 60° + croix Zénith */}
            {[30, 60].map((alt) => {
              const r = R * (1 - alt / 90);
              return (
                <g key={alt}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke="var(--chart-grid)"
                    strokeWidth={0.8}
                  />
                  <text
                    x={cx + 3}
                    y={cy - r + 10}
                    fill="var(--text-muted)"
                    fontSize={9}
                    className="mono"
                  >
                    {alt}°
                  </text>
                </g>
              );
            })}

            {/* Axes Est-Ouest et Méridien Nord-Sud */}
            <line
              x1={cx - R}
              y1={cy}
              x2={cx + R}
              y2={cy}
              stroke="var(--chart-grid)"
              strokeWidth={0.7}
            />
            <line
              x1={cx}
              y1={cy - R}
              x2={cx}
              y2={cy + R}
              stroke="var(--chart-grid)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <circle cx={cx} cy={cy} r={2} fill="var(--text-muted)" opacity={0.7} />

            {/* Repères cardinaux autour de l'horizon */}
            {CARDINALS.map(({ az, label, major }) => {
              const p = polarPoint(0, az, cx, cy, R + 14);
              return (
                <text
                  key={label}
                  x={p.x}
                  y={p.y + 3.5}
                  textAnchor="middle"
                  fill={major ? "var(--text)" : "var(--text-muted)"}
                  fontSize={major ? 11 : 9}
                  fontWeight={major ? 700 : 500}
                  className="mono"
                >
                  {label}
                </text>
              );
            })}

            {/* Arc lunaire + position de la Lune à l'heure du curseur */}
            {moonRuns.map((run, i) => (
              <polyline
                key={`moon-${i}`}
                points={toPolyline(run)}
                fill="none"
                stroke="var(--moon-stroke)"
                strokeWidth={1.3}
                strokeDasharray="4 4"
                opacity={0.75}
              />
            ))}
            {moonNow && moonNow.altDeg >= 0 && (() => {
              const mp = polarPoint(moonNow.altDeg, moonNow.azDeg, cx, cy, R);
              return (
                <g>
                  <circle
                    cx={mp.x}
                    cy={mp.y}
                    r={6}
                    fill="var(--moon-stroke)"
                    stroke="var(--bg)"
                    strokeWidth={1.4}
                  >
                    <title>{`Lune (${moon.illumination_pct.toFixed(0)} %) : ${moonNow.altDeg.toFixed(0)}° au ${formatCardinal(moonNow.azDeg)} (${Math.round(moonNow.azDeg)}°)`}</title>
                  </circle>
                  <text
                    x={mp.x + 9}
                    y={mp.y + 3.5}
                    fill="var(--moon-stroke)"
                    fontSize={9.5}
                    fontWeight={600}
                    className="mono"
                  >
                    ☾
                  </text>
                </g>
              );
            })()}

            {/* Trajectoires et positions instantanées des cibles */}
            {curveViews.map((cv) => (
              <g key={cv.id}>
                {cv.fullRuns.map((run, ri) => (
                  <polyline
                    key={`full-${ri}`}
                    points={toPolyline(run)}
                    fill="none"
                    stroke={cv.color}
                    strokeWidth={cv.hasSlots ? 1.2 : 2.2}
                    strokeDasharray={cv.hasSlots ? "3 3" : undefined}
                    opacity={cv.hasSlots ? 0.65 : 0.9}
                  />
                ))}
                {cv.activeRuns.map((run, ri) => (
                  <polyline
                    key={`act-${ri}`}
                    points={toPolyline(run)}
                    fill="none"
                    stroke={cv.color}
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                ))}
                {cv.transitPos && cv.transitPos.altDeg > 0 && (() => {
                  const tp = polarPoint(cv.transitPos.altDeg, cv.transitPos.azDeg, cx, cy, R);
                  return (
                    <g transform={`translate(${tp.x.toFixed(1)}, ${tp.y.toFixed(1)})`}>
                      <polygon
                        points="0,-5 4.5,0 0,5 -4.5,0"
                        fill={cv.color}
                        stroke="var(--bg)"
                        strokeWidth={1}
                      >
                        <title>{`${isSmartTelescope ? "Culmination" : "Méridien"} ${cv.id}`}</title>
                      </polygon>
                    </g>
                  );
                })()}
                {cv.pos && cv.pos.altDeg >= 0 && (() => {
                  const pt = polarPoint(cv.pos.altDeg, cv.pos.azDeg, cx, cy, R);
                  const masked = cv.marginDeg < 0;
                  return (
                    <g>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={cv.isActiveInSlot ? 5.5 : 4.2}
                        fill={masked ? "var(--bg)" : cv.color}
                        stroke={cv.color}
                        strokeWidth={cv.isActiveInSlot ? 2.2 : 1.6}
                      >
                        <title>{`${cv.id} : alt ${cv.pos.altDeg.toFixed(0)}°, az ${Math.round(cv.pos.azDeg)}° ${formatCardinal(cv.pos.azDeg)} (marge ${cv.marginDeg >= 0 ? "+" : ""}${cv.marginDeg.toFixed(0)}°)`}</title>
                      </circle>
                      <text
                        x={pt.x + 8}
                        y={pt.y - 5}
                        fill={cv.color}
                        fontSize={10}
                        fontWeight={700}
                        className="mono"
                      >
                        {cv.id}
                      </text>
                    </g>
                  );
                })()}
              </g>
            ))}

            {/* Horodatage discret en haut à gauche */}
            <text x={10} y={18} fill="var(--text)" fontSize={11} fontWeight={700} className="mono">
              {formatLocalTime(cursorIso, site.timezone)}
            </text>
            <text x={S - 10} y={18} textAnchor="end" fill="var(--text-muted)" fontSize={9.5}>
              Zénith au centre · Est à gauche
            </text>
          </svg>
        </div>

        {/* Panneau de contrôle horaire et lecture instantanée */}
        <div className="allsky-panel col" style={{ gap: "0.55rem" }}>
          <div className="col" style={{ gap: "0.3rem" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <strong className="mono" style={{ fontSize: "0.95rem" }}>
                Ciel à {formatLocalTime(cursorIso, site.timezone)}
              </strong>
              <div className="row" style={{ gap: "0.25rem" }}>
                <button
                  type="button"
                  className={`btn btn-sm ${playing ? "btn-primary" : ""}`}
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? "⏸ Pause" : "▶ Animer"}
                </button>
                {isLiveNow && nowMs !== null && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setPlaying(false);
                      setCursorMs(nowMs);
                    }}
                  >
                    Maintenant
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              aria-label="Heure d'observation sur la carte du ciel"
              min={tStart}
              max={tEnd}
              step={5 * 60_000}
              value={Math.max(tStart, Math.min(tEnd, cursorMs))}
              onChange={(e) => {
                setPlaying(false);
                setCursorMs(Number(e.target.value));
              }}
            />
            <div
              className="row muted mono"
              style={{ justifyContent: "space-between", fontSize: "0.75rem" }}
            >
              <span>{formatLocalTime(nightBounds.night_start_utc, site.timezone)}</span>
              <span>{formatLocalTime(nightBounds.night_end_utc, site.timezone)}</span>
            </div>
          </div>

          <div className="col" style={{ gap: "0.35rem" }}>
            {curveViews.map((cv) => (
              <div
                key={cv.id}
                className="stat-box col"
                style={{ padding: "0.45rem 0.6rem", gap: "0.18rem" }}
              >
                <div className="row" style={{ justifyContent: "space-between", gap: "0.3rem" }}>
                  <span className="row" style={{ gap: "0.35rem" }}>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background: cv.color,
                        display: "inline-block",
                      }}
                    />
                    <strong className="mono">{cv.id}</strong>
                  </span>
                  {cv.isActiveInSlot && <span className="badge badge-success">Créneau actif</span>}
                  {!cv.pos || cv.pos.altDeg < 0 ? (
                    <span className="badge">Sous l'horizon</span>
                  ) : cv.marginDeg < 0 ? (
                    <span className="badge badge-warning">Masquée</span>
                  ) : null}
                </div>
                {cv.pos && cv.pos.altDeg >= 0 && (
                  <div className="muted mono" style={{ fontSize: "0.78rem" }}>
                    Alt {cv.pos.altDeg.toFixed(0)}° · Az {Math.round(cv.pos.azDeg)}°{" "}
                    {formatCardinal(cv.pos.azDeg)} · Marge{" "}
                    {cv.marginDeg >= 0 ? `+${cv.marginDeg.toFixed(0)}°` : `${cv.marginDeg.toFixed(0)}°`}
                  </div>
                )}
              </div>
            ))}

            {moonNow && (
              <div
                className="stat-box row mono muted"
                style={{ padding: "0.4rem 0.6rem", justifyContent: "space-between", fontSize: "0.78rem" }}
              >
                <span>☾ Lune ({moon.illumination_pct.toFixed(0)} %)</span>
                <span>
                  {moonNow.altDeg >= 0
                    ? `Alt ${moonNow.altDeg.toFixed(0)}° · ${formatCardinal(moonNow.azDeg)} ${Math.round(moonNow.azDeg)}°`
                    : "Couchée"}
                </span>
              </div>
            )}
          </div>

          <div className="muted" style={{ fontSize: "0.74rem", lineHeight: 1.35 }}>
            {site.horizon_points.length > 0
              ? `Masque 360° complet de « ${site.name} » (obstacle max ${Math.round(horizonMask.maxObstacleDeg)}°, plancher ${Math.round(site.min_useful_altitude_deg)}°).`
              : `Horizon plat (plancher ${Math.round(site.min_useful_altitude_deg)}°). Ajoutez vos obstacles dans Sites & Horizons.`}
          </div>
        </div>
      </div>
    </div>
  );
}
