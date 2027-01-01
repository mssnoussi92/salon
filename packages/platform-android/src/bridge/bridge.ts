// The page's end of `SalonNative` (AND-03; ADR-0021 §5; ports/native.ts has the contract). One per
// page, on the main thread: the worker has no bridge.
//
// - `hello` first. What both sides speak comes out of it: with no protocol in common, or no `hello.ok`
//   that came in time and could be read, nothing but `app.exit` is sent. The app has been greeted by then,
//   so it leaves Back to the page: refused here, `app.exit` would make that Back a dead key.
// - A question's promise settles once: with the answer whose `to` is its `id`, in whatever order
//   they come, or with a NativeRefused: the app's `error`, an answer that can't be read or is of the
//   wrong type, a message the port didn't take, or nothing at all within the time limit (the app was
//   stopped in the middle). It never waits for ever.
// - What can't be read is answered with the contract's `error`, but an `error` never is.
// - `lifecycle` and `insets` are states: a new listener hears the last one at once, because the app
//   says them right after `hello.ok`, before the page has listeners.
// - `back` with nobody listening leaves the app: the first screen isn't there, or never came.
//
// A log line has a message's type, its numbers and a code. Never a field: some hold a login
// (NATIVE_SECRET_TYPES), and one rule for all of them can't be got wrong.
import {
  NATIVE_ANSWERS,
  NATIVE_LONG_TYPES,
  NATIVE_MAX_CHARS,
  NATIVE_PROTOCOL,
  commonProtocol,
  type AppMessage,
  type AppMessageType,
  type Clock,
  type LogFields,
  type Logger,
  type NativeErrorCode,
  type NativeRefusal,
  type PageMessage,
  type SalonNativePort,
  type Unsubscribe,
} from '@salon/core/ports';
import { readAppMessage } from '@salon/core/schemas';

type WithoutId<M> = M extends unknown ? Omit<M, 'id'> : never;
/** What the page says; the bridge numbers it. */
export type Said = WithoutId<PageMessage>;
type Question = keyof typeof NATIVE_ANSWERS;
type SaidOf<Type extends PageMessage['type']> = Extract<Said, { readonly type: Type }>;
type Heard<Type extends AppMessageType> = Extract<AppMessage, { readonly type: Type }>;
export type AnswerTo<Q extends Question> = Heard<(typeof NATIVE_ANSWERS)[Q]>;

/** How long a question waits, unless its caller says otherwise. */
export const NATIVE_ANSWER_MS = 10_000;

/** A question that got no answer it can use. Its text is the code: never a value of the message. */
export class NativeRefused extends Error {
  readonly code: NativeErrorCode;

  constructor(code: NativeErrorCode) {
    super(`SalonNative: ${code}`);
    this.name = 'NativeRefused';
    this.code = code;
  }
}

export interface NativeBridgeDeps {
  /** `window.SalonNative`. */
  readonly port: SalonNativePort;
  readonly clock: Pick<Clock, 'after'>;
  /** This page's build, for the app's own records. */
  readonly buildId: string;
}

export interface NativeHello {
  /** The device, and what this app has. */
  readonly facts: AnswerTo<'hello'>;
  /** Null: no protocol in common. The page says that the app must be updated, and can only leave. */
  readonly protocol: number | null;
}

export interface NativeBridge {
  /** Once, before anything else. */
  hello(): Promise<NativeHello>;
  /** `timeoutMs`: `Infinity` where a person decides (Android's own window). */
  ask<Q extends Exclude<Question, 'hello'>>(
    message: SaidOf<Q>,
    o?: { readonly timeoutMs?: number },
  ): Promise<AnswerTo<Q>>;
  /** What has no answer. False: it wasn't sent. */
  tell(message: Exclude<Said, { readonly type: Question }>): boolean;
  /** In the order they were added. A listener that throws doesn't stop the next one. */
  on<Type extends AppMessageType>(
    type: Type,
    listener: (message: Heard<Type>) => void,
  ): Unsubscribe;
  /** The page's Logger, which exists only after `hello`. */
  logTo(log: Logger): void;
  /** A line of this page's side in it. Numbers and codes only, never a name or an address. */
  warn(what: string, fields: LogFields): void;
}

interface Waiting {
  readonly expects: AppMessageType;
  readonly resolve: (answer: AppMessage) => void;
  readonly refuse: (code: NativeErrorCode) => void;
}
interface Listening {
  readonly type: AppMessageType;
  readonly fn: (message: never) => void;
}

const isLong = (type: string): boolean => (NATIVE_LONG_TYPES as readonly string[]).includes(type);
const nothing = (): void => undefined;

/** The type and the `to` of a message that was refused: enough to end the question it answered. */
function outline(text: unknown): { readonly type?: unknown; readonly to?: unknown } {
  if (typeof text !== 'string' || text.length > NATIVE_MAX_CHARS.long) return {};
  try {
    return Object(JSON.parse(text)) as object;
  } catch {
    return {};
  }
}

export function createNativeBridge(deps: NativeBridgeDeps): NativeBridge {
  const { port, clock, buildId } = deps;
  const waiting = new Map<number, Waiting>();
  const states = new Map<AppMessageType, AppMessage>();
  let listeners: readonly Listening[] = [];
  let ids = 0;
  /** Undefined before `hello.ok`. */
  let protocol: number | null | undefined;
  let logger: Logger | undefined;

  const warn = (what: string, fields: LogFields): void => logger?.warn(`native: ${what}`, fields);

  /** Null when it went, else why it didn't. */
  function post(message: Said, id: number): NativeErrorCode | null {
    const { type } = message;
    if (type !== 'hello' && type !== 'app.exit') {
      if (protocol === undefined) return 'not-ready';
      if (protocol === null) return 'unsupported';
    }
    const text = JSON.stringify({ ...message, id });
    if (text.length > (isLong(type) ? NATIVE_MAX_CHARS.long : NATIVE_MAX_CHARS.usual)) {
      return 'too-large';
    }
    try {
      port.postMessage(text);
      return null;
    } catch {
      // The app is going away. The error isn't kept: it could quote the message.
      return 'failed';
    }
  }

  function send(message: Said): boolean {
    ids += 1;
    const refused = post(message, ids);
    if (refused !== null) warn('not sent', { type: message.type, id: ids, code: refused });
    return refused === null;
  }

  function question(message: SaidOf<Question>, timeoutMs: number): Promise<AppMessage> {
    ids += 1;
    const id = ids;
    return new Promise((resolve, reject) => {
      let stopTimer: Unsubscribe = nothing;
      const over = (): void => {
        waiting.delete(id);
        stopTimer();
      };
      const refuse = (code: NativeErrorCode): void => {
        over();
        warn('no answer', { type: message.type, id, code });
        reject(new NativeRefused(code));
      };
      waiting.set(id, {
        expects: NATIVE_ANSWERS[message.type],
        resolve(answer) {
          over();
          resolve(answer);
        },
        refuse,
      });
      if (Number.isFinite(timeoutMs)) stopTimer = clock.after(timeoutMs, () => refuse('failed'));
      const refused = post(message, id);
      if (refused !== null) refuse(refused);
    });
  }

  function hear(message: AppMessage): void {
    const { type, id } = message;
    if ('to' in message && message.to !== undefined) {
      const asked = waiting.get(message.to);
      if (message.type === 'error') {
        if (asked === undefined) {
          warn('a message was refused', { id: message.to, code: message.code });
        } else asked.refuse(message.code);
      } else if (asked === undefined) {
        // Twice, too late, or to a question of the page before this one.
        warn('an answer to nothing', { type, id, to: message.to });
        return;
      } else if (asked.expects !== type) {
        asked.refuse('invalid');
        warn('an answer of the wrong type', { type, id, to: message.to });
        return;
      } else {
        // At once: `back` may be the very next message.
        if (message.type === 'hello.ok')
          protocol = commonProtocol(NATIVE_PROTOCOL, message.protocol);
        asked.resolve(message);
      }
    }
    if (type === 'lifecycle' || type === 'insets') states.set(type, message);
    const theirs = listeners.filter((one) => one.type === type);
    if (type === 'back' && theirs.length === 0) send({ type: 'app.exit' });
    for (const { fn } of theirs) {
      try {
        (fn as (heard: AppMessage) => void)(message);
      } catch {
        logger?.error('native: a listener failed', { type, id });
      }
    }
  }

  function refused(text: unknown, refusal: NativeRefusal): void {
    const { type, to } = outline(text);
    warn('what the app said was refused', { id: refusal.to, code: refusal.code });
    if (typeof to === 'number') waiting.get(to)?.refuse(refusal.code);
    if (type !== 'error') send({ type: 'error', ...refusal });
  }

  port.onmessage = ({ data }) => {
    const read = readAppMessage(data);
    if (read.ok) hear(read.value);
    else refused(data, read.error);
  };

  return {
    async hello() {
      const facts = (await question(
        { type: 'hello', protocol: NATIVE_PROTOCOL, buildId },
        NATIVE_ANSWER_MS,
      )) as AnswerTo<'hello'>;
      return { facts, protocol: commonProtocol(NATIVE_PROTOCOL, facts.protocol) };
    },
    ask: <Q extends Exclude<Question, 'hello'>>(
      message: SaidOf<Q>,
      o: { readonly timeoutMs?: number } = {},
    ) => question(message, o.timeoutMs ?? NATIVE_ANSWER_MS) as Promise<AnswerTo<Q>>,
    tell: send,
    on(type, listener) {
      const entry: Listening = { type, fn: listener };
      listeners = [...listeners, entry];
      const last = states.get(type);
      if (last !== undefined) listener(last as Parameters<typeof listener>[0]);
      return () => {
        listeners = listeners.filter((one) => one !== entry);
      };
    },
    logTo(log) {
      logger = log;
    },
    warn,
  };
}
