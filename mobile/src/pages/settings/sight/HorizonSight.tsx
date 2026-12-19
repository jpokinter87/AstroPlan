import { useEffect, useRef, useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { NumberInput } from "@shared/components/NumberInput";
import { normAzDeg, type AltAz } from "@shared/utils/skyPosition";
import type { ResolvedTheme } from "@shared/utils/theme";
import { setOverlayBack } from "../../../shell/overlayBack";
import { applySystemBars, hideSystemBars } from "../../../shell/systemBars";
import { azDiffDeg, summarize, type Pointing } from "./pointing";
import { sightPosition, type LatLon } from "./position";
import {
  addReading,
  angularSpeedDegPerS,
  closeLoop,
  emptySweep,
  finishSweep,
  MAX_TRACE_SPEED_DEG_PER_S,
  startGap,
  sweepProfile,
  TILT_LIMIT_DEG,
  usableReferences,
  type ReferenceKind,
  type Sweep,
} from "./sweep";
import { useOrientation } from "./useOrientation";

type RefChoice = ReferenceKind | "landmark";
type Step = "calibrate" | "trace" | "close" | "closed";
type Note = { kind: "ok" | "warning" | "error"; text: string } | null;

export interface SightResult {
  points: { azimuth_deg: number; altitude_deg: number }[];
  coveredDegrees: number[];
  /** Position GPS à reprendre dans la fiche (site sans coordonnées ou loin du téléphone). */
  position?: LatLon & { elevationM: number | null };
}

const REF_LABELS: Record<RefChoice, string> = {
  moon: "Lune",
  polaris: "Polaire",
  shadow: "Mon ombre",
  landmark: "Repère connu",
};
/** Durée de visée moyennée pour caler ou refermer. */
const AIM_MS = 1000;
/**
 * Écart de hauteur au-delà duquel une visée (astre, point de départ) est jugée douteuse (3° : le téléphone est
 * plus bas que le haut de la tête dont on vise l'ombre).
 */
const AIM_ALT_TOLERANCE_DEG = 3;
/** Écart de fermeture au-delà duquel le relevé est douteux. */
const CLOSURE_WARNING_DEG = 5;

const fmt = (v: number) => v.toFixed(1).replace(".", ",");

/** Viseur d'horizon plein écran : caler l'azimut, tracer le haut des obstacles, refermer le tour. */
export function HorizonSight(props: {
  latDeg: number;
  lonDeg: number;
  onDone: (result: SightResult) => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<Step>("calibrate");
  const [refChoice, setRefChoice] = useState<RefChoice | null>(null);
  const [landmarkAz, setLandmarkAz] = useState(0);
  const [offset, setOffset] = useState<number | null>(null);
  const [aiming, setAiming] = useState<"calibrate" | "close" | null>(null);
  const [tracing, setTracing] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [gps, setGps] = useState<(LatLon & { elevationM: number | null }) | "pending" | "failed">("pending");

  const videoRef = useRef<HTMLVideoElement>(null);
  const latest = useRef<Pointing | null>(null);
  const sweep = useRef<Sweep>(emptySweep);
  const stroke = useRef<number | null>(null);
  const strokeCount = useRef(0);
  const previous = useRef<{ p: Pointing; t: number } | null>(null);
  const aimSamples = useRef<{ purpose: "calibrate" | "close"; until: number; samples: Pointing[] } | null>(null);

  // Astres calculés d'où l'on se tient : GPS du téléphone, sinon coordonnées du site.
  const position = sightPosition(
    { latDeg: props.latDeg, lonDeg: props.lonDeg },
    typeof gps === "object" ? gps : null,
  );
  const referencesNow = () =>
    position.at && gps !== "pending" ? usableReferences(position.at.latDeg, position.at.lonDeg, new Date()) : [];
  const celestial = referencesNow();
  const choice: RefChoice = refChoice ?? celestial[0]?.kind ?? "landmark";
  const target = (kind: RefChoice): AltAz | null =>
    kind === "landmark"
      ? { azDeg: normAzDeg(landmarkAz), altDeg: Number.NaN }
      : (referencesNow().find((r) => r.kind === kind)?.target ?? null);

  const finishAim = (purpose: "calibrate" | "close", samples: Pointing[]) => {
    setAiming(null);
    if (purpose === "close") return finishClose(samples);
    const t = target(choice);
    if (!t || samples.length === 0) {
      setNote({ kind: "error", text: "Référence indisponible : choisissez-en une autre." });
      return;
    }
    const mean = summarize(samples);
    const altGap = mean.altDeg - t.altDeg;
    if (Number.isFinite(altGap) && Math.abs(altGap) > AIM_ALT_TOLERANCE_DEG) {
      setNote({
        kind: "error",
        text: `Visée douteuse : hauteur ${fmt(mean.altDeg)}° au lieu de ${fmt(t.altDeg)}°. Recommencez.`,
      });
      return;
    }
    const check = Number.isFinite(altGap) ? ` (écart de hauteur ${fmt(Math.abs(altGap))}°)` : "";
    setOffset(azDiffDeg(t.azDeg, mean.azDeg));
    sweep.current = emptySweep;
    previous.current = null;
    setStep("trace");
    setNote({ kind: "ok", text: `Calé sur : ${REF_LABELS[choice]}${check}. Tracez l'horizon.` });
  };

  /** Fermeture sur le point de départ du tracé, revisé : aucun astre nécessaire. */
  const finishClose = (samples: Pointing[]) => {
    const mean = samples.length > 0 ? summarize(samples) : null;
    const gap = mean && startGap(sweep.current, { azDeg: normAzDeg(mean.azDeg + (offset ?? 0)), altDeg: mean.altDeg });
    if (!gap) {
      setNote({ kind: "error", text: "Rien n'a été tracé : pas de point de départ à reviser." });
      return;
    }
    if (Math.abs(gap.altGapDeg) > AIM_ALT_TOLERANCE_DEG) {
      setNote({
        kind: "error",
        text: `Visée douteuse : hauteur décalée de ${fmt(Math.abs(gap.altGapDeg))}° par rapport au départ. Recommencez.`,
      });
      return;
    }
    const error = gap.errorDeg;
    sweep.current = closeLoop(sweep.current, error);
    setStep("closed");
    setNote(
      Math.abs(error) > CLOSURE_WARNING_DEG
        ? {
            kind: "warning",
            text: `Relevé douteux (écart de ${fmt(Math.abs(error))}°) : recommencez ou gardez-le en connaissance de cause.`,
          }
        : { kind: "ok", text: `Tour refermé : écart de ${fmt(Math.abs(error))}° corrigé.` },
    );
  };

  const { source, live } = useOrientation((raw, t) => {
    latest.current = raw;
    const aim = aimSamples.current;
    if (aim) {
      aim.samples.push(raw);
      if (t >= aim.until) {
        aimSamples.current = null;
        finishAim(aim.purpose, aim.samples);
      }
    }
    if (offset === null || step === "closed" || step === "calibrate") return;
    const p = { azDeg: normAzDeg(raw.azDeg + offset), altDeg: raw.altDeg };
    const prev = previous.current;
    const tooFast = prev !== null && angularSpeedDegPerS(prev.p, p, t - prev.t) > MAX_TRACE_SPEED_DEG_PER_S;
    previous.current = { p, t };
    sweep.current = addReading(sweep.current, p, step === "trace" && !tooFast ? stroke.current : null);
  });

  // Une autre source prend le relais (capteur en erreur) : son azimut n'est pas calé.
  const firstSource = useRef(source);
  useEffect(() => {
    if (source === firstSource.current) return;
    firstSource.current = source;
    // Visée et trait en cours mêlent les deux capteurs : on les abandonne (I4).
    aimSamples.current = null;
    setAiming(null);
    stroke.current = null;
    setTracing(false);
    setOffset(null);
    setStep("calibrate");
    setNote({ kind: "warning", text: "Capteur changé : recalez l'azimut." });
  }, [source]);

  useEffect(() => {
    let live = true;
    Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 20_000 })
      .then(({ coords }) => {
        if (!live) return;
        setGps({
          latDeg: Math.round(coords.latitude * 10_000) / 10_000,
          lonDeg: Math.round(coords.longitude * 10_000) / 10_000,
          elevationM: coords.altitude == null ? null : Math.round(coords.altitude),
        });
      })
      .catch(() => live && setGps("failed"));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 100);
    hideSystemBars();
    let stream: MediaStream | null = null;
    let closed = false;
    const startCamera = () =>
      navigator.mediaDevices
        // Sans résolution demandée, Android ouvre la caméra en 640 × 480 : image floue en plein écran.
        ?.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        })
        .then((s) => {
          if (closed) return s.getTracks().forEach((track) => track.stop());
          stream?.getTracks().forEach((track) => track.stop());
          stream = s;
          if (videoRef.current) videoRef.current.srcObject = s;
        })
        .catch((err: Error) =>
          setCameraError(
            err.name === "NotAllowedError"
              ? "Caméra refusée. Autorisez-la dans les réglages d'Android (Applications > AstroPlan > Autorisations)."
              : `Caméra indisponible (${err.name}).`,
          ),
        );
    void startCamera();
    if (!navigator.mediaDevices) setCameraError("Caméra indisponible sur cet appareil.");
    // Retour dans l'application (appel, autre appli) : Android a pu couper la caméra ou figer l'image.
    const onVisible = () => {
      if (closed || document.visibilityState !== "visible") return;
      if (stream?.getVideoTracks().some((track) => track.readyState === "live")) {
        void videoRef.current?.play().catch(() => undefined);
      } else void startCamera();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      applySystemBars(document.documentElement.dataset.theme as ResolvedTheme);
    };
  }, []);

  const quit = () => {
    if (sweep.current.readings.length > 0 && !confirmQuit) setConfirmQuit(true);
    else props.onCancel();
  };
  useEffect(() => {
    setOverlayBack(quit);
  });
  useEffect(() => () => setOverlayBack(null), []);

  const startAim = (purpose: "calibrate" | "close") => {
    setNote(null);
    setAiming(purpose);
    aimSamples.current = { purpose, until: performance.now() + AIM_MS, samples: [] };
  };

  const finish = () => {
    const result = finishSweep(sweep.current);
    if (result.points.length === 0) {
      setNote({ kind: "error", text: "Rien n'a été tracé : touchez « Démarrer le tracé » puis suivez l'horizon." });
      return;
    }
    props.onDone(position.adoptGps && typeof gps === "object" ? { ...result, position: gps } : result);
  };

  /** Bascule du tracé : chaque démarrage ouvre un nouveau trait. */
  const toggleTracing = () => {
    if (stroke.current === null) {
      strokeCount.current += 1;
      stroke.current = strokeCount.current;
      setTracing(true);
    } else stopTracing();
  };
  const stopTracing = () => {
    stroke.current = null;
    setTracing(false);
  };

  const raw = latest.current;
  const aimed = raw && offset !== null ? { azDeg: normAzDeg(raw.azDeg + offset), altDeg: raw.altDeg } : null;
  const blocked =
    source === "none"
      ? "Ni gyroscope ni boussole sur ce téléphone : le viseur est indisponible."
      : cameraError;
  const t = target(choice);

  return (
    <div className="m-sight" role="dialog" aria-label="Viseur d'horizon">
      <video ref={videoRef} autoPlay playsInline muted />
      <span className="m-sight-cross" aria-hidden="true" />

      <div className="m-sight-top">
        <div className="m-sight-readout">
          {aimed ? (
            <>
              az {fmt(aimed.azDeg)}° · h {fmt(aimed.altDeg)}°
            </>
          ) : raw ? (
            <>h {fmt(raw.altDeg)}° · azimut non calé</>
          ) : (
            <>{source === "none" ? "Aucun capteur d'orientation" : live ? "…" : "Capteurs en attente…"}</>
          )}
          {source.startsWith("compass") && (
            <span className="m-sight-warn">Pas de gyroscope : précision réduite (environ 3°)</span>
          )}
          {raw && Math.abs(raw.altDeg) > TILT_LIMIT_DEG && (
            <span className="m-sight-warn">Téléphone trop incliné : redressez-le</span>
          )}
        </div>
        <button type="button" className="m-sight-close" aria-label="Quitter le viseur" onClick={quit}>
          ✕
        </button>
      </div>

      <div className="m-sight-panel">
        {blocked ? (
          <>
            <p className="m-note m-note-error">{blocked}</p>
            <button type="button" className="m-btn" onClick={props.onCancel}>
              Fermer
            </button>
          </>
        ) : confirmQuit ? (
          <>
            <p className="m-note m-note-warning">Abandonner le tracé en cours ?</p>
            <div className="m-sight-row">
              <button type="button" className="m-btn m-btn-danger" onClick={props.onCancel}>
                Abandonner
              </button>
              <button type="button" className="m-btn" onClick={() => setConfirmQuit(false)}>
                Continuer
              </button>
            </div>
          </>
        ) : (
          <>
            {note && (
              <p className={`m-note${note.kind === "ok" ? "" : ` m-note-${note.kind}`}`} role="status">
                {note.text}
              </p>
            )}
            {step !== "calibrate" && <ProfileStrip sweep={sweep.current} azDeg={aimed?.azDeg ?? null} />}

            {step === "calibrate" && (
              <>
                <div className="m-sight-row" role="group" aria-label="Référence de calage">
                  {[...celestial.map((r) => r.kind), "landmark" as const].map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className="m-btn"
                      aria-pressed={choice === kind}
                      onClick={() => setRefChoice(kind)}
                    >
                      {REF_LABELS[kind]}
                    </button>
                  ))}
                </div>
                {choice === "landmark" ? (
                  <label className="m-sight-field">
                    Azimut du repère visé (°)
                    <NumberInput
                      className="m-input"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      max={359.9}
                      value={landmarkAz}
                      onChange={setLandmarkAz}
                    />
                  </label>
                ) : (
                  <p className="m-sight-hint">{aimHint(choice, t)}</p>
                )}
                <p className="m-sight-hint">{positionHint(gps === "pending", position)}</p>
                <button
                  type="button"
                  className="m-btn m-btn-primary m-sight-main"
                  disabled={!raw || aiming !== null || !t}
                  onClick={() => startAim("calibrate")}
                >
                  {aiming ? "Visée… ne bougez plus" : "Caler"}
                </button>
              </>
            )}

            {step === "trace" && (
              <>
                <button
                  type="button"
                  className={`m-btn m-btn-primary m-sight-main${tracing ? " is-tracing" : ""}`}
                  aria-pressed={tracing}
                  onClick={toggleTracing}
                >
                  {tracing ? "■ Arrêter le tracé" : "● Démarrer le tracé"}
                </button>
                <div className="m-sight-row">
                  <button
                    type="button"
                    className="m-btn"
                    onClick={() => {
                      stopTracing();
                      setStep("close");
                    }}
                  >
                    Refermer
                  </button>
                  <button
                    type="button"
                    className="m-btn"
                    onClick={() => {
                      stopTracing();
                      finish();
                    }}
                  >
                    Terminer
                  </button>
                </div>
              </>
            )}

            {step === "close" && (
              <>
                <p className="m-sight-hint">{startHint(sweep.current)}</p>
                <button
                  type="button"
                  className="m-btn m-btn-primary m-sight-main"
                  disabled={aiming !== null || sweep.current.readings.length === 0}
                  onClick={() => startAim("close")}
                >
                  {aiming ? "Visée… ne bougez plus" : "Mesurer l'écart"}
                </button>
                <button type="button" className="m-btn" onClick={() => setStep("trace")}>
                  Annuler
                </button>
              </>
            )}

            {step === "closed" && (
              <button type="button" className="m-btn m-btn-primary m-sight-main" onClick={finish}>
                Terminer
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function startHint(s: Sweep): string {
  const start = s.readings[0];
  if (!start) return "Rien n'a été tracé : pas de point de départ à reviser.";
  return `Revisez le point de départ du tracé (azimut ${Math.round(start.azDeg)}°, hauteur ${Math.round(start.altDeg)}°), puis ne bougez plus.`;
}

function positionHint(pending: boolean, p: ReturnType<typeof sightPosition>): string {
  if (pending) return "Recherche de votre position GPS…";
  if (p.source === "none") return "Ni GPS ni coordonnées de site : calez sur un repère connu.";
  if (p.source === "site") return "Position GPS indisponible : astres calculés depuis les coordonnées du site.";
  if (p.siteOffKm === null) return "Site sans coordonnées : votre position GPS sera reprise dans la fiche.";
  if (p.adoptGps)
    return `Le site enregistré est à ${Math.round(p.siteOffKm)} km d'ici : astres calculés depuis votre position GPS, reprise dans la fiche.`;
  return "Astres calculés depuis votre position GPS.";
}

function aimHint(kind: ReferenceKind, t: AltAz | null): string {
  if (!t) return "Cette référence n'est plus utilisable : choisissez-en une autre.";
  const where = `azimut ${fmt(t.azDeg)}°, hauteur ${fmt(t.altDeg)}°`;
  if (kind === "shadow") return `Dos au Soleil, visez le haut de l'ombre de votre tête (${where}).`;
  return `${REF_LABELS[kind]} : ${where}. Centrez-la dans la croix, puis « Caler ».`;
}

/** Profil déjà tracé sur 0–360° (degrés non couverts en gris) et direction visée. */
function ProfileStrip(props: { sweep: Sweep; azDeg: number | null }) {
  const profile = sweepProfile(props.sweep);
  const top = Math.max(30, ...profile.values());
  const y = (alt: number) => 40 - (Math.max(0, alt) / top) * 40;
  return (
    <div className="m-sight-strip">
      <svg viewBox="0 0 360 40" preserveAspectRatio="none" shapeRendering="crispEdges" aria-label="Profil relevé">
        <rect x="0" y="0" width="360" height="40" className="m-sight-strip-empty" />
        {[...profile].map(([d, alt]) => (
          <g key={d}>
            <rect x={d - 0.5} y="0" width="1.05" height="40" className="m-sight-strip-covered" />
            <rect x={d - 0.5} y={y(alt)} width="1.05" height={40 - y(alt)} className="m-sight-strip-bar" />
          </g>
        ))}
        {props.azDeg !== null && (
          <line x1={props.azDeg} x2={props.azDeg} y1="0" y2="40" className="m-sight-strip-cursor" />
        )}
      </svg>
      <div className="m-sight-strip-labels" aria-hidden="true">
        <span>N</span>
        <span>E</span>
        <span>S</span>
        <span>O</span>
        <span>N</span>
      </div>
    </div>
  );
}
