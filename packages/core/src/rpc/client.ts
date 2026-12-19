// The calling end of the worker RPC (CORE-02; 03 §3.4.3): the main thread's side of the data
// worker. Typed by the API's method table, which the server end shares.
//
// - Every rejection is an AppFailure: the server's AppError as it sent it, otherwise
//   `UNKNOWN` with the method's op.
// - An abort rejects at once with AppFailure(UNKNOWN, op), without waiting for the server, and
//   tells it to abort; the late answer is dropped. Never logged or counted: callers check
//   `signal.aborted` before treating the rejection as an error.
// - `close()` (CORE-07c calls it when the worker fails) rejects every call still waiting the same
//   way, and any later call at once.
// - Nothing it logs holds an argument or a result: they may carry secrets or a stream URL.
import { AppFailure, fail, toAppError } from '../domain/index.ts';
import type { OperationId } from '../domain/index.ts';
import type { Logger, Unsubscribe } from '../ports/index.ts';
import { RPC_VERSION, envelope, isCallId, kindOf, signalOf, withoutSignal } from './protocol.ts';
import type { RpcApi, RpcMessageEvent, RpcMethods, RpcPort } from './protocol.ts';

export interface RpcClientOptions {
  /** Warnings about malformed messages and calls that couldn't be sent. Default: none. */
  readonly log?: Logger;
}

export interface RpcClient<Api extends RpcApi<Api>> {
  /** Calls `method` on the server end. Arguments and the result must be structured-cloneable. */
  call<K extends keyof Api & string>(method: K, ...args: Parameters<Api[K]>): ReturnType<Api[K]>;
  /** Listens to one event channel. The payload is unchecked data from the other end. */
  on(channel: string, listener: (payload: unknown) => void): Unsubscribe;
  /** Stops listening and rejects the calls still waiting with AppFailure(UNKNOWN, op). */
  close(): void;
}

interface Pending {
  readonly op: OperationId;
  readonly resolve: (value: unknown) => void;
  readonly reject: (failure: AppFailure) => void;
  /** Removes the abort listener. */
  readonly detach: () => void;
}

export function createRpcClient<Api extends RpcApi<Api>>(
  port: RpcPort,
  methods: RpcMethods<Api>,
  options: RpcClientOptions = {},
): RpcClient<Api> {
  const { log } = options;
  const pending = new Map<number, Pending>();
  const channels = new Map<string, Set<(payload: unknown) => void>>();
  let nextId = 1;
  let closed = false;

  const post = (message: object): boolean => {
    try {
      port.postMessage({ rpc: RPC_VERSION, ...message });
      return true;
    } catch {
      return false;
    }
  };

  /** Takes the call out of the waiting list; `undefined` when it was settled already. */
  function take(id: number): Pending | undefined {
    const waiting = pending.get(id);
    if (waiting === undefined) return undefined;
    pending.delete(id);
    waiting.detach();
    return waiting;
  }

  function onEvent(channel: unknown, payload: unknown): boolean {
    if (typeof channel !== 'string') return false;
    for (const listener of [...(channels.get(channel) ?? [])]) {
      try {
        listener(payload);
      } catch {
        // One listener never stops the others, nor the port.
      }
    }
    return true;
  }

  function onMessage(event: RpcMessageEvent): void {
    const message = envelope(event.data);
    if (message === undefined) return;
    const { kind, id } = message;
    if (kind === 'event' && onEvent(message.channel, message.payload)) return;
    if ((kind === 'result' || kind === 'error') && isCallId(id)) {
      // Not waiting: aborted or closed meanwhile, and the caller has its rejection already.
      const call = take(id);
      if (call === undefined) return;
      if (kind === 'result') call.resolve(message.value);
      else call.reject(new AppFailure(toAppError(message.error, call.op)));
      return;
    }
    log?.warn('rpc: malformed message', { kind: kindOf(message) });
  }

  port.addEventListener('message', onMessage);
  port.start?.();

  function send(method: keyof Api & string, args: readonly unknown[]): Promise<unknown> {
    const { op, signal: slot } = methods[method];
    const signal = slot === undefined ? undefined : signalOf(args, slot);
    return new Promise<unknown>((resolve, reject) => {
      if (closed || signal?.aborted === true) {
        reject(fail('UNKNOWN', op));
        return;
      }
      const id = nextId;
      nextId += 1;
      const onAbort = (): void => {
        if (take(id) === undefined) return;
        reject(fail('UNKNOWN', op));
        post({ kind: 'abort', id });
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      pending.set(id, {
        op,
        resolve,
        reject,
        detach: () => signal?.removeEventListener('abort', onAbort),
      });
      const sent = slot === undefined ? args : withoutSignal(args, slot);
      if (!post({ kind: 'call', id, method, args: sent })) {
        take(id);
        reject(fail('UNKNOWN', op));
        log?.warn('rpc: call not sent', { method });
      }
    });
  }

  return {
    call(method, ...args) {
      // The result is the server's answer to this method of the shared table (both ends are one
      // build), so it has the method's result type; only the envelope was checked.
      return send(method, args) as ReturnType<Api[typeof method]>;
    },
    on(channel, listener) {
      const own = (payload: unknown): void => listener(payload);
      const set = channels.get(channel) ?? new Set();
      channels.set(channel, set.add(own));
      return () => {
        set.delete(own);
      };
    },
    close() {
      if (closed) return;
      closed = true;
      port.removeEventListener('message', onMessage);
      channels.clear();
      const waiting = [...pending];
      pending.clear();
      for (const [id, call] of waiting) {
        call.detach();
        call.reject(fail('UNKNOWN', call.op));
        // The server may still be there (a teardown, not a crash): it stops the work.
        post({ kind: 'abort', id });
      }
    },
  };
}
