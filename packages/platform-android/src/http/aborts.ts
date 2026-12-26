// How the data worker gives a request up (AND-03; ADR-0021 §3.1). The app doesn't see that a `fetch`
// was cancelled, only the bridge's `http.abort` tells it, and the worker has no bridge: it says the
// request's name to the page, which passes it on. Beside the worker's RPC: the message has no `rpc`
// field, so the RPC ends ignore it, as they do the boot message.
import type { NativeBridge } from '../bridge/index.ts';

const TAG = 'salonNativeAbort';

export interface AbortPort {
  postMessage(message: unknown): void;
}

/** The worker's end: what its transport calls. */
export const tellAborts =
  (scope: AbortPort) =>
  (request: string): void =>
    scope.postMessage({ [TAG]: request });

/** The page's end. */
export function listenForAborts(
  worker: {
    addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  },
  bridge: Pick<NativeBridge, 'tell'>,
): void {
  worker.addEventListener('message', ({ data }) => {
    if (typeof data !== 'object' || data === null) return;
    const request: unknown = Reflect.get(data, TAG);
    if (typeof request === 'string') bridge.tell({ type: 'http.abort', request });
  });
}
