/** Côté interface : lance le Worker du moteur et fournit le transport de l'API. */
import type { Transport } from "@shared/api/transport";
import { toEngineRequest, toResponse, type EngineMessage } from "./protocol";

export interface EngineHandle {
  transport: Transport;
  ready: Promise<number>; // durée du démarrage, en ms
}

export function startEngine(onProgress: (step: string, elapsedMs: number) => void): EngineHandle {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve: (r: Response) => void; reject: (e: Error) => void }>();
  let nextId = 1;
  let markReady: (ms: number) => void = () => undefined;
  let markFailed: (e: Error) => void = () => undefined;
  const ready = new Promise<number>((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });

  worker.onmessage = (event: MessageEvent<EngineMessage>) => {
    const msg = event.data;
    switch (msg.kind) {
      case "progress":
        onProgress(msg.step, msg.elapsedMs);
        break;
      case "ready":
        markReady(msg.elapsedMs);
        break;
      case "failed":
        markFailed(new Error(msg.message));
        break;
      case "response":
        pending.get(msg.id)?.resolve(toResponse(msg.status, msg.headers, msg.body));
        pending.delete(msg.id);
        break;
      case "error":
        pending.get(msg.id)?.reject(new Error(msg.message));
        pending.delete(msg.id);
        break;
    }
  };

  const transport: Transport = (path, init) =>
    new Promise((resolve, reject) => {
      const req = toEngineRequest(nextId++, path, init);
      pending.set(req.id, { resolve, reject });
      worker.postMessage(req, req.body ? [req.body.buffer] : []);
    });

  return { transport, ready };
}
