import type {
  MoonSummary,
  NightBounds,
  PlannedSlot,
  Site,
  TargetVisibility,
} from "../types/astro";
import { formatLocalTime } from "../utils/format";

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
}

const SERIES_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

function horizonAt(site: Site, az: number): number {
  const pts = site.horizon_points;
  if (!pts.length) return site.min_useful_altitude_deg;
  const sorted = [...pts].sort((a, b) => a.azimuth_deg - b.azimuth_deg);
  const w = ((az % 360) + 360) % 360;
  const ext = [
    { azimuth_deg: sorted[sorted.length - 1].azimuth_deg - 360, altitude_deg: sorted[sorted.length - 1].altitude_deg },
    ...sorted,
    { azimuth_deg: sorted[0].azimuth_deg + 360, altitude_deg: sorted[0].altitude_deg },
  ];
  let h = 0;
  for (let i = 0; i < ext.length - 1; i++) {
    if (w >= ext[i].azimuth_deg && w <= ext[i + 1].azimuth_deg) {
      const span = ext[i + 1].azimuth_deg - ext[i].azimuth_deg || 1;
      h = ext[i].altitude_deg + ((w - ext[i].azimuth_deg) / span) * (ext[i + 1].altitude_deg - ext[i].altitude_deg);
      break;
    }
  }
  return Math.max(h, site.min_useful_altitude_deg);
}

export function AltitudeChart({
  site,
  nightBounds,
  moon,
  slots = [],
  curves,
  isSmartTelescope = false,
  height = 260,
}: AltitudeChartProps) {
  const W = 760;
  const H = height;
  const ml = 42;
  const mr = 18;
  const mt = 24;
  const mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;

  const tStart = new Date(nightBounds.night_start_utc).getTime();
  const tEnd = new Date(nightBounds.night_end_utc).getTime();
  const spanMs = Math.max(60_000, tEnd - tStart);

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

  // Silhouette réelle de l'horizon dessinée en continu sur 100 % de la nuit :
  // - 1 courbe : le long de l'azimut de cette cible sur toute la nuit
  // - multi-cibles : partition continue [tStart, tEnd] sans trou (avant, pendant et entre les créneaux)
  const fullNightHorizon: { path: string; line: string } | null = (() => {
    const refCurve = curves.find((c) => c.visibility.sample_times_utc.length > 1);
    if (!refCurve) return null;

    if (curves.length === 1 || slots.length === 0) {
      const v = refCurve.visibility;
      const pts = v.sample_times_utc.map((t, i) => {
        const h = horizonAt(site, v.sample_azimuths_deg[i] ?? 0);
        return `${xOf(t).toFixed(1)},${yOf(h).toFixed(1)}`;
      });
      return {
        path: `M ${ml},${yOf(0)} L ${pts.join(" L ")} L ${ml + pw},${yOf(0)} Z`,
        line: pts.join(" "),
      };
    }

    // Pour chaque échantillon temporel de la nuit, sélectionne la cible du créneau actif
    // ou de la plage qui couvre cet instant (couverture continue de début à fin de nuit).
    const orderedSlots = [...slots].sort(
      (a, b) => new Date(a.start_utc).getTime() - new Date(b.start_utc).getTime(),
    );
    const times = refCurve.visibility.sample_times_utc;
    const pts: string[] = [];

    for (let i = 0; i < times.length; i++) {
      const ms = new Date(times[i]).getTime();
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
      const match = curves.find((c) => c.id === chosenSlot.target.id) ?? refCurve;
      const az = match.visibility.sample_azimuths_deg[i] ?? 0;
      const h = horizonAt(site, az);
      pts.push(`${xOf(times[i]).toFixed(1)},${yOf(h).toFixed(1)}`);
    }

    if (pts.length < 2) return null;
    return {
      path: `M ${ml},${yOf(0)} L ${pts.join(" L ")} L ${ml + pw},${yOf(0)} Z`,
      line: pts.join(" "),
    };
  })();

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
        style={{
          width: "100%",
          height: "auto",
          background: "var(--chart-bg)",
          borderRadius: 10,
          border: "1px solid var(--border)",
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

        {/* Masque d'horizon réel (obstacles) continu sur toute la nuit */}
        {fullNightHorizon && (
          <g>
            <path d={fullNightHorizon.path} fill="var(--horizon-fill)" />
            <polyline
              points={fullNightHorizon.line}
              fill="none"
              stroke="var(--horizon-stroke)"
              strokeWidth={1.5}
            />
          </g>
        )}

        {/* Bandes des créneaux attribués */}
        {slots.map((slot, idx) => {
          const col = SERIES_COLORS[idx % SERIES_COLORS.length];
          const x0 = xOf(slot.start_utc);
          const x1 = xOf(slot.end_utc);
          return (
            <g key={`${slot.target.id}-${idx}`}>
              <rect
                x={x0}
                y={mt}
                width={Math.max(2, x1 - x0)}
                height={ph}
                fill={col}
                opacity={0.09}
              />
              <rect x={x0} y={mt} width={Math.max(2, x1 - x0)} height={4} fill={col} />
            </g>
          );
        })}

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

          return (
            <g key={c.id}>
              {pts && (
                <polyline points={pts} fill="none" stroke={col} strokeWidth={2.3} />
              )}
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
          <span className="row muted" style={{ gap: "0.35rem" }}>
            <span
              style={{
                width: 12,
                height: 8,
                background: "var(--horizon-fill)",
                borderTop: "1.5px solid var(--horizon-stroke)",
                display: "inline-block",
              }}
            />
            Obstacles horizon ({site.name})
          </span>
        )}
      </div>
    </div>
  );
}
