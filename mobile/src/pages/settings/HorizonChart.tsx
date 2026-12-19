import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { interpAlt, sortHorizon } from "@shared/components/HorizonEditor";
import type { HorizonPoint } from "@shared/types/astro";
import {
  CHART,
  fromChart,
  LONG_PRESS_MS,
  nearestWithin,
  PRESS_SLOP_PX,
  toChart,
  TOUCH_RADIUS_PX,
  withPointAt,
} from "./horizonChart";

const CARDINALS: ReadonlyArray<readonly [number, string]> = [
  [0, "N"],
  [90, "E"],
  [180, "S"],
  [270, "O"],
  [360, "N"],
];

/**
 * Profil d'horizon au doigt. Au repos, le doigt fait défiler la fiche et un toucher sélectionne un
 * point ; un **appui long** passe en mode modification (graphique détouré, sans rien changer).
 * En modification : toucher près d'un point le fait glisser, ailleurs ajoute un obstacle ;
 * « Terminer » en sort. Le point sélectionné se supprime par le bouton dessous.
 */
export function HorizonChart(props: {
  points: HorizonPoint[];
  floorDeg: number;
  onChange: (next: HorizonPoint[]) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Pendant un glissement, on déplace une copie non triée (l'indice du point reste stable) ;
  // la liste triée n'est remontée qu'au relâchement.
  const [drag, setDrag] = useState<{ pts: HorizonPoint[]; idx: number } | null>(null);
  const [selected, setSelected] = useState<HorizonPoint | null>(null);
  const [editing, setEditing] = useState(false);
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const editingRef = useRef(false);
  editingRef.current = editing;
  const shown = drag?.pts ?? props.points;
  const sorted = useMemo(() => sortHorizon(shown), [shown]);

  const toSvg = (e: PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const scale = CHART.W / rect.width;
    return { x: (e.clientX - rect.left) * scale, y: (e.clientY - rect.top) * scale, scale };
  };

  // En modification, le doigt agit sur le graphique au lieu de faire défiler la fiche.
  useEffect(() => {
    const svg = svgRef.current!;
    const block = (e: TouchEvent) => editingRef.current && e.preventDefault();
    svg.addEventListener("touchmove", block, { passive: false });
    return () => svg.removeEventListener("touchmove", block);
  }, []);

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, []);

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const { x, y, scale } = toSvg(e);
    const placed = sorted.map((p) => toChart(p.azimuth_deg, p.altitude_deg));
    const idx = nearestWithin(placed, x, y, TOUCH_RADIUS_PX * scale);
    if (idx !== null) setSelected(sorted[idx]);
    cancelPress();
    if (!editing) {
      const enterEditing = () => {
        press.current = null;
        setEditing(true);
      };
      press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(enterEditing, LONG_PRESS_MS) };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (idx !== null) {
      setDrag({ pts: sorted, idx });
      return;
    }
    const { az, alt } = fromChart(x, y);
    const next = withPointAt(sorted, az, alt);
    const added = next.findIndex((p) => p.azimuth_deg === az);
    setDrag({ pts: next, idx: added });
    setSelected(next[added]);
  };

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > PRESS_SLOP_PX) cancelPress();
    if (drag === null) return;
    const { x, y } = toSvg(e);
    const { az, alt } = fromChart(x, y);
    const moved = { azimuth_deg: az, altitude_deg: alt };
    setDrag({ pts: drag.pts.map((p, i) => (i === drag.idx ? moved : p)), idx: drag.idx });
    setSelected(moved);
  };

  const onUp = () => {
    cancelPress();
    if (drag === null) return;
    props.onChange(sortHorizon(drag.pts));
    setDrag(null);
  };

  const profile = useMemo(() => {
    const line: string[] = [];
    for (let az = 0; az <= 360; az += 3) {
      const { x, y } = toChart(az, interpAlt(sorted, az));
      line.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const base = toChart(0, 0);
    const end = toChart(360, 0);
    return {
      area: `M ${base.x},${base.y} L ${line.join(" L ")} L ${end.x},${end.y} Z`,
      line: line.join(" "),
    };
  }, [sorted]);

  const floorY = toChart(0, props.floorDeg).y;
  const isSelected = (p: HorizonPoint) =>
    selected !== null &&
    p.azimuth_deg === selected.azimuth_deg &&
    p.altitude_deg === selected.altitude_deg;

  return (
    <div className="m-horizon">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${CHART.W} ${CHART.H}`}
        className={`m-horizon-chart${editing ? " is-editing" : ""}`}
        role="img"
        aria-label="Profil d'horizon"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        {[0, 30, 60, 90].map((alt) => {
          const y = toChart(0, alt).y;
          return (
            <g key={alt}>
              <line x1={CHART.ml} y1={y} x2={CHART.ml + CHART.pw} y2={y} stroke="var(--chart-grid)" />
              <text x={CHART.ml - 4} y={y + 3.5} textAnchor="end" fontSize={10} fill="var(--text-muted)">
                {alt}°
              </text>
            </g>
          );
        })}
        {CARDINALS.map(([az, label]) => {
          const x = toChart(az, 0).x;
          return (
            <g key={az}>
              <line x1={x} y1={CHART.mt} x2={x} y2={CHART.mt + CHART.ph} stroke="var(--chart-grid)" />
              <text x={x} y={CHART.H - 6} textAnchor="middle" fontSize={11} fill="var(--text)">
                {label}
              </text>
            </g>
          );
        })}
        <path d={profile.area} fill="var(--horizon-fill)" />
        <polyline points={profile.line} fill="none" stroke="var(--horizon-stroke)" strokeWidth={2} />
        <line
          x1={CHART.ml}
          y1={floorY}
          x2={CHART.ml + CHART.pw}
          y2={floorY}
          stroke="var(--floor-stroke)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        {sorted.map((p, i) => {
          const { x, y } = toChart(p.azimuth_deg, p.altitude_deg);
          return (
            <circle
              key={`${p.azimuth_deg}-${i}`}
              cx={x}
              cy={y}
              r={isSelected(p) ? 6 : 4}
              fill={isSelected(p) ? "var(--accent)" : "var(--horizon-stroke)"}
              stroke="var(--bg)"
              strokeWidth={1.5}
            />
          );
        })}
      </svg>
      <div className="m-row">
        <span className="m-muted">
          {selected
            ? `Point : azimut ${selected.azimuth_deg}°, hauteur ${selected.altitude_deg}°`
            : editing
              ? "Modification : glissez un point, touchez pour ajouter un obstacle."
              : "Appui long sur le graphique pour le modifier."}
        </span>
        {editing && (
          <button type="button" className="m-btn m-btn-primary" onClick={() => setEditing(false)}>
            Terminer
          </button>
        )}
        {selected && (
          <button
            type="button"
            className="m-btn"
            onClick={() => {
              props.onChange(sorted.filter((p) => !isSelected(p)));
              setSelected(null);
            }}
          >
            Supprimer
          </button>
        )}
      </div>
    </div>
  );
}
