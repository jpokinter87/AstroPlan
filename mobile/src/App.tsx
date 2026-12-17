import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import { send, setTransport } from "@shared/api/transport";
import { startEngine } from "./engine/engine";

// Un seul moteur par ouverture de l'application, démarré avant le premier rendu.
const progress = new EventTarget();
const engine = startEngine((step, ms) =>
  progress.dispatchEvent(new CustomEvent("step", { detail: { step, ms } })),
);
setTransport(engine.transport);

type State =
  | { phase: "loading"; step: string; ms: number }
  | { phase: "ready"; bootMs: number; version: string; sites: number }
  | { phase: "failed"; message: string };

export function App() {
  const [state, setState] = useState<State>({ phase: "loading", step: "Démarrage", ms: 0 });

  useEffect(() => {
    const onStep = (e: Event) => {
      const { step, ms } = (e as CustomEvent<{ step: string; ms: number }>).detail;
      setState((s) => (s.phase === "loading" ? { phase: "loading", step, ms } : s));
    };
    progress.addEventListener("step", onStep);
    engine.ready
      .then(async (bootMs) => {
        const health = (await (await send("/api/health")).json()) as { version: string };
        const sites = await api.listSites();
        setState({ phase: "ready", bootMs, version: health.version, sites: sites.length });
      })
      .catch((err: unknown) => setState({ phase: "failed", message: String(err) }));
    return () => progress.removeEventListener("step", onStep);
  }, []);

  return (
    <main
      style={{
        fontFamily: "system-ui",
        padding: "1.5rem",
        color: "#e8dcc8",
        background: "#1c1714",
        minHeight: "100vh",
      }}
    >
      <h1 style={{ fontSize: "1.4rem" }}>AstroPlan</h1>
      {state.phase === "loading" && (
        <p>
          Préparation du moteur : {state.step}… ({(state.ms / 1000).toFixed(1)} s)
        </p>
      )}
      {state.phase === "ready" && (
        <>
          <p>Moteur prêt en {(state.bootMs / 1000).toFixed(1)} s, sans réseau.</p>
          <p>
            AstroPlan v{state.version} · {state.sites} site(s) enregistré(s)
          </p>
        </>
      )}
      {state.phase === "failed" && (
        <p role="alert">Le moteur n'a pas pu démarrer : {state.message}</p>
      )}
    </main>
  );
}
