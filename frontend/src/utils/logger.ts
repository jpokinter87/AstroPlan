import { send } from "../api/transport";
/** Collecte légère des logs côté navigateur et envoi par lots vers le backend. */

export type ClientLogLevel = "info" | "warn" | "error";

interface ClientLogEntry {
  timestamp_utc: string;
  level: ClientLogLevel;
  kind: string;
  message: string;
  context: Record<string, unknown>;
}

const FLUSH_INTERVAL_MS = 4000;
const MAX_QUEUE = 150;

const queue: ClientLogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

function buildBatchPayload(entries: ClientLogEntry[]) {
  return {
    user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    viewport: typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    entries,
  };
}

export async function flushClientLogs(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return;
  const batch = queue.splice(0, queue.length);
  try {
    await send("/api/system/client-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildBatchPayload(batch)),
      keepalive: true,
    });
  } catch {
    // Ne jamais interrompre l'application si l'envoi des logs échoue
  }
}

export function logClientEvent(
  kind: string,
  message: string,
  context: Record<string, unknown> = {},
  level: ClientLogLevel = "info",
): void {
  if (queue.length >= MAX_QUEUE) {
    queue.shift();
  }
  queue.push({
    timestamp_utc: new Date().toISOString(),
    level,
    kind,
    message: message.slice(0, 2000),
    context,
  });

  if (level === "error" || queue.length >= 25) {
    void flushClientLogs();
    return;
  }
  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      void flushClientLogs();
    }, FLUSH_INTERVAL_MS);
  }
}

function serializeArgs(args: unknown[]): string {
  return args
    .map((a) => {
      if (a instanceof Error) return `${a.name}: ${a.message}`;
      if (typeof a === "string") return a;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(" ")
    .slice(0, 1800);
}

export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (ev) => {
    logClientEvent(
      "js_error",
      ev.message || "Erreur JavaScript non capturée",
      {
        filename: ev.filename,
        lineno: ev.lineno,
        colno: ev.colno,
        stack: ev.error instanceof Error ? ev.error.stack?.slice(0, 1500) : undefined,
      },
      "error",
    );
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev.reason;
    const message =
      reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
    logClientEvent(
      "unhandled_rejection",
      message,
      { stack: reason instanceof Error ? reason.stack?.slice(0, 1500) : undefined },
      "error",
    );
  });

  window.addEventListener("pagehide", () => {
    void flushClientLogs();
  });

  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    origError(...args);
    logClientEvent("console_error", serializeArgs(args), {}, "error");
  };

  const origWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    origWarn(...args);
    logClientEvent("console_warn", serializeArgs(args), {}, "warn");
  };

  logClientEvent("app_boot", "Interface AstroPlan initialisée", {
    url: window.location.href,
  });
}
