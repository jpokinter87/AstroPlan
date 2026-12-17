/**
 * Point unique par lequel passent les appels à l'API.
 * Sur PC : `fetch` vers le serveur local. Sur le téléphone, le moteur Python embarqué
 * (Pyodide dans un Worker) remplace ce transport via `setTransport`.
 */
export type Transport = (path: string, init?: RequestInit) => Promise<Response>;

const browserFetch: Transport = (path, init) => fetch(path, init);

let current: Transport = browserFetch;

export function setTransport(transport: Transport | null): void {
  current = transport ?? browserFetch;
}

export function send(path: string, init?: RequestInit): Promise<Response> {
  return current(path, init);
}
