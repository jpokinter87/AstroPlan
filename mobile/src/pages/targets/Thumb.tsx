import { useEffect, useRef, useState } from "react";
import { thumbnailUrl } from "@shared/components/TargetThumbnail";
import { loadThumbnail } from "./apiImages";

/** Miniature chargée quand elle approche de l'écran ; case neutre si absente ou hors ligne. */
export function Thumb(props: { targetId: string; size: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { root: el.closest(".m-content"), rootMargin: "300px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setUrl(null);
  }, [props.targetId]);

  useEffect(() => {
    if (!visible || url) return;
    // Sortie de l'écran avant son tour : la demande est retirée de la file.
    const ctrl = new AbortController();
    loadThumbnail(thumbnailUrl(props.targetId), ctrl.signal).then(
      (u) => {
        if (!ctrl.signal.aborted) setUrl(u);
      },
      () => undefined,
    );
    return () => ctrl.abort();
  }, [visible, url, props.targetId]);

  return (
    <span ref={ref} className="m-thumb" style={{ width: props.size, height: props.size }}>
      {url && <img src={url} alt="" decoding="async" draggable={false} />}
    </span>
  );
}
