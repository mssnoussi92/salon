// Fakes for the ports the controller listens to or hands work to: Lifecycle, InputSource, the
// external player, the RouteSelector and the Logger (PLY-01a design PR; DESIGN.md §12).
// Test code only.
import type {
  BadgeCode,
  EngineId,
  ExternalKind,
  ExternalMedia,
  ExternalOpenResult,
  ExternalPlayerPort,
  InputAction,
  InputEvent,
  InputMode,
  InputSource,
  Lifecycle,
  LifecycleEvent,
  LogFields,
  Logger,
  LogLevel,
  PlaybackRoute,
  PlaybackSource,
  RouteSelector,
  WritableStore,
} from '../../../ports/index.ts';
import { writable } from '../../../ports/index.ts';

export interface FakeLifecycle {
  readonly lifecycle: Lifecycle;
  readonly online: WritableStore<boolean>;
  /** Fires a page event, as `visibilitychange` or `pagehide` would (PLY-01e). */
  fire(event: LifecycleEvent): void;
  listenerCount(): number;
}

export function createFakeLifecycle(): FakeLifecycle {
  const online = writable(true);
  let listeners: readonly { readonly event: LifecycleEvent; readonly fn: () => void }[] = [];
  return {
    online,
    lifecycle: {
      online,
      on(event, fn) {
        const entry = { event, fn };
        listeners = [...listeners, entry];
        return () => {
          listeners = listeners.filter((l) => l !== entry);
        };
      },
    },
    fire(event) {
      for (const l of listeners) if (l.event === event) l.fn();
    },
    listenerCount: () => listeners.length,
  };
}

export interface FakeInput {
  readonly input: InputSource;
  readonly mode: WritableStore<InputMode>;
  /** Delivers one event at `now()`; true when a listener consumed it. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  listenerCount(): number;
}

export function createFakeInput(now: () => number): FakeInput {
  const mode = writable<InputMode>('keys');
  let listeners: readonly ((event: InputEvent) => boolean | void)[] = [];
  return {
    mode,
    input: {
      mode,
      subscribe(listener) {
        listeners = [...listeners, listener];
        return () => {
          listeners = listeners.filter((l) => l !== listener);
        };
      },
    },
    press(action, phase = 'down') {
      const event: InputEvent = { action, phase, heldMs: 0, at: now(), source: mode.get() };
      return listeners.some((l) => l(event) === true);
    },
    listenerCount: () => listeners.length,
  };
}

interface ExternalOpen {
  readonly kind: ExternalKind;
  readonly title: string;
  /** The source handed over: the one place a test may look at the URL. */
  readonly source: PlaybackSource;
}

export interface FakeExternal {
  readonly port: ExternalPlayerPort;
  /** What `options()` answers (empty on the LG). */
  kinds: readonly ExternalKind[];
  /** What `open()` answers. */
  result: ExternalOpenResult;
  readonly asked: ExternalMedia[];
  readonly opened: ExternalOpen[];
}

export function createFakeExternal(kinds: readonly ExternalKind[] = []): FakeExternal {
  const fake: FakeExternal = {
    kinds,
    result: 'opened',
    asked: [],
    opened: [],
    port: {
      options(media) {
        fake.asked.push(media);
        return [...fake.kinds];
      },
      open(kind, source, meta) {
        fake.opened.push({ kind, title: meta.title, source });
        return Promise.resolve(fake.result);
      },
    },
  };
  return fake;
}

export interface FakeRoutes {
  readonly selector: RouteSelector;
  /** What `routes()` answers, per source mode. */
  live: readonly PlaybackRoute[];
  vod: readonly PlaybackRoute[];
  /** `rememberFailure` calls: container and engine, never the URL (US-28 AC3). */
  readonly failures: { readonly container: string; readonly engine: EngineId }[];
}

export function createFakeRoutes(
  live: readonly PlaybackRoute[],
  vod: readonly PlaybackRoute[] = live,
): FakeRoutes {
  const fake: FakeRoutes = {
    live,
    vod,
    failures: [],
    selector: {
      routes: (source) => [...(source.mode === 'live' ? fake.live : fake.vod)],
      badge: (): BadgeCode | null => null,
      rememberFailure(source, engine) {
        fake.failures.push({ container: source.container, engine });
        return Promise.resolve();
      },
    },
  };
  return fake;
}

interface LoggedEntry {
  readonly level: LogLevel;
  readonly message: string;
  readonly fields?: LogFields;
}

export interface FakeLogger {
  readonly log: Logger;
  readonly entries: LoggedEntry[];
  /** Every message and field value as one text, for "no URL, no secret" checks. */
  text(): string;
}

export function createFakeLogger(): FakeLogger {
  const entries: LoggedEntry[] = [];
  const at =
    (level: LogLevel) =>
    (message: string, fields?: LogFields): void => {
      entries.push(fields === undefined ? { level, message } : { level, message, fields });
    };
  return {
    entries,
    log: { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') },
    text: () =>
      entries
        .map((e) => [e.message, ...Object.values(e.fields ?? {}).map((v) => String(v))].join(' '))
        .join('\n'),
  };
}
