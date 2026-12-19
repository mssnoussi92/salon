// The wire format of the worker RPC (CORE-02; ADR-0008 §3, ADR-0017; 03 §3.4.3). Both ends
// import this file, so the main thread and the worker of one build always agree on it.
//
// Every message is plain, structured-cloneable data tagged `rpc: 1`, so other traffic on the same
// port is ignored. Calls and results carry the client's id; events carry a channel name.
//   client → server: { rpc, kind: 'call', id, method, args }, { rpc, kind: 'abort', id }
//   server → client: { rpc, kind: 'result', id, value }, { rpc, kind: 'error', id, error },
//                    { rpc, kind: 'event', channel, payload }
// An AbortSignal can't be cloned: the client takes it out of the arguments and sends `abort`;
// the server puts its own signal back in the same place (`RpcMethod.signal`).
import { AppFailure, isAppError, toAppError } from '../domain/index.ts';
import type { AppError, OperationId } from '../domain/index.ts';

export const RPC_VERSION = 1;

/** The event a port hands its `message` listeners: only `data` is read. */
export interface RpcMessageEvent {
  readonly data: unknown;
}

/**
 * The structural subset of a `MessagePort` the RPC uses, so the core needs no DOM type. A
 * `Worker`, a worker's `self` and a `MessagePort` fit it, and so does the in-process test channel.
 */
export interface RpcPort {
  /** May throw when the message can't be cloned (a DataCloneError in a browser). */
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: RpcMessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: RpcMessageEvent) => void): void;
  /** A `MessagePort` delivers nothing until started; a `Worker` has no `start()`. */
  start?(): void;
}

/**
 * Where a method's AbortSignal sits in its arguments: the argument at `at` is the signal itself
 * (`arg`), or an options object whose `signal` field holds it (`options`, as `LoadOpts`).
 */
export interface SignalSlot {
  readonly at: number;
  readonly kind: 'arg' | 'options';
}

/** One row per remote method, shared by both ends. */
export interface RpcMethod {
  /**
   * What the app was doing (03 §6.1): the op of the `AppFailure(UNKNOWN, op)` an abort, a closed
   * client, a lost message or an unknown method rejects with. A handler's own AppError keeps its op.
   */
  readonly op: OperationId;
  readonly signal?: SignalSlot;
}

/** A remote API: every method answers with a promise. Interfaces fit too (no index signature). */
export type RpcApi<Api> = {
  readonly [K in keyof Api]: (...args: never[]) => Promise<unknown>;
};

/** The table of an API: a row for each of its methods, no more. */
export type RpcMethods<Api> = { readonly [K in keyof Api]: RpcMethod };

/** A message of this protocol, its fields still unchecked. */
export type Envelope = Readonly<Record<string, unknown>>;

/** Any non-null object, its fields still unchecked. */
export function isRecord(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null;
}

/** The message as an envelope of this protocol, or `undefined` for anything else on the port. */
export function envelope(data: unknown): Envelope | undefined {
  return isRecord(data) && data.rpc === RPC_VERSION ? data : undefined;
}

export function isCallId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** For a warning: the message's kind, never its contents (arguments may hold secrets). */
export function kindOf(message: Envelope): string {
  return typeof message.kind === 'string' ? message.kind : typeof message.kind;
}

/** Own rows only, so `constructor`, `__proto__` or `toString` is never a method. */
export function hasMethod<Api>(methods: RpcMethods<Api>, name: string): name is keyof Api & string {
  return Object.prototype.hasOwnProperty.call(methods, name);
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return (
    isRecord(value) &&
    typeof value.aborted === 'boolean' &&
    typeof value.addEventListener === 'function'
  );
}

/** The caller's signal, read from where the method's row says it is. */
export function signalOf(args: readonly unknown[], slot: SignalSlot): AbortSignal | undefined {
  const value = args[slot.at];
  const candidate = slot.kind === 'arg' || !isRecord(value) ? value : value.signal;
  return isAbortSignal(candidate) ? candidate : undefined;
}

/** A copy of the arguments with the signal taken out, so they can be cloned. */
export function withoutSignal(args: readonly unknown[], slot: SignalSlot): unknown[] {
  const copy = args.slice();
  const value = copy[slot.at];
  if (slot.kind === 'arg') {
    if (slot.at < copy.length) copy[slot.at] = undefined;
  } else if (isRecord(value)) {
    copy[slot.at] = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'signal'));
  }
  return copy;
}

/** A copy of the arguments with the server's signal where the caller's was. */
export function withSignal(
  args: readonly unknown[],
  slot: SignalSlot,
  signal: AbortSignal,
): unknown[] {
  const copy = args.slice();
  while (copy.length < slot.at) copy.push(undefined);
  const value = copy[slot.at];
  copy[slot.at] = slot.kind === 'arg' ? signal : { ...(isRecord(value) ? value : {}), signal };
  return copy;
}

/**
 * A handler's failure as it crosses: an AppFailure's or a well-formed AppError's known fields
 * (toAppError), or `null` for anything else. Never a message, a stack or another field: a foreign
 * error may hold a URL with credentials (AGENTS.md rule 12). The client turns `null` into
 * `UNKNOWN` with the method's op.
 */
export function errorPayload(caught: unknown): AppError | null {
  const candidate = caught instanceof AppFailure ? caught.error : caught;
  return isAppError(candidate) ? toAppError(candidate, candidate.op) : null;
}
