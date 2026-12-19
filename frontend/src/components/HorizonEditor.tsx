import { useMemo, useRef, useState } from "react";
import type { HorizonPoint } from "../types/astro";

interface HorizonEditorProps {
  points: HorizonPoint[];
  minUsefulAltitudeDeg: number;
  onChange: (next: HorizonPoint[]) => void;
}

const CARDINALS: Array<[number, string]> = [
  [0, "N"],
  [45, "NE"],
  [90, "E"],
  [135, "SE"],
  [180, "S"],
  [225, "SO"],
  [270, "O"],
  [315, "NO"],
  [360, "N"],
];

export function sortHorizon(pts: HorizonPoint[]): HorizonPoint[] {
  return [...pts].sort((a, b) => a.azimuth_deg - b.azimuth_deg);
}

export function interpAlt(sorted: HorizonPoint[], az: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0].altitude_deg;
  const wrapped = ((az % 360) + 360) % 360;
  const ext = [
    { azimuth_deg: sorted[sorted.length - 1].azimuth_deg - 360, altitude_deg: sorted[sorted.length - 1].altitude_deg },
    ...sorted,
    { azimuth_deg: sorted[0].azimuth_deg + 360, altitude_deg: sorted[0].altitude_deg },
  ];
  for (let i = 0; i < ext.length - 1; i++) {
    if (wrapped >= ext[i].azimuth_deg && wrapped <= ext[i + 1].azimuth_deg) {
      const span = ext[i + 1].azimuth_deg - ext[i].azimuth_deg || 1;
      const frac = (wrapped - ext[i].azimuth_deg) / span;
      return ext[i].altitude_deg + frac * (ext[i + 1].altitude_deg - ext[i].altitude_deg);
    }
  }
  return 0;
}

export function HorizonEditor({
  points,
  minUsefulAltitudeDeg,
  onChange,
}: HorizonEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Pendant un glissement, on déplace une copie non triée (l'indice du point reste stable,
  // comme sur mobile) ; la liste triée n'est remontée qu'au relâchement (m7).
  const [drag, setDrag] = useState<{ pts: HorizonPoint[]; idx: number } | null>(null);
  const dragIdx = drag?.idx ?? null;
  const sorted = useMemo(() => sortHorizon(points), [points]);
  const shown = useMemo(() => (drag ? sortHorizon(drag.pts) : sorted), [drag, sorted]);
  const handles = drag?.pts ?? sorted;

  const W = 720;
  const H = 260;
  const ml = 42;
  const mr = 16;
  const mt = 14;
  const mb = 32;
  const pw = W - ml - mr;
  const ph = H - mt - mb;

  const xOf = (az: number) => ml + (Math.max(0, Math.min(360, az)) / 360) * pw;
  const yOf = (alt: number) => mt + (1 - Math.max(0, Math.min(90, alt)) / 90) * ph;

  const coordsFromEvent = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    const az = Math.max(0, Math.min(359, Math.round(((sx - ml) / pw) * 360)));
    const alt = Math.max(0, Math.min(90, Math.round((1 - (sy - mt) / ph) * 90)));
    return { az, alt };
  };

  const polygonPath = useMemo(() => {
    const samples: string[] = [];
    for (let az = 0; az <= 360; az += 3) {
      const alt = interpAlt(shown, az);
      samples.push(`${xOf(az).toFixed(1)},${yOf(alt).toFixed(1)}`);
    }
    return `M ${xOf(0).toFixed(1)},${yOf(0).toFixed(1)} L ${samples.join(" L ")} L ${xOf(360).toFixed(1)},${yOf(0).toFixed(1)} Z`;
  }, [shown]);

  const polylinePoints = useMemo(() => {
    const pts: string[] = [];
    for (let az = 0; az <= 360; az += 3) {
      pts.push(`${xOf(az).toFixed(1)},${yOf(interpAlt(shown, az)).toFixed(1)}`);
    }
    return pts.join(" ");
  }, [shown]);

  const handleSvgClick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx !== null) return;
    if ((e.target as SVGElement).dataset.pointIndex !== undefined) return;
    const pos = coordsFromEvent(e);
    if (!pos) return;
    const filtered = sorted.filter((p) => Math.abs(p.azimuth_deg - pos.az) >= 2);
    onChange(sortHorizon([...filtered, { azimuth_deg: pos.az, altitude_deg: pos.alt }]));
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drag === null) return;
    const pos = coordsFromEvent(e);
    if (!pos) return;
    const moved = { azimuth_deg: pos.az, altitude_deg: pos.alt };
    setDrag({ pts: drag.pts.map((pt, idx) => (idx === drag.idx ? moved : pt)), idx: drag.idx });
  };

  const handlePointerUp = () => {
    if (drag !== null) {
      setDrag(null);
      onChange(sortHorizon(drag.pts));
    }
  };

  return (
    <div className="col">
      <div className="muted">
        Clique sur le graphique pour ajouter un obstacle, glisse un point pour l'ajuster, ou fais
        un clic droit sur un point pour le supprimer.
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        style={{
          width: "100%",
          height: "auto",
          background: "var(--chart-bg)",
          borderRadius: 10,
          border: "1px solid var(--border)",
          cursor: dragIdx !== null ? "grabbing" : "crosshair",
          userSelect: "none",
          touchAction: "none",
        }}
        onPointerDown={handleSvgClick}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        {[0, 15, 30, 45, 60, 75, 90].map((alt) => (
          <g key={alt}>
            <line
              x1={ml}
              y1={yOf(alt)}
              x2={ml + pw}
              y2={yOf(alt)}
              stroke="var(--chart-grid)"
              strokeWidth={alt % 30 === 0 ? 1 : 0.6}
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

        {CARDINALS.map(([az, label]) => (
          <g key={`${az}-${label}`}>
            <line
              x1={xOf(az)}
              y1={mt}
              x2={xOf(az)}
              y2={mt + ph}
              stroke="var(--chart-grid)"
              strokeWidth={az % 90 === 0 ? 1 : 0.5}
            />
            <text
              x={xOf(az)}
              y={H - 10}
              textAnchor="middle"
              fill={az % 90 === 0 ? "var(--text)" : "var(--text-muted)"}
              fontSize={az % 90 === 0 ? 11 : 9.5}
              fontWeight={az % 90 === 0 ? 700 : 400}
            >
              {label} {az < 360 ? `${az}°` : ""}
            </text>
          </g>
        ))}

        {/* Zone occultée par l'horizon */}
        <path d={polygonPath} fill="var(--horizon-fill)" />
        <polyline
          points={polylinePoints}
          fill="none"
          stroke="var(--horizon-stroke)"
          strokeWidth={2}
        />

        {/* Plancher d'altitude minimale utile */}
        <line
          x1={ml}
          y1={yOf(minUsefulAltitudeDeg)}
          x2={ml + pw}
          y2={yOf(minUsefulAltitudeDeg)}
          stroke="var(--floor-stroke)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        <text
          x={ml + pw - 6}
          y={yOf(minUsefulAltitudeDeg) - 5}
          textAnchor="end"
          fill="var(--floor-stroke)"
          fontSize={10}
          fontWeight={600}
        >
          Plancher utile ({minUsefulAltitudeDeg}°)
        </text>

        {/* Points manipulables */}
        {handles.map((pt, idx) => (
          <g key={`${pt.azimuth_deg}-${idx}`}>
            <circle
              data-point-index={idx}
              cx={xOf(pt.azimuth_deg)}
              cy={yOf(pt.altitude_deg)}
              r={dragIdx === idx ? 7 : 5.5}
              fill="var(--accent)"
              stroke="var(--bg)"
              strokeWidth={1.8}
              style={{ cursor: "grab" }}
              onPointerDown={(ev) => {
                ev.stopPropagation();
                if (ev.button === 2) return;
                setDrag({ pts: sorted, idx });
              }}
              onContextMenu={(ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                onChange(sorted.filter((_, i) => i !== idx));
              }}
            >
              <title>{`Az ${pt.azimuth_deg}° / Alt ${pt.altitude_deg}° (clic droit pour supprimer)`}</title>
            </circle>
          </g>
        ))}
      </svg>
    </div>
  );
}
