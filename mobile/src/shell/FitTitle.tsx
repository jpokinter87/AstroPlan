import { useLayoutEffect, useRef, type ReactNode } from "react";
import { fittedFontSize } from "./logic";

/** Part de la taille de base sous laquelle on ne descend pas ; au-delà, « … ». */
const MIN_RATIO = 0.65;

/** Titre de sous-écran sur une ligne : la police rétrécit pour tenir dans la place disponible. */
export function FitTitle(props: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = "";
      const base = parseFloat(getComputedStyle(el).fontSize);
      const size = fittedFontSize(base, el.scrollWidth, el.clientWidth, base * MIN_RATIO);
      if (size < base) el.style.fontSize = `${size}px`;
    };
    fit();
    document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, [props.children]);

  return (
    <h1 ref={ref} className="m-page-title">
      {props.children}
    </h1>
  );
}
