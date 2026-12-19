// The serving end of the worker RPC (CORE-02; 03 §3.4.3): the data worker's side. It dispatches
// each call to the implementation by the shared method table, and emits events.
//
// - Each call gets its own AbortController; its signal goes where the caller's was. An `abort`
//   from the client aborts it, and the answer is then dropped (the client rejected already).
//   Nothing about an abort is logged.
// - A failure crosses as plain AppError data (errorPayload), never as an Error or its message.
// - An unknown method, or a call whose fields are malformed, gets an error answer (the client
//   rejects with UNKNOWN and the method's op), so no call waits forever; anything else malformed
//   is dropped. The warning names only the method or the message kind, never an argument.
// - `emit` never logs, so forwarding the worker's log entries on it can't loop.
import type { Logger } from '../ports/index.ts';
import {
  RPC_VERSION,
  envelope,
  errorPayload,
  hasMethod,
  isCallId,
  kindOf,
  withSignal,
} from './protocol.ts';
import type { RpcApi, RpcMessageEvent, RpcMethods, RpcPort } from './protocol.ts';

export interface RpcServerOptions {
  /** Warnings about unknown methods and malformed messages. Default: none. */
  readonly log?: Logger;
}

export interface RpcServer {
  /**
   * Sends an event on `channel`. Dropped, silently, when the payload can't be cloned, and once the
   * server is closed.
   */
  emit(channel: string, payload: unknown): void;
  /**
   * Stops listening and aborts every call still running. Each of them is answered with an error
   * (the client rejects with UNKNOWN and the method's op), so none waits forever.
   */
  close(): void;
}

export function createRpcServer<Api extends RpcApi<Api>>(
  port: RpcPort,
  methods: RpcMethods<Api>,
  impl: Api,
  options: RpcServerOptions = {},
): RpcServer {
  const { log } = options;
  const running = new Map<number, AbortController>();
  let closed = false;

  const post = (message: object): boolean => {
    try {
      port.postMessage({ rpc: RPC_VERSION, ...message });
      return true;
    } catch {
      return false;
    }
  };

  async function run(id: number, method: keyof Api & string, args: unknown[]): Promise<void> {
    const controller = new AbortController();
    running.set(id, controller);
    const { signal: slot } = methods[method];
    let answer: object;
    try {
      const value: unknown = await Reflect.apply(
        impl[method],
        impl,
        slot === undefined ? args : withSignal(args, slot, controller.signal),
      );
      answer = { kind: 'result', id, value };
    } catch (caught) {
      answer = { kind: 'error', id, error: errorPayload(caught) };
    }
    // Aborted or closed meanwhile: the client has its rejection already.
    if (running.get(id) !== controller) return;
    running.delete(id);
    // A result that can't be cloned still answers the call, as UNKNOWN.
    if (!post(answer)) post({ kind: 'error', id, error: null });
  }

  function onMessage(event: RpcMessageEvent): void {
    const message = envelope(event.data);
    if (message === undefined) return;
    const { kind, id, method, args } = message;
    if (kind === 'abort' && isCallId(id)) {
      // Unknown id: the call has finished already.
      const controller = running.get(id);
      running.delete(id);
      controller?.abort();
      return;
    }
    if (kind === 'call' && isCallId(id)) {
      if (typeof method === 'string' && hasMethod(methods, method) && Array.isArray(args)) {
        void run(id, method, args);
        return;
      }
      log?.warn('rpc: unknown method or malformed call', {
        method: typeof method === 'string' ? method : typeof method,
      });
      post({ kind: 'error', id, error: null });
      return;
    }
    log?.warn('rpc: malformed message', { kind: kindOf(message) });
  }

  port.addEventListener('message', onMessage);
  port.start?.();

  return {
    emit(channel, payload) {
      if (!closed) post({ kind: 'event', channel, payload });
    },
    close() {
      closed = true;
      port.removeEventListener('message', onMessage);
      const stopped = [...running];
      running.clear();
      for (const [id, controller] of stopped) {
        controller.abort();
        post({ kind: 'error', id, error: null });
      }
    },
  };
}
