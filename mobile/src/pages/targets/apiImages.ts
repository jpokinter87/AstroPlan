/**
 * Images servies par l'API (miniatures, Photo HD). Sur le téléphone, un `<img src="/api/…">`
 * ne passerait pas par le moteur : on lit l'image via le transport et on l'affiche par une
 * URL `blob:`.
 */
import { useEffect, useState } from "react";
import { send } from "@shared/api/transport";

export type Run = <T>(task: () => Promise<T>, signal?: AbortSignal) => Promise<T>;

/** Exécute au plus `max` tâches à la fois ; une tâche annulée avant son tour n'est jamais lancée. */
export function createLimiter(max: number): Run {
  let active = 0;
  const waiting: Array<() => void> = [];
  const next = () => {
    if (active < max) waiting.shift()?.();
  };
  return (task, signal) =>
    new Promise((resolve, reject) => {
      const start = () => {
        signal?.removeEventListener("abort", onAbort);
        active++;
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      };
      const onAbort = () => {
        const i = waiting.indexOf(start);
        if (i >= 0) waiting.splice(i, 1);
        reject(new DOMException("Annulé", "AbortError"));
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      waiting.push(start);
      next();
    });
}

/** Lit une image de l'API ; échec si absente (204 hors ligne, 404…) ou vide. */
export async function fetchImageUrl(path: string): Promise<string> {
  const res = await send(path);
  const blob = res.status === 200 ? await res.blob() : null;
  if (!blob || blob.size === 0) throw new Error(`Image indisponible (${res.status})`);
  return URL.createObjectURL(blob);
}

const THUMB_CACHE_MAX = 200;
const runThumb = createLimiter(4);
const thumbCache = new Map<string, Promise<string>>();

/** Miniature mise en cache (les plus anciennes sont libérées au-delà de 200). */
export function loadThumbnail(path: string, signal?: AbortSignal): Promise<string> {
  const hit = thumbCache.get(path);
  if (hit) {
    thumbCache.delete(path); // remise en fin de liste (plus récente)
    thumbCache.set(path, hit);
    return hit;
  }
  const pending = runThumb(() => fetchImageUrl(path), signal);
  thumbCache.set(path, pending);
  // Échec ou annulation : pas de cache, un nouvel essai reste possible.
  pending.catch(() => thumbCache.delete(path));
  while (thumbCache.size > THUMB_CACHE_MAX) {
    const [oldest, url] = thumbCache.entries().next().value!;
    thumbCache.delete(oldest);
    void url.then(URL.revokeObjectURL, () => undefined);
  }
  return pending;
}

export type ImageState = { url: string | null; failed: boolean };

/** Photo HD : chargée sans file d'attente ni cache, libérée quand elle n'est plus affichée. */
export function useApiImage(path: string | null): ImageState {
  // Résultat rattaché à son chemin : rien de l'image précédente pendant un changement de source.
  const [state, setState] = useState<ImageState & { path: string | null }>({
    path: null,
    url: null,
    failed: false,
  });
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let url: string | null = null;
    fetchImageUrl(path).then(
      (u) => {
        url = u;
        if (cancelled) URL.revokeObjectURL(u);
        else setState({ path, url: u, failed: false });
      },
      () => {
        if (!cancelled) setState({ path, url: null, failed: true });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return state.path === path ? state : { url: null, failed: false };
}
