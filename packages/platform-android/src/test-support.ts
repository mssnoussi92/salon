// What the tests of this package share: a clock moved by hand, a logger that keeps its lines, a page
// joined to the fake app (@salon/test-fixtures/salon-native). Placeholders only (AGENTS.md rule 2).
import type { Clock, LogFields, Logger, SalonNativePort } from '@salon/core/ports';
import {
  createFakeSalonNative,
  type FakeSalonNative,
  type FakeSalonNativeOptions,
} from '@salon/test-fixtures/salon-native';
import { createNativeBridge, type NativeBridge } from './bridge/index.ts';

export const SECRET_URL = 'http://provider.example:8080/player_api.php?username=USER&password=PASS';
/** Nothing of the addresses and logins above may be in a log line or in an error. */
export const SECRETS = /USER|PASS|provider\.example|player_api/;

/** Lets the promise chains run; the fake answers in a microtask. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

export interface HandClock extends Clock {
  advance(ms: number): Promise<void>;
  readonly pending: number;
}

export function handClock(): HandClock {
  let time = 0;
  let timers: { readonly at: number; readonly fn: () => void }[] = [];
  return {
    now: () => time,
    monotonic: () => time,
    after(ms, fn) {
      const timer = { at: time + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((one) => one !== timer);
      };
    },
    async advance(ms) {
      time += ms;
      for (const timer of timers.filter(({ at }) => at <= time)) {
        timers = timers.filter((one) => one !== timer);
        timer.fn();
      }
      await flush();
    },
    get pending() {
      return timers.length;
    },
  };
}

export interface KeptLog extends Logger {
  /** Every line with its fields, as text. */
  text(): string;
}

export function keptLog(): KeptLog {
  const lines: string[] = [];
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
    };
  return {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    text: () => lines.join('\n'),
  };
}

export interface Joined {
  readonly app: FakeSalonNative;
  readonly bridge: NativeBridge;
  readonly port: SalonNativePort;
  readonly clock: HandClock;
  readonly log: KeptLog;
}

/** A page and its app, before `hello`. */
export function join(options?: FakeSalonNativeOptions): Joined {
  const app = createFakeSalonNative(options);
  const port = app.connect();
  const clock = handClock();
  const log = keptLog();
  const bridge = createNativeBridge({ port, clock, buildId: 'test' });
  bridge.logTo(log);
  return { app, bridge, port, clock, log };
}

export async function greeted(options?: FakeSalonNativeOptions): Promise<Joined> {
  const joined = join(options);
  await joined.bridge.hello();
  await flush();
  return joined;
}
