import { useEffect, useRef, useState } from "react";
import { formatSeconds, splashCanLeave, type BootStep } from "./splash";
import { SplashLogo } from "./SplashLogo";

const FADE_MS = 500;

interface Props {
  steps: BootStep[];
  ready: boolean;
  error: string | null;
  onGone: () => void;
}

/** Écran de démarrage : logo animé, titre, étapes du chargement ; s'efface en fondu. */
export function Splash({ steps, ready, error, onGone }: Props) {
  const start = useRef(performance.now());
  const [elapsed, setElapsed] = useState(0);
  const leaving = splashCanLeave(ready, elapsed);

  useEffect(() => {
    if (leaving) return;
    const id = window.setInterval(() => setElapsed(performance.now() - start.current), 100);
    return () => window.clearInterval(id);
  }, [leaving]);

  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(onGone, FADE_MS);
    return () => window.clearTimeout(id);
  }, [leaving, onGone]);

  return (
    <main className={`m-splash${leaving ? " m-splash-leaving" : ""}`}>
      <SplashLogo />
      <h1 className="m-splash-title">AstroPlan</h1>
      <p className="m-splash-version">v{__APP_VERSION__}</p>
      <ol className="m-splash-steps" aria-live="polite">
        {steps.map((s) => (
          <li key={s.label} className={s.endMs === null ? "m-splash-current" : undefined}>
            <span>{s.endMs === null ? "◌" : "✓"}</span>
            <span>{s.label}</span>
            <span>{s.endMs === null ? "…" : formatSeconds(s.endMs - s.startMs)}</span>
          </li>
        ))}
      </ol>
      {error ? (
        <p role="alert" className="m-splash-error">
          Le moteur n'a pas pu démarrer : {error}
        </p>
      ) : (
        <p className="m-splash-total">{formatSeconds(elapsed)}</p>
      )}
    </main>
  );
}
