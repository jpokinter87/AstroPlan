/** Messages échangés entre l'interface et le Worker qui héberge le moteur Python. */

export interface EngineRequest {
  kind: "request";
  id: number;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Uint8Array | null;
}

export type EngineMessage =
  | { kind: "progress"; step: string; elapsedMs: number }
  | { kind: "ready"; elapsedMs: number }
  | { kind: "failed"; message: string }
  | {
      kind: "response";
      id: number;
      status: number;
      headers: [string, string][];
      body: Uint8Array;
    }
  | { kind: "error"; id: number; message: string };

/** Traduit un appel `fetch(path, init)` de l'interface en requête pour le moteur. */
export function toEngineRequest(id: number, path: string, init?: RequestInit): EngineRequest {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  let body: Uint8Array | null = null;
  if (typeof init?.body === "string") {
    body = new TextEncoder().encode(init.body);
  } else if (init?.body != null) {
    throw new Error("Corps de requête non pris en charge par le moteur embarqué.");
  }
  return { kind: "request", id, method: (init?.method ?? "GET").toUpperCase(), path, headers, body };
}

/** Réponse du moteur -> objet `Response`, comme si elle venait du réseau. */
export function toResponse(status: number, headers: [string, string][], body: Uint8Array): Response {
  // Une réponse 204 / 304 ne peut pas porter de corps.
  const content = status === 204 || status === 304 ? null : new Uint8Array(body);
  return new Response(content, { status, headers });
}
