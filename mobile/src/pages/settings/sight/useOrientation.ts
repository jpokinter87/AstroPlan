/**
 * Visée du téléphone, environ 30 fois par seconde. Source préférée : le gyroscope
 * (`RelativeOrientationSensor`, insensible au magnétisme, azimut à caler) ; à défaut, la boussole
 * (`AbsoluteOrientationSensor`, puis l'événement `deviceorientationabsolute`).
 */
import { useEffect, useRef, useState } from "react";
import { pointingFromEuler, pointingFromQuaternion, type Pointing } from "./pointing";

export type OrientationSource = "gyro" | "compass-sensor" | "compass-event" | "none";

interface GenericSensor extends EventTarget {
  quaternion?: number[];
  start(): void;
  stop(): void;
}
type SensorCtor = new (opts: { frequency: number; referenceFrame?: string }) => GenericSensor;

const ORDER: OrientationSource[] = ["gyro", "compass-sensor", "compass-event", "none"];
const SENSOR_NAMES: Partial<Record<OrientationSource, string>> = {
  gyro: "RelativeOrientationSensor",
  "compass-sensor": "AbsoluteOrientationSensor",
};
/** Une source muette pendant ce délai est abandonnée au profit de la suivante. */
const SILENCE_MS = 3000;

function sensorCtor(source: OrientationSource): SensorCtor | undefined {
  const name = SENSOR_NAMES[source];
  return name ? (window as unknown as Record<string, SensorCtor | undefined>)[name] : undefined;
}

function available(source: OrientationSource): boolean {
  if (source === "compass-event") return "ondeviceorientationabsolute" in window;
  return source === "none" || sensorCtor(source) !== undefined;
}

function nextSource(after: OrientationSource | null): OrientationSource {
  const from = after === null ? 0 : ORDER.indexOf(after) + 1;
  return ORDER.slice(from).find(available) ?? "none";
}

/** `onReading` reçoit la visée brute (azimut non calé) et l'instant (ms). */
export function useOrientation(onReading: (p: Pointing, tMs: number) => void): {
  source: OrientationSource;
  /** Vrai dès la première lecture de la source courante. */
  live: boolean;
} {
  const [source, setSource] = useState<OrientationSource>(() => nextSource(null));
  const [live, setLive] = useState(false);
  const callback = useRef(onReading);
  callback.current = onReading;

  useEffect(() => {
    if (source === "none") return;
    let received = false;
    const emit = (p: Pointing) => {
      if (!received) {
        received = true;
        setLive(true);
      }
      callback.current(p, performance.now());
    };
    const giveUp = () => setSource((s) => (s === source ? nextSource(source) : s));
    const silence = window.setTimeout(() => !received && giveUp(), SILENCE_MS);
    setLive(false);

    if (source === "compass-event") {
      const onEvent = (e: DeviceOrientationEvent) => {
        if (e.alpha != null && e.beta != null && e.gamma != null) emit(pointingFromEuler(e.alpha, e.beta, e.gamma));
      };
      window.addEventListener("deviceorientationabsolute", onEvent as EventListener);
      return () => {
        window.clearTimeout(silence);
        window.removeEventListener("deviceorientationabsolute", onEvent as EventListener);
      };
    }

    let sensor: GenericSensor | null = null;
    try {
      sensor = new (sensorCtor(source)!)({ frequency: 30 });
      const s = sensor;
      s.addEventListener("reading", () => s.quaternion && emit(pointingFromQuaternion(s.quaternion)));
      s.addEventListener("error", giveUp);
      s.start();
    } catch {
      giveUp();
    }
    return () => {
      window.clearTimeout(silence);
      sensor?.stop();
    };
  }, [source]);

  return { source, live };
}
