import { useRef, useState } from "react";
import {
  clampView,
  doubleTapView,
  IDENTITY,
  panView,
  pinchView,
  type Point,
  type View,
} from "./photoGestures";

const DOUBLE_TAP_MS = 300;

/** Pincer pour zoomer, glisser, toucher deux fois : à poser sur la zone d'affichage (`areaRef`). */
export function usePinchZoom() {
  const [view, setView] = useState<View>(IDENTITY);
  // Doigts posés (relatifs au centre de la zone) et état au début du geste en cours.
  const areaRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ view: View; points: Point[] }>({ view: IDENTITY, points: [] });
  const lastTap = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  const toLocal = (e: React.PointerEvent): Point => {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const clamp = (v: View) => {
    const r = areaRef.current!.getBoundingClientRect();
    return clampView(v, r.width, r.height);
  };
  const restart = () => {
    gesture.current = { view: viewRef.current, points: [...pointers.current.values()] };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, toLocal(e));
    restart();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, toLocal(e));
    const now = [...pointers.current.values()];
    const { view: start, points } = gesture.current;
    if (now.length >= 2 && points.length >= 2) {
      setView(clamp(pinchView(start, points[0], points[1], now[0], now[1])));
    } else if (now.length === 1 && points.length === 1 && start.z > 1) {
      setView(clamp(panView(start, points[0], now[0])));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    const still = p && g.points.length === 1 && Math.hypot(p.x - g.points[0].x, p.y - g.points[0].y) < 10;
    if (still && pointers.current.size === 0) {
      if (e.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
        setView((v) => clamp(doubleTapView(v, p)));
        lastTap.current = 0;
      } else {
        lastTap.current = e.timeStamp;
      }
    }
    restart();
  };

  return {
    view,
    setView,
    areaRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
