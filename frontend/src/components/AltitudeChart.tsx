import { useState, type MouseEvent } from "react";
import type {
  MoonSummary,
  NightBounds,
  PlannedSlot,
  Site,
  TargetVisibility,
  WeatherHour,
} from "../types/astro";
import { formatCardinal, formatLocalTime, sectorCrossings } from "../utils/format";
import { cloudCoverAt, cloudSegmentsForNight } from "../utils/liveNight";
import type { WeatherLevel } from "../utils/weather";

interface AltitudeChartProps {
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
  height?: number;
  /** Instant courant (ms) pour afficher le curseur « Maintenant » pendant la nuit. */
  nowMs?: number | null;
  /** Prévisions horaires pour dessiner le ruban nuageux sous l'axe du temps. */
  weatherHours?: WeatherHour[];
}

const CLOUD_LEVEL_COLOR: Record<WeatherLevel, string> = {
  good: "var(--success)",
  mid: "var(--warning)",
  bad: "var(--danger)",
  na: "var(--border-strong)",
};

const SERIES_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];

export function rawHorizonAt(site: Site, az: number): number {
  const pts = site.horizon_points;
  if (!pts.length) return 0;
  const sorted = [...pts].sort((a, b) => a.azimuth_deg - b.azimuth_deg);
  const w = ((az % 360) + 360) % 360;
  const ext = [
    { azimuth_deg: sorted[sorted.length - 1].azimuth_deg - 360, altitude_deg: sorted[sorted.length - 1].altitude_deg },
    ...sorted,
    { azimuth_deg: sorted[0].azimuth_deg + 360, altitude_deg: sorted[0].altitude_deg },
  ];
  for (let i = 0; i < ext.length - 1; i++) {
    if (w >= ext[i].azimuth_deg && w <= ext[i + 1].azimuth_deg) {
      const span = ext[i + 1].azimuth_deg - ext[i].azimuth_deg || 1;
      return ext[i].altitude_deg + ((w - ext[i].azimuth_deg) / span) * (ext[i + 1].altitude_deg - ext[i].altitude_deg);
    }
  }
  return 0;
}

export interface HorizonSample {
  targetId: string;
  x: number;
  rawAltDeg: number;
  effAltDeg: number;
  y: number;
}

export interface HorizonSegment {
  targetId: string;
  path: string;
  line: string;
  boundaryX: number | null;
}

/**
 * Découpe la silhouette d'horizon en segments distincts par cible active afin
 * d'éviter une pente artificielle entre deux directions différentes lors d'un
 * changement de créneau.
 */
export function buildHorizonSegments(
  samples: HorizonSample[],
  yZero: number,
  xLeft: number,
  xRight: number,
): { segments: HorizonSegment[]; plottedMaxRawDeg: number } {
  if (samples.length < 2) return { segments: [], plottedMaxRawDeg: 0 };

  const groups: HorizonSample[][] = [];
  let plottedMaxRawDeg = 0;

  for (const s of samples) {
    if (s.rawAltDeg > plottedMaxRawDeg) plottedMaxRawDeg = s.rawAltDeg;
    const current = groups[groups.length - 1];
    if (!current || current[0].targetId !== s.targetId) {
      groups.push([s]);
    } else {
      current.push(s);
    }
  }

  const segments: HorizonSegment[] = groups.map((group, idx) => {
    const prevGroup = idx > 0 ? groups[idx - 1] : null;
    const nextGroup = idx + 1 < groups.length ? groups[idx + 1] : null;

    const boundaryX = prevGroup
      ? (prevGroup[prevGroup.length - 1].x + group[0].x) / 2
      : null;
    const segStartX = boundaryX ?? xLeft;
    const segEndX = nextGroup
      ? (group[group.length - 1].x + nextGroup[0].x) / 2
      : xRight;

    const first = group[0];
    const last = group[group.length - 1];
    const pts: string[] = [];

    if (segStartX < first.x - 0.1) {
      pts.push(`${segStartX.toFixed(1)},${first.y.toFixed(1)}`);
    }
    for (const s of group) {
      pts.push(`${s.x.toFixed(1)},${s.y.toFixed(1)}`);
    }
    if (segEndX > last.x + 0.1) {
      pts.push(`${segEndX.toFixed(1)},${last.y.toFixed(1)}`);
    }

    return {
      targetId: first.targetId,
      path: `M ${segStartX.toFixed(1)},${yZero.toFixed(1)} L ${pts.join(" L ")} L ${segEndX.toFixed(1)},${yZero.toFixed(1)} Z`,
      line: pts.join(" "),
      boundaryX,
    };
  });

  return { segments, plottedMaxRawDeg };
}

export interface UnseenHorizonSummary {
  maxAltDeg: number;
  sectorLabel: string | null;
}

/**
 * Détecte si le profil 360° du site comporte des obstacles nettement plus hauts
 * (>= +10°) dans des directions non parcourues par les cibles affichées.
 */
export function summarizeUnseenHorizon(
  site: Pick<Site, "horizon_points" | "min_useful_altitude_deg">,
  plottedMaxRawDeg: number,
): UnseenHorizonSummary | null {
  const pts = site.horizon_points;
  if (!pts.length) return null;

  let maxAlt = 0;
  for (const p of pts) {
    if (p.altitude_deg > maxAlt) maxAlt = p.altitude_deg;
  }
  const visibleRef = Math.max(plottedMaxRawDeg, site.min_useful_altitude_deg);
  if (maxAlt < visibleRef + 10) return null;

  const peakPts = pts
    .filter((p) => p.altitude_deg >= maxAlt - 5)
    .sort((a, b) => a.azimuth_deg - b.azimuth_deg);

  if (peakPts.length === 1) {
    return {
      maxAltDeg: Math.round(maxAlt),
      sectorLabel: `au ${formatCardinal(peakPts[0].azimuth_deg)}`,
    };
  }

  let maxGap = -1;
  let maxGapIdx = 0;
  for (let i = 0; i < peakPts.length; i++) {
    const next = peakPts[(i + 1) % peakPts.length];
    const gap = (next.azimuth_deg - peakPts[i].azimuth_deg + 360) % 360;
    if (gap > maxGap) {
      maxGap = gap;
      maxGapIdx = i;
    }
  }

  if (maxGap < 90) {
    return { maxAltDeg: Math.round(maxAlt), sectorLabel: null };
  }

  const startAz = peakPts[(maxGapIdx + 1) % peakPts.length].azimuth_deg;
  const endAz = peakPts[maxGapIdx].azimuth_deg;
  const cStart = formatCardinal(startAz);
  const cEnd = formatCardinal(endAz);
  const sectorLabel = cStart === cEnd ? `au ${cStart}` : `secteur ${cStart}–${cEnd}`;

  return { maxAltDeg: Math.round(maxAlt), sectorLabel };
}

/**
 * Tronçons [ms, altitude] d'une courbe compris dans les créneaux de la cible,
 * bornes interpolées pour que le trait épais commence et finisse pile au créneau.
 */
export function sessionRuns(
  times: number[],
  alts: number[],
  windows: Array<[number, number]>,
): Array<Array<[number, number]>> {
  const altAt = (ms: number): number | null => {
    for (let i = 0; i < times.length - 1; i++) {
      if (ms >= times[i] && ms <= times[i + 1]) {
        const span = times[i + 1] - times[i] || 1;
        return alts[i] + ((ms - times[i]) / span) * (alts[i + 1] - alts[i]);
      }
    }
    return null;
  };
  return windows
    .map(([s, e]) => {
      const pts: Array<[number, number]> = [];
      const push = (ms: number, a: number | null) => {
        if (a !== null && a >= 0 && (pts.length === 0 || pts[pts.length - 1][0] !== ms)) {
          pts.push([ms, a]);
        }
      };
      push(s, altAt(s));
      times.forEach((t, i) => {
        if (t > s && t < e) push(t, alts[i]);
      });
      push(e, altAt(e));
      return pts;
    })
    .filter((run) => run.length > 0);
}

export function nearestSampleIndex(times: string[], targetMs: number): number {
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < times.length; i++) {
    const diff = Math.abs(new Date(times[i]).getTime() - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function AltitudeChart({
  site,
  nightBounds,
  moon,
  slots = [],
  curves,
  isSmartTelescope = false,
  height = 260,
  nowMs = null,
  weatherHours,
}: AltitudeChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const tStart = new Date(nightBounds.night_start_utc).getTime();
  const tEnd = new Date(nightBounds.night_end_utc).getTime();
  const spanMs = Math.max(60_000, tEnd - tStart);
  const cloudSegments = cloudSegmentsForNight(weatherHours, tStart, tEnd);
  const hasCloudRibbon = cloudSegments.length > 0;
  const showNow = nowMs !== null && nowMs >= tStart && nowMs <= tEnd;

  const W = 760;
  const H = height;
  const ml = 42;
  const mr = 18;
  const mt = 24;
  const mb = hasCloudRibbon ? 40 : 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;

  const xOf = (iso: string) => {
    const ms = new Date(iso).getTime();
    const frac = Math.max(0, Math.min(1, (ms - tStart) / spanMs));
    return ml + frac * pw;
  };
  const yOf = (alt: number) => mt + (1 - Math.max(0, Math.min(90, alt)) / 90) * ph;

  const timeTicks = Array.from({ length: 6 }, (_, i) => {
    const ms = tStart + (i / 5) * spanMs;
    return new Date(ms).toISOString();
  });

  const refCurve = curves.find((c) => c.visibility.sample_times_utc.length > 1) ?? null;
  const sampleTimes = refCurve?.visibility.sample_times_utc ?? [];
  const orderedSlots = [...slots].sort(
    (a, b) => new Date(a.start_utc).getTime() - new Date(b.start_utc).getTime(),
  );

  const activeCurveForTime = (ms: number) => {
    if (!refCurve) return null;
    if (curves.length === 1 || orderedSlots.length === 0) return refCurve;
    let chosenSlot = orderedSlots[orderedSlots.length - 1];
    for (let k = 0; k < orderedSlots.length; k++) {
      const nextStart =
        k + 1 < orderedSlots.length
          ? new Date(orderedSlots[k + 1].start_utc).getTime()
          : Infinity;
      if (ms < nextStart) {
        chosenSlot = orderedSlots[k];
        break;
      }
    }
    return curves.find((c) => c.id === chosenSlot.target.id) ?? refCurve;
  };

  // Silhouette réelle de l'horizon découpée par cible active :
  // - 1 courbe : le long de l'azimut de cette cible sur toute la nuit
  // - multi-cibles : un segment par créneau pour éviter un faux « mur » lors du changement de direction
  const { segments: horizonSegments, plottedMaxRawDeg } = (() => {
    if (!refCurve || sampleTimes.length < 2) {
      return { segments: [] as HorizonSegment[], plottedMaxRawDeg: 0 };
    }
    const samples: HorizonSample[] = sampleTimes.map((t, i) => {
      const match = activeCurveForTime(new Date(t).getTime()) ?? refCurve;
      const az = match.visibility.sample_azimuths_deg[i] ?? 0;
      const rawAltDeg = rawHorizonAt(site, az);
      const effAltDeg = Math.max(rawAltDeg, site.min_useful_altitude_deg);
      return {
        targetId: match.id,
        x: xOf(t),
        rawAltDeg,
        effAltDeg,
        y: yOf(effAltDeg),
      };
    });
    return buildHorizonSegments(samples, yOf(0), ml, ml + pw);
  })();

  const unseenHorizon = summarizeUnseenHorizon(site, plottedMaxRawDeg);

  // Plage d'azimut/cap parcourue sur chaque créneau (ex. "NE 56° → N 9°")
  const slotAzRanges = slots.map((slot) => {
    const match = curves.find((c) => c.id === slot.target.id) ?? refCurve;
    if (!match || match.visibility.sample_times_utc.length === 0) return null;
    const i0 = nearestSampleIndex(match.visibility.sample_times_utc, new Date(slot.start_utc).getTime());
    const i1 = nearestSampleIndex(match.visibility.sample_times_utc, new Date(slot.end_utc).getTime());
    const az0 = match.visibility.sample_azimuths_deg[i0];
    const az1 = match.visibility.sample_azimuths_deg[i1];
    if (az0 === undefined || az1 === undefined) return null;
    return {
      full: `${formatCardinal(az0)} ${Math.round(az0)}° → ${formatCardinal(az1)} ${Math.round(az1)}°`,
      compact: `${formatCardinal(az0)} → ${formatCardinal(az1)}`,
    };
  });

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    if (sampleTimes.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    if (svgX < ml || svgX > ml + pw) {
      setHoverIdx(null);
      return;
    }
    const frac = (svgX - ml) / pw;
    const targetMs = tStart + frac * spanMs;
    setHoverIdx(nearestSampleIndex(sampleTimes, targetMs));
  };

  const hoverInfo = (() => {
    if (hoverIdx === null || !refCurve || !sampleTimes[hoverIdx]) return null;
    const iso = sampleTimes[hoverIdx];
    const ms = new Date(iso).getTime();
    const match = activeCurveForTime(ms) ?? refCurve;
    const curveIndex = Math.max(0, curves.findIndex((c) => c.id === match.id));
    const color = match.color ?? SERIES_COLORS[curveIndex % SERIES_COLORS.length];
    const alt = match.visibility.sample_altitudes_deg[hoverIdx] ?? -10;
    const az = match.visibility.sample_azimuths_deg[hoverIdx] ?? 0;
    const rawHor = rawHorizonAt(site, az);
    const effHor = Math.max(rawHor, site.min_useful_altitude_deg);
    const moonIdx = moon.sample_times_utc.length > 0 ? nearestSampleIndex(moon.sample_times_utc, ms) : -1;
    const moonAlt = moonIdx >= 0 ? (moon.sample_altitudes_deg[moonIdx] ?? -10) : -10;
    const cloudPct = cloudCoverAt(weatherHours, ms);
    const x = xOf(iso);
    return { iso, x, match, color, alt, az, rawHor, effHor, moonAlt, cloudPct };
  })();

  const singleCurveAzRange = (() => {
    if (slots.length > 0 || curves.length !== 1 || !refCurve) return null;
    const azs = refCurve.visibility.sample_azimuths_deg;
    if (azs.length < 2) return null;
    const a0 = azs[0];
    const a1 = azs[azs.length - 1];
    return `${formatCardinal(a0)} ${Math.round(a0)}° → ${formatCardinal(a1)} ${Math.round(a1)}°`;
  })();

  // Repères cardinaux le long de la trajectoire (fiche d'une seule cible)
  const cardinalMarks =
    curves.length === 1 && refCurve
      ? sectorCrossings(
          refCurve.visibility.sample_azimuths_deg,
          refCurve.visibility.sample_altitudes_deg,
        ).map((m) => ({
          ...m,
          x: xOf(refCurve.visibility.sample_times_utc[m.index]),
          y: yOf(refCurve.visibility.sample_altitudes_deg[m.index]),
        }))
      : [];

  const moonPolyline = moon.sample_times_utc
    .map((t, i) => {
      const a = moon.sample_altitudes_deg[i] ?? -10;
      return a >= 0 ? `${xOf(t).toFixed(1)},${yOf(a).toFixed(1)}` : null;
    })
    .filter((p): p is string => p !== null)
    .join(" ");

  return (
    <div className="col" style={{ gap: "0.45rem" }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        style={{
          width: "100%",
          height: "auto",
          background: "var(--chart-bg)",
          borderRadius: 10,
          border: "1px solid var(--border)",
          cursor: sampleTimes.length > 1 ? "crosshair" : "default",
        }}
      >
        {/* Grille altitude */}
        {[0, 20, 40, 60, 80].map((alt) => (
          <g key={alt}>
            <line
              x1={ml}
              y1={yOf(alt)}
              x2={ml + pw}
              y2={yOf(alt)}
              stroke="var(--chart-grid)"
              strokeWidth={0.8}
            />
            <text
              x={ml - 6}
              y={yOf(alt) + 3.5}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize={10}
              className="mono"
            >
              {alt}°
            </text>
          </g>
        ))}

        {/* Graduations horaires locales */}
        {timeTicks.map((iso, idx) => (
          <g key={idx}>
            <line
              x1={xOf(iso)}
              y1={mt}
              x2={xOf(iso)}
              y2={mt + ph}
              stroke="var(--chart-grid)"
              strokeWidth={0.7}
            />
            <text
              x={xOf(iso)}
              y={H - 8}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={10}
              className="mono"
            >
              {formatLocalTime(iso, site.timezone)}
            </text>
          </g>
        ))}

        {/* Plancher d'altitude minimale utile */}
        <rect
          x={ml}
          y={yOf(site.min_useful_altitude_deg)}
          width={pw}
          height={yOf(0) - yOf(site.min_useful_altitude_deg)}
          fill="var(--horizon-fill)"
        />
        <line
          x1={ml}
          y1={yOf(site.min_useful_altitude_deg)}
          x2={ml + pw}
          y2={yOf(site.min_useful_altitude_deg)}
          stroke="var(--floor-stroke)"
          strokeWidth={1.2}
          strokeDasharray="5 4"
        />

        {/* Masque d'horizon réel (obstacles) suivi dans la direction de chaque cible active */}
        {horizonSegments.map((seg, idx) => (
          <g key={`horizon-${seg.targetId}-${idx}`}>
            <path d={seg.path} fill="var(--horizon-fill)" />
            <polyline
              points={seg.line}
              fill="none"
              stroke="var(--horizon-stroke)"
              strokeWidth={1.5}
            />
            {seg.boundaryX !== null && (
              <line
                x1={seg.boundaryX}
                y1={mt}
                x2={seg.boundaryX}
                y2={yOf(0)}
                stroke="var(--horizon-stroke)"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.55}
              />
            )}
          </g>
        ))}

        {/* Bandes des créneaux attribués + plage d'azimut/cap */}
        {slots.map((slot, idx) => {
          const col = SERIES_COLORS[idx % SERIES_COLORS.length];
          const x0 = xOf(slot.start_utc);
          const x1 = xOf(slot.end_utc);
          const width = Math.max(2, x1 - x0);
          const azRange = slotAzRanges[idx];
          const azText =
            azRange && width >= 136
              ? `Dir. ${azRange.full}`
              : azRange && width >= 104
                ? azRange.full
                : azRange && width >= 54
                  ? azRange.compact
                  : null;
          return (
            <g key={`${slot.target.id}-${idx}`}>
              <rect
                x={x0}
                y={mt}
                width={width}
                height={ph}
                fill={col}
                opacity={0.09}
              />
              <rect x={x0} y={mt} width={width} height={4} fill={col} />
              {azText && (
                <text
                  x={(x0 + x1) / 2}
                  y={mt - 7}
                  textAnchor="middle"
                  fill="var(--text)"
                  opacity={0.82}
                  fontSize={9.5}
                  className="mono"
                >
                  <title>{`Direction visée par ${slot.target.id} : ${azRange?.full ?? azText} (l'horizon gris suit cet azimut)`}</title>
                  {azText}
                </text>
              )}
            </g>
          );
        })}

        {/* Plage d'azimut en mode cible unique (fiche catalogue) */}
        {singleCurveAzRange && (
          <text
            x={ml + pw}
            y={mt - 7}
            textAnchor="end"
            fill="var(--text)"
            opacity={0.82}
            fontSize={9.5}
            className="mono"
          >
            Dir. : {singleCurveAzRange}
          </text>
        )}

        {/* Courbe lunaire */}
        {moonPolyline && (
          <polyline
            points={moonPolyline}
            fill="none"
            stroke="var(--moon-stroke)"
            strokeWidth={1.4}
            strokeDasharray="4 4"
            opacity={0.75}
          />
        )}

        {/* Courbes des cibles + marqueurs de transit au méridien */}
        {curves.map((c, idx) => {
          const col = c.color ?? SERIES_COLORS[idx % SERIES_COLORS.length];
          const v = c.visibility;
          const pts = v.sample_times_utc
            .map((t, i) => {
              const a = v.sample_altitudes_deg[i] ?? -10;
              return a >= 0 ? `${xOf(t).toFixed(1)},${yOf(a).toFixed(1)}` : null;
            })
            .filter((p): p is string => p !== null)
            .join(" ");

          // Créneaux de cette cible : trait épais pendant la session, pointillé fin hors session
          const windows = orderedSlots
            .filter((sl) => sl.target.id === c.id)
            .map((sl): [number, number] => [
              new Date(sl.start_utc).getTime(),
              new Date(sl.end_utc).getTime(),
            ]);
          const runs = windows.length
            ? sessionRuns(
                v.sample_times_utc.map((t) => new Date(t).getTime()),
                v.sample_times_utc.map((_, i) => v.sample_altitudes_deg[i] ?? -10),
                windows,
              )
            : [];

          return (
            <g key={c.id}>
              {pts && windows.length === 0 && (
                <polyline points={pts} fill="none" stroke={col} strokeWidth={2.3} />
              )}
              {pts && windows.length > 0 && (
                <polyline
                  points={pts}
                  fill="none"
                  stroke={col}
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
              )}
              {runs.map((run, k) => (
                <polyline
                  key={k}
                  points={run
                    .map(([ms, a]) => `${xOf(new Date(ms).toISOString()).toFixed(1)},${yOf(a).toFixed(1)}`)
                    .join(" ")}
                  fill="none"
                  stroke={col}
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              ))}
              {v.transit_utc && v.transit_altitude_deg !== null && v.transit_altitude_deg > 0 && (
                <g
                  transform={`translate(${xOf(v.transit_utc)}, ${yOf(v.transit_altitude_deg)})`}
                >
                  <polygon points="0,-6 5,0 0,6 -5,0" fill={col} stroke="var(--bg)" strokeWidth={1.2}>
                    <title>{`${isSmartTelescope ? "Culmination" : "Méridien"} ${c.id} : ${formatLocalTime(v.transit_utc, site.timezone)} (${v.transit_altitude_deg}°)`}</title>
                  </polygon>
                </g>
              )}
            </g>
          );
        })}

        {cardinalMarks.map((m) => (
          <g key={m.index} className="cardinal-mark" style={{ pointerEvents: "none" }}>
            <circle cx={m.x} cy={m.y} r={2.4} fill="var(--text)" />
            <text
              x={m.x}
              y={m.y - 7}
              textAnchor="middle"
              fill="var(--text)"
              fontSize={10}
              fontWeight={600}
              className="mono"
            >
              {m.label}
            </text>
          </g>
        ))}

        {/* Ruban nuageux horaire sous l'axe 0° */}
        {hasCloudRibbon && (
          <g aria-label="Couverture nuageuse horaire">
            {cloudSegments.map((seg, i) => {
              const x0 = ml + seg.startFrac * pw;
              const w = Math.max(1, (seg.endFrac - seg.startFrac) * pw);
              return (
                <rect
                  key={i}
                  x={x0}
                  y={mt + ph + 4}
                  width={w}
                  height={7}
                  fill={CLOUD_LEVEL_COLOR[seg.level]}
                  opacity={0.78}
                >
                  <title>{`Nuages prévus : ${Math.round(seg.cloudPct)} %`}</title>
                </rect>
              );
            })}
          </g>
        )}

        {/* Curseur temps réel « Maintenant » */}
        {showNow && nowMs !== null && (() => {
          const xNow = ml + ((nowMs - tStart) / spanMs) * pw;
          const labelLeft = xNow > ml + pw - 74;
          return (
            <g style={{ pointerEvents: "none" }} className="chart-now-cursor">
              <line
                x1={xNow}
                y1={mt}
                x2={xNow}
                y2={mt + ph}
                stroke="var(--danger)"
                strokeWidth={1.6}
                strokeDasharray="4 2"
              />
              <text
                x={labelLeft ? xNow - 4 : xNow + 4}
                y={mt + 11}
                textAnchor={labelLeft ? "end" : "start"}
                fill="var(--danger)"
                fontSize={9.5}
                fontWeight={700}
                className="mono"
              >
                Maintenant
              </text>
            </g>
          );
        })()}

        {/* Survol interactif : curseur vertical, points cible/horizon et infobulle */}
        {hoverInfo && (() => {
          const tipW = 232;
          const extraLines: string[] = [];
          if (hoverInfo.moonAlt >= 0) extraLines.push(`Lune : ${hoverInfo.moonAlt.toFixed(0)}°`);
          if (hoverInfo.cloudPct !== null) extraLines.push(`Nuages : ${Math.round(hoverInfo.cloudPct)} %`);
          const tipH = 68 + extraLines.length * 14;
          const flipLeft = hoverInfo.x > ml + pw * 0.56;
          const tipX = flipLeft
            ? Math.max(ml + 4, hoverInfo.x - tipW - 10)
            : Math.min(ml + pw - tipW - 4, hoverInfo.x + 10);
          const tipY = mt + 10;
          const card = formatCardinal(hoverInfo.az);
          const horizonLine =
            site.horizon_points.length > 0 && hoverInfo.rawHor > site.min_useful_altitude_deg
              ? `Obstacle au ${card} : ${hoverInfo.rawHor.toFixed(0)}° (marge ${hoverInfo.alt - hoverInfo.rawHor >= 0 ? "+" : ""}${(hoverInfo.alt - hoverInfo.rawHor).toFixed(0)}°)`
              : site.horizon_points.length > 0
                ? `Horizon au ${card} : ${site.min_useful_altitude_deg.toFixed(0)}° (obst. ${hoverInfo.rawHor.toFixed(0)}°)`
                : `Plancher : ${site.min_useful_altitude_deg.toFixed(0)}°`;

          return (
            <g style={{ pointerEvents: "none" }}>
              <line
                x1={hoverInfo.x}
                y1={mt}
                x2={hoverInfo.x}
                y2={mt + ph}
                stroke="var(--text-muted)"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.75}
              />
              {hoverInfo.alt >= 0 && (
                <circle
                  cx={hoverInfo.x}
                  cy={yOf(hoverInfo.alt)}
                  r={4.2}
                  fill={hoverInfo.color}
                  stroke="var(--bg)"
                  strokeWidth={1.4}
                />
              )}
              <circle
                cx={hoverInfo.x}
                cy={yOf(hoverInfo.effHor)}
                r={3.2}
                fill="var(--horizon-stroke)"
                stroke="var(--bg)"
                strokeWidth={1.2}
              />
              <g transform={`translate(${tipX}, ${tipY})`}>
                <rect
                  width={tipW}
                  height={tipH}
                  rx={6}
                  fill="var(--bg-elevated)"
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  opacity={0.95}
                />
                <text x={8} y={15} fill={hoverInfo.color} fontSize={10.5} fontWeight={600} className="mono">
                  {formatLocalTime(hoverInfo.iso, site.timezone)} · {hoverInfo.match.id}
                </text>
                <text x={8} y={30} fill="var(--text)" fontSize={10} className="mono">
                  Azimut : {formatCardinal(hoverInfo.az)} {Math.round(hoverInfo.az)}°
                </text>
                <text x={8} y={44} fill="var(--text)" fontSize={10} className="mono">
                  Hauteur cible : {hoverInfo.alt >= 0 ? `${hoverInfo.alt.toFixed(1)}°` : "sous l'horizon"}
                </text>
                <text x={8} y={58} fill="var(--text-muted)" fontSize={10} className="mono">
                  {horizonLine}
                </text>
                {extraLines.map((line, li) => (
                  <text key={li} x={8} y={72 + li * 14} fill="var(--text-muted)" fontSize={10} className="mono">
                    {line}
                  </text>
                ))}
              </g>
            </g>
          );
        })()}
      </svg>

      {/* Légende */}
      <div className="row" style={{ fontSize: "0.8rem" }}>
        {curves.map((c, idx) => (
          <span key={c.id} className="row" style={{ gap: "0.35rem" }}>
            <span
              style={{
                width: 12,
                height: 3,
                borderRadius: 2,
                background: c.color ?? SERIES_COLORS[idx % SERIES_COLORS.length],
                display: "inline-block",
              }}
            />
            <span>{c.label}</span>
          </span>
        ))}
        {orderedSlots.length > 0 && (
          <span className="row muted" style={{ gap: "0.35rem" }}>
            <span
              style={{
                width: 12,
                borderTop: "1.5px dashed var(--text-muted)",
                display: "inline-block",
              }}
            />
            Hors créneau
          </span>
        )}
        <span className="row muted" style={{ gap: "0.35rem" }}>
          <span
            style={{
              width: 12,
              borderTop: "2px dashed var(--moon-stroke)",
              display: "inline-block",
            }}
          />
          Lune ({moon.illumination_pct.toFixed(0)} %)
        </span>
        <span className="muted">
          ◆ {isSmartTelescope ? "Culmination (alt. max)" : "Passage au méridien"}
        </span>
        {site.horizon_points.length > 0 && (
          <span
            className="row muted"
            style={{ gap: "0.35rem" }}
            title="L'axe horizontal représente le temps : la silhouette grise indique uniquement la hauteur d'obstacle dans la direction (azimut) pointée par la cible active à cet instant, et non tout le profil 360° du site."
          >
            <span
              style={{
                width: 12,
                height: 8,
                background: "var(--horizon-fill)",
                borderTop: "1.5px solid var(--horizon-stroke)",
                display: "inline-block",
              }}
            />
            Horizon dans l'axe de la cible ({site.name})
          </span>
        )}
        {hasCloudRibbon && (
          <span
            className="row muted"
            style={{ gap: "0.3rem" }}
            title="Couverture nuageuse horaire prévue sous l'axe : vert ≤ 30 %, orange ≤ 60 %, rouge > 60 %"
          >
            <span
              style={{
                width: 16,
                height: 6,
                borderRadius: 2,
                background: "linear-gradient(90deg, var(--success) 33%, var(--warning) 33% 66%, var(--danger) 66%)",
                display: "inline-block",
              }}
            />
            Nuages horaires
          </span>
        )}
        {sampleTimes.length > 1 && (
          <span className="muted" style={{ marginLeft: "auto", fontSize: "0.75rem" }}>
            Survol : azimut &amp; obstacle en direct
          </span>
        )}
      </div>
      {site.horizon_points.length > 0 && sampleTimes.length > 1 && (
        <div className="muted" style={{ fontSize: "0.74rem", lineHeight: 1.35 }}>
          {unseenHorizon
            ? `ℹ L'horizon gris suit uniquement la direction de la cible active à chaque instant — vos obstacles plus élevés (jusqu'à ${unseenHorizon.maxAltDeg}°${unseenHorizon.sectorLabel ? `, ${unseenHorizon.sectorLabel}` : ""}) ne sont pas dans ces directions (profil 360° dans Sites & Horizons).`
            : "ℹ L'horizon gris suit la direction (azimut) de la cible active à chaque instant (profil 360° complet dans Sites & Horizons)."}
        </div>
      )}
    </div>
  );
}
